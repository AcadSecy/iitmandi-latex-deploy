// Checks the pages and actions for portal administrators: the Admin menu and
// every page behind it in light and dark at 1280 and 390 pixels, the user list,
// storage limits, the project list, the statistics pages, system messages,
// suspending and resuming an account, access refusals for an ordinary account,
// and publishing then deleting a template.
// usage: CHECK_PASSWORD=... CHECK_ADMIN=... CHECK_SECOND=... node admin.mjs <base> <outdir>
import {
  api,
  base,
  check,
  newProject,
  open,
  removeLater,
  run,
  shot,
  step,
  text,
  until,
} from './lib.mjs'

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const THEMES = [
  { name: 'light', overallTheme: 'light-', expectedDataTheme: 'light' },
  { name: 'dark', overallTheme: '', expectedDataTheme: 'default' },
]
const DUMMY_ID = '000000000000000000000000'
const RUN_TAG = Date.now().toString(36)
const SECOND_PROJECT_TITLE = `Browser check: admin target ${RUN_TAG}`
const SYSTEM_MESSAGE = `Browser check system message ${RUN_TAG}`
const TEMPLATE_NAME = `Browser check template ${RUN_TAG}`
const TEMPLATE_AUTHOR = 'Browser Check Admin'
const TEMPLATE_DESCRIPTION = 'Temporary template created by admin.mjs'
const ORIGIN = new URL(base).origin

// Exact IDs and labels read from the app's Pug views, React components and
// services/web/locales/en.json.
const SAFE_403_CODES = new Set(['admin_required'])
const LEAK_MARKERS = [
  '"activationLink"',
  '"openSockets"',
  '"totalBytes"',
  '"holding"',
  '"quotaBytes"',
  '"users"',
  '"projects"',
  '"points"',
]

const projectIdFromUrl = url => url.match(/\/project\/([0-9a-f]{24})/)?.[1]
const templateIdFromUrl = url => url.match(/\/template\/([0-9a-f]{24})/)?.[1]

// A page can hide horizontal overflow. Check both document scrollWidth and
// visible text inside <main>.
async function checkHorizontalFit(page, width) {
  return page.evaluate(viewportWidth => {
    const docScrollWidth = document.documentElement.scrollWidth
    const root = document.querySelector('main') || document.body
    const { left, right } = root.getBoundingClientRect()
    const clipped = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (walker.nextNode()) {
      const node = walker.currentNode
      const parent = node.parentElement
      if (!node.textContent?.trim() || !parent) continue
      if (parent.closest('.visually-hidden, .sr-only, [hidden], script, style'))
        continue
      const style = getComputedStyle(parent)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      // these scroll sideways on a small screen
      if (
        parent.closest(
          '.table-responsive, .table-container, .nav-tabs-container'
        )
      )
        continue
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (rect.width === 0 || rect.height === 0) continue
        if (rect.left < -1 || rect.right > viewportWidth + 1) {
          clipped.push(node.textContent.trim().slice(0, 40))
          break
        }
      }
      if (clipped.length >= 5) break
    }
    return {
      docScrollWidth,
      rootLeft: Math.round(left),
      rootRight: Math.round(right),
      clipped,
      ok: docScrollWidth <= viewportWidth + 1 && clipped.length === 0,
    }
  }, width)
}

async function rawRequest(person, method, url, data, accept) {
  const response = await person.context.request.fetch(base + url, {
    method,
    data,
    headers: {
      'x-csrf-token': person.csrf,
      accept,
    },
    maxRedirects: 0,
    timeout: 30000,
  })
  const headers = response.headers()
  const bodyText = await response.text().catch(() => '')
  return {
    status: response.status(),
    location: headers.location ?? '',
    contentType: headers['content-type'] ?? '',
    bodyText,
  }
}

function isSafeRedirect(location) {
  if (!location) return false
  try {
    const parsed = new URL(location, base)
    return (
      parsed.origin === ORIGIN &&
      (parsed.pathname === '/restricted' || parsed.pathname === '/login')
    )
  } catch {
    return false
  }
}

async function refreshCsrf(person) {
  person.csrf = await person.page
    .locator('meta[name="ol-csrfToken"]')
    .getAttribute('content')
}

async function waitEnabled(locator, timeout = 30000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (
      (await locator.isVisible().catch(() => false)) &&
      (await locator.isEnabled().catch(() => false))
    ) {
      return
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`control did not become enabled within ${timeout} ms`)
}

function findUserRow(page, email) {
  return page
    .locator('table.user-dash-table tbody tr', {
      has: page.locator(`a[href="mailto:${email}"]`),
    })
    .first()
}

function waitForSingleUserRow(page, email) {
  return until(
    page,
    target => {
      const rows = [
        ...document.querySelectorAll('table.user-dash-table tbody tr'),
      ]
      return (
        rows.length === 1 &&
        Boolean(rows[0].querySelector(`a[href="mailto:${target}"]`))
      )
    },
    email
  )
}

function findProjectRow(page, title) {
  return page
    .locator('table.project-dash-table tbody tr', {
      has: page.locator('td.dash-cell-name', { hasText: title }),
    })
    .first()
}

await run(
  { accounts: ['admin', 'second'] },
  async ({ admin, second }, browser) => {
    const secondProjectId = await newProject(second, `admin target ${RUN_TAG}`)
    const adminProjectId = await newProject(admin, `admin template ${RUN_TAG}`)

    const originalAdminTheme = await admin.page.evaluate(() => {
      const raw = document
        .querySelector('meta[name="ol-userSettings"]')
        ?.getAttribute('content')
      try {
        return JSON.parse(raw || '{}').overallTheme ?? ''
      } catch {
        return ''
      }
    })

    let secondUserId = null
    let secondSuspended = false
    let systemMessagePosted = false
    let templateId = null
    let hasInstanceStats = false
    let hasAdminRegister = false
    const adminMenuPaths = new Set(['/admin', '/admin/user', '/admin/project'])
    const adminExtraPages = new Set([
      '/admin/capacity',
      '/admin/active-projects',
    ])

    try {
      // Step 1: Admin menu and every page behind it, light and dark, 1280 and 390.
      // Names from:
      //   services/web/frontend/js/shared/components/navbar/admin-menu.tsx
      //   services/web/app/views/layout/navbar-marketing.pug
      //   services/web/app/views/layout-react.pug
      //   services/web/app/views/admin/index.pug
      //   services/web/modules/admin-tools/app/src/AdminToolsRouter.mjs
      await step(admin.page, 'admin menu and pages', async () => {
        await second.page.goto(`${base}/project`)
        await second.page.locator('main h1').first().waitFor()
        const secondAdminToggle = second.page.getByRole('menuitem', {
          name: 'Admin',
          exact: true,
        })
        check(
          'ordinary account does not see the Admin menu or Instance Statistics link',
          (await secondAdminToggle.count()) === 0 &&
            (await second.page
              .locator('a[href="/admin/instance-stats"]')
              .count()) === 0,
          `adminToggle=${await secondAdminToggle.count()}`
        )

        await admin.page.goto(`${base}/project`)
        await admin.page.locator('main h1').first().waitFor()
        const adminToggle = admin.page.getByRole('menuitem', {
          name: 'Admin',
          exact: true,
        })
        await adminToggle.waitFor({ timeout: 10000 })
        await adminToggle.click()
        const hrefs = await admin.page
          .locator('.dropdown-menu.show a[href]')
          .evaluateAll(links => links.map(link => link.getAttribute('href')))
        for (const href of hrefs) {
          if (!href) continue
          const parsed = new URL(href, base)
          if (parsed.origin !== ORIGIN) continue
          adminMenuPaths.add(parsed.pathname)
        }
        hasInstanceStats = adminMenuPaths.has('/admin/instance-stats')
        check(
          'Admin menu shows expected core entries',
          adminMenuPaths.has('/admin') &&
            adminMenuPaths.has('/admin/user') &&
            adminMenuPaths.has('/admin/project'),
          [...adminMenuPaths].join(', ')
        )
        await admin.page.keyboard.press('Escape')

        // Check whether optional /admin/register route is mounted.
        const registerProbe = await rawRequest(
          admin,
          'GET',
          '/admin/register',
          undefined,
          'text/html'
        )
        hasAdminRegister = registerProbe.status !== 404

        const pagesToVisit = [
          ...new Set([...adminMenuPaths, ...adminExtraPages]),
        ]
        const adminStorageState = await admin.context.storageState()

        for (const theme of THEMES) {
          const saved = await api(admin, 'POST', '/user/settings', {
            overallTheme: theme.overallTheme,
          })
          check(
            `set admin theme to ${theme.name}`,
            saved.status === 200,
            `status=${saved.status}`
          )

          for (const viewport of VIEWPORTS) {
            const context = await browser.newContext({
              viewport,
              colorScheme: theme.name,
              storageState: adminStorageState,
            })
            context.setDefaultTimeout(15000)
            const page = await context.newPage()

            for (const pathname of pagesToVisit) {
              const label = `${pathname} (${viewport.width} ${theme.name})`
              const pageErrors = []
              const consoleErrors = []
              const badResponses = []
              const onPageError = err => pageErrors.push(err.message)
              const onConsole = msg => {
                if (msg.type() === 'error') consoleErrors.push(msg.text())
              }
              const onResponse = res => {
                const resOrigin = new URL(res.url()).origin
                if (resOrigin === ORIGIN && res.status() >= 400) {
                  badResponses.push(`${res.status()} ${res.url()}`)
                }
              }
              page.on('pageerror', onPageError)
              page.on('console', onConsole)
              page.on('response', onResponse)

              try {
                const response = await page.goto(`${base}${pathname}`, {
                  waitUntil: 'domcontentloaded',
                })
                await page.locator('h1').first().waitFor({ timeout: 15000 })
                await page.waitForTimeout(400)
                const status = response?.status() ?? 0
                const fit = await checkHorizontalFit(page, viewport.width)

                const isReactAdminPage =
                  pathname === '/admin/user' || pathname === '/admin/project'
                const actualTheme = await page.evaluate(
                  () => document.body.dataset.theme ?? 'unset'
                )
                const themeOk =
                  !isReactAdminPage || actualTheme === theme.expectedDataTheme

                check(
                  `open ${label}`,
                  status > 0 &&
                    status < 400 &&
                    pageErrors.length === 0 &&
                    consoleErrors.length === 0 &&
                    badResponses.length === 0 &&
                    fit.ok &&
                    themeOk,
                  `status=${status}, theme=${actualTheme}, scrollW=${fit.docScrollWidth}/${viewport.width}, clipped=${JSON.stringify(fit.clipped)}, pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length}, badRes=${badResponses.join(';')}`
                )
                const safeName = pathname.replace(/[^a-z0-9]+/gi, '-')
                await shot(
                  page,
                  `admin ${safeName} ${viewport.width} ${theme.name}`
                )
              } finally {
                page.off('pageerror', onPageError)
                page.off('console', onConsole)
                page.off('response', onResponse)
              }
            }

            await context.close()
          }
        }

        // Check the tabs on /admin
        await admin.page.goto(`${base}/admin`)
        await admin.page.locator('#system-messages').waitFor()
        for (const tabName of [
          'System Messages',
          'Active Projects',
          'Open Sockets',
          'Open/Close Editor',
        ]) {
          const tab = admin.page.getByRole('tab', {
            name: tabName,
            exact: true,
          })
          if (await tab.count()) {
            await tab.click()
            await admin.page.waitForTimeout(200)
            check(
              `/admin tab opens: ${tabName}`,
              await tab.evaluate(el => el.classList.contains('active')),
              tabName
            )
          }
        }
      })

      // Step 2: User list: search, sort, open one user, change storage limit and put it back.
      // Names from:
      //   services/web/modules/admin-tools/frontend/js/user-list/components/search-form.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/table/user-list-table.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/table/user-list-table-row.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/sort/with-content.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/table/cells/action-buttons/show-user-info-button.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/modals/show-user-info-modal.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/table/cells/action-buttons/update-user-button.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/modals/update-user-modal.tsx
      //   services/web/modules/admin-tools/app/src/UserListController.mjs
      //   services/web/modules/storage-quota/app/src/StorageQuotaRouter.mjs
      //   services/web/locales/en.json
      await step(admin.page, 'user list', async () => {
        await admin.page.goto(`${base}/admin/user`)
        await admin.page.locator('table.user-dash-table').waitFor()
        await admin.page
          .getByRole('button', { name: 'All users', exact: true })
          .click()

        const searchInput = admin.page
          .locator('form.user-search input[name="search"]:visible')
          .first()
        await searchInput.fill(second.email)
        await waitForSingleUserRow(admin.page, second.email)
        check('user list search finds the ordinary account', true, second.email)

        await admin.page
          .getByRole('button', { name: 'clear search', exact: true })
          .locator('visible=true')
          .first()
          .click()
        await until(
          admin.page,
          () =>
            document.querySelectorAll('table.user-dash-table tbody tr')
              .length >= 2,
          'user rows restored after clearing search'
        )

        // Sort by Name (default ascending) and toggle, then sort by Email.
        const nameHeader = admin.page.locator('th.dash-cell-name')
        const initialSort = await nameHeader.getAttribute('aria-sort')
        await admin.page
          .getByRole('button', { name: 'Reverse Name sort order', exact: true })
          .click()
        const reversedSort = await nameHeader.getAttribute('aria-sort')
        const emailHeader = admin.page.locator('th.dash-cell-email')
        await admin.page
          .getByRole('button', { name: 'Sort by Email', exact: true })
          .click()
        // use-sort.ts keeps the current direction when changing columns.
        const emailDescSort = await emailHeader.getAttribute('aria-sort')
        const descEmails = await admin.page
          .locator('table.user-dash-table tbody td.dash-cell-email a')
          .allInnerTexts()
        await admin.page
          .getByRole('button', {
            name: 'Reverse Email sort order',
            exact: true,
          })
          .click()
        const emailAscSort = await emailHeader.getAttribute('aria-sort')
        const emailOrder = await admin.page
          .locator('table.user-dash-table tbody td.dash-cell-email a')
          .allInnerTexts()
        const cmpEmail = (a, b) => {
          const left = a.toLowerCase()
          const right = b.toLowerCase()
          return left < right ? -1 : left > right ? 1 : 0
        }
        const sortedEmailsAsc = [...emailOrder].sort(cmpEmail)
        const sortedEmailsDesc = [...descEmails].sort((a, b) => cmpEmail(b, a))
        check(
          'user list sorts by Name and Email',
          initialSort === 'ascending' &&
            reversedSort === 'descending' &&
            emailDescSort === 'descending' &&
            emailAscSort === 'ascending' &&
            emailOrder.length >= 2 &&
            descEmails.every((email, i) => email === sortedEmailsDesc[i]) &&
            emailOrder.every((email, i) => email === sortedEmailsAsc[i]),
          `name=${initialSort}->${reversedSort}, email=${emailDescSort}->${emailAscSort}, count=${emailOrder.length}`
        )

        // Search again and open Account information modal for second.
        await searchInput.fill(second.email)
        await waitForSingleUserRow(admin.page, second.email)
        const secondRow = findUserRow(admin.page, second.email)
        await secondRow.waitFor()
        await secondRow
          .getByRole('button', { name: 'Info', exact: true })
          .click()
        const infoModal = admin.page.locator('#action-user-modal')
        await infoModal.waitFor()
        const modalText = await infoModal.innerText()
        secondUserId = modalText.match(/\b([0-9a-f]{24})\b/)?.[1] ?? null
        check(
          'user info modal shows the ordinary account ID and email',
          Boolean(secondUserId) && modalText.includes(second.email),
          `id=${secondUserId}`
        )
        await infoModal
          .getByRole('button', { name: 'Close', exact: true })
          .click()
        await infoModal.waitFor({ state: 'detached' })

        await step(admin.page, 'user storage limit', async () => {
          if (!secondUserId) throw new Error('Could not find the account ID')
          const before = await api(second, 'GET', '/user/storage')
          if (before.status !== 200) {
            throw new Error(`Storage status ${before.status}`)
          }
          await secondRow
            .getByRole('button', { name: 'Update', exact: true })
            .click()
          const modal = admin.page.locator('#action-user-modal')
          await modal.waitFor()
          const field = modal.getByLabel('Storage limit (MB)', { exact: true })
          if (before.body.enabled === false) {
            check(
              'storage field is hidden when quotas are off',
              (await field.count()) === 0
            )
            await modal
              .getByRole('button', { name: 'Cancel', exact: true })
              .click()
            await modal.waitFor({ state: 'detached' })
            return
          }

          const storagePath = `/admin/user/${secondUserId}/storage`
          const saved = await api(admin, 'GET', storagePath)
          if (saved.status !== 200 || !saved.body?.enabled) {
            throw new Error(`Could not read the saved limit (${saved.status})`)
          }
          const original = String(saved.body.quotaMB ?? '')
          check(
            'the modal shows the saved limit',
            (await field.inputValue()) === original
          )
          await shot(admin.page, 'admin user storage limit')
          const MB = 1024 * 1024
          const limit = before.body.quotaBytes === 2 * MB ? 3 : 2
          try {
            await field.fill(String(limit))
            await modal
              .getByRole('button', { name: 'Confirm', exact: true })
              .click()
            await modal.waitFor({ state: 'detached' })
            const changed = await api(second, 'GET', '/user/storage')
            check(
              'the account sees the new storage limit',
              changed.status === 200 && changed.body?.quotaBytes === limit * MB
            )
            // Probe only if the file fit before the change.
            if (
              changed.body?.limitBytes === limit * MB &&
              (before.body.limitBytes === null ||
                before.body.usedBytes + 4 * MB <= before.body.limitBytes)
            ) {
              const name = 'quota-check.bin'
              const type = 'application/octet-stream'
              const upload = await second.context.request.post(
                `${base}/project/${secondProjectId}/upload`,
                {
                  headers: { 'x-csrf-token': second.csrf },
                  multipart: {
                    name,
                    type,
                    qqfile: {
                      name,
                      mimeType: type,
                      buffer: Buffer.alloc(4 * MB),
                    },
                  },
                }
              )
              check(
                'the next upload is refused at the new limit',
                upload.status() === 422 &&
                  (await upload.json()).error === 'storage-quota-exceeded'
              )
            }

            // Above the site's own maximum, and without a limit
            for (const [quotaMB, limitBytes] of [
              ['5000', 5000 * MB],
              ['0', null],
            ]) {
              await api(admin, 'POST', storagePath, { quotaMB })
              const { body } = await api(second, 'GET', '/user/storage')
              check(
                `the account can use ${quotaMB === '0' ? 'any amount' : `${quotaMB} MB`}`,
                body?.limitBytes === limitBytes,
                body?.limitBytes
              )
            }
          } finally {
            const restored = await api(admin, 'POST', storagePath, {
              quotaMB: original,
            })
            const after = await api(second, 'GET', '/user/storage')
            check(
              'the original storage limit is restored',
              restored.status === 200 &&
                restored.body?.quotaMB === saved.body.quotaMB &&
                after.status === 200 &&
                after.body?.quotaBytes === before.body.quotaBytes
            )
          }
        })

        // Open the user's projects via keyboard Enter on the Name link.
        const userLink = secondRow.locator('td.dash-cell-name [role="link"]')
        await userLink.focus()
        await admin.page.keyboard.press('Enter')
        await admin.page.locator('table.project-dash-table').waitFor()
        const userProjectRow = findProjectRow(admin.page, SECOND_PROJECT_TITLE)
        await userProjectRow.waitFor({ timeout: 10000 })
        check(
          'opening one user from the user list shows their project',
          true,
          SECOND_PROJECT_TITLE
        )
      })

      // Step 3: Admin project list: search.
      // Names from:
      //   services/web/modules/admin-tools/frontend/js/project-list/components/search-form.tsx
      //   services/web/modules/admin-tools/frontend/js/project-list/components/table/project-list-table-row.tsx
      //   services/web/modules/admin-tools/frontend/js/project-list/components/table/cells/actions-cell.tsx
      //   services/web/app/src/Features/Authorization/AuthorizationManager.mjs
      //   services/web/locales/en.json
      await step(admin.page, 'admin project list', async () => {
        await admin.page.goto(`${base}/admin/project`)
        await admin.page.locator('table.project-dash-table').waitFor()
        await admin.page
          .getByRole('button', { name: 'All projects', exact: true })
          .click()
        const searchInput = admin.page
          .locator('form.project-search input[name="search"]:visible')
          .first()
        await searchInput.fill(SECOND_PROJECT_TITLE)
        const row = findProjectRow(admin.page, SECOND_PROJECT_TITLE)
        await row.waitFor()
        await until(
          admin.page,
          title => {
            const rows = [
              ...document.querySelectorAll('table.project-dash-table tbody tr'),
            ]
            return rows.length === 1 && rows[0].innerText.includes(title)
          },
          SECOND_PROJECT_TITLE
        )
        check(
          'admin project list search finds the test project',
          true,
          SECOND_PROJECT_TITLE
        )
      })

      // Step 4: Statistics page shows numbers, and none is NaN, undefined or empty.
      // Names from:
      //   services/web/modules/admin-tools/app/views/_capacity-content.pug
      //   services/web/modules/admin-tools/app/views/capacity.pug
      //   services/web/modules/instance-stats/app/views/instance-stats.pug
      //   services/web/modules/instance-stats/app/src/InstanceStatsController.mjs
      await step(admin.page, 'statistics pages', async () => {
        await admin.page.goto(`${base}/admin/capacity`)
        await admin.page
          .getByRole('heading', { name: 'Capacity and usage' })
          .waitFor()
        const capacityAudit = await admin.page.evaluate(() => {
          const cells = [...document.querySelectorAll('main tbody td')].map(
            td => td.textContent.trim()
          )
          const bad = cells.filter(
            value =>
              value === '' ||
              /\bNaN\b/.test(value) ||
              /\bundefined\b/i.test(value) ||
              /\bnull\b/i.test(value)
          )
          const numericCount = cells.filter(value => /\d/.test(value)).length
          return { total: cells.length, numericCount, bad }
        })
        check(
          '/admin/capacity shows valid numbers with no NaN, undefined or empty cells',
          capacityAudit.total > 0 &&
            capacityAudit.numericCount > 0 &&
            capacityAudit.bad.length === 0,
          `cells=${capacityAudit.total}, numeric=${capacityAudit.numericCount}, bad=${JSON.stringify(capacityAudit.bad)}`
        )

        if (hasInstanceStats) {
          const seriesRes = await api(
            admin,
            'GET',
            '/admin/instance-stats/api/series?metric=user_count&window=month'
          )
          const points = seriesRes.body?.points
          const pointsValid =
            Array.isArray(points) &&
            points.every(
              p =>
                typeof p.day === 'number' &&
                Number.isFinite(p.day) &&
                Array.isArray(p.values) &&
                p.values.every(v => typeof v === 'number' && Number.isFinite(v))
            )
          check(
            '/admin/instance-stats series API returns finite numbers',
            seriesRes.status === 200 && pointsValid,
            `status=${seriesRes.status}, points=${Array.isArray(points) ? points.length : typeof points}`
          )

          await admin.page.goto(`${base}/admin/instance-stats`)
          await admin.page
            .getByRole('heading', { name: 'Instance statistics' })
            .waitFor()
          await admin.page.waitForTimeout(1000)
          const statsState = await admin.page.evaluate(() => {
            const textContent =
              document.querySelector('#instance-stats-root')?.textContent ?? ''
            return {
              hasPlotly: Boolean(window.Plotly),
              hasNaN: /\bNaN\b/.test(textContent),
              hasUndefined: /\bundefined\b/i.test(textContent),
              chartSvgs: document.querySelectorAll(
                '#instance-stats-root svg.main-svg'
              ).length,
            }
          })
          check(
            '/admin/instance-stats renders charts without NaN or undefined',
            statsState.hasPlotly &&
              !statsState.hasNaN &&
              !statsState.hasUndefined,
            `plotly=${statsState.hasPlotly} (loaded from cdn.plot.ly), svgs=${statsState.chartSvgs}, hasNaN=${statsState.hasNaN}, hasUndefined=${statsState.hasUndefined}`
          )
        }
      })

      // Step 5: System message: write it, ordinary person sees it on project list
      // and in editor without reload, clear it, it goes.
      // Names from:
      //   services/web/app/views/admin/index.pug
      //   services/web/app/src/Features/ServerAdmin/AdminController.mjs
      //   services/web/app/src/Features/SystemMessages/SystemMessageController.mjs
      //   services/web/frontend/js/shared/components/system-messages.tsx
      await step(admin.page, 'system message', async () => {
        await second.page.goto(`${base}/project`)
        await second.page.locator('main h1').first().waitFor()
        const secondEditorPage = await second.context.newPage()
        try {
          await open(secondEditorPage, secondProjectId)

          await admin.page.goto(`${base}/admin#system-messages`)
          await admin.page.locator('#system-message').fill(SYSTEM_MESSAGE)
          await admin.page
            .getByRole('button', { name: 'Post Message', exact: true })
            .click()
          await admin.page
            .locator('ul.system-messages li.system-message', {
              hasText: SYSTEM_MESSAGE,
            })
            .first()
            .waitFor()
          systemMessagePosted = true

          await second.page.reload()
          await second.page
            .locator('.system-messages .system-message', {
              hasText: SYSTEM_MESSAGE,
            })
            .first()
            .waitFor()
          await open(secondEditorPage, secondProjectId)
          await secondEditorPage
            .locator('.system-messages .system-message', {
              hasText: SYSTEM_MESSAGE,
            })
            .first()
            .waitFor()
          check(
            'system message appears on project list and editor',
            true,
            SYSTEM_MESSAGE
          )

          await admin.page.goto(`${base}/admin#system-messages`)
          await admin.page
            .getByRole('button', { name: 'Clear all messages', exact: true })
            .click()
          await admin.page
            .locator('ul.system-messages li.system-message', {
              hasText: SYSTEM_MESSAGE,
            })
            .waitFor({ state: 'detached' })
          systemMessagePosted = false

          await second.page.reload()
          await second.page.locator('main h1').first().waitFor()
          await open(secondEditorPage, secondProjectId)
          const remaining = await api(second, 'GET', '/system/messages')
          const goneAfterReload =
            Array.isArray(remaining.body) &&
            !remaining.body.some(m => m.content === SYSTEM_MESSAGE)
          check(
            'cleared system message is gone after reload',
            goneAfterReload,
            `messages=${JSON.stringify(remaining.body)}`
          )
        } finally {
          await secondEditorPage.close().catch(() => {})
        }
      })

      // Step 6: Suspend ordinary person: open editor stops, sign-in says why;
      // resume: they can sign in and their projects are there.
      // Names from:
      //   services/web/modules/admin-tools/frontend/js/user-list/components/table/cells/action-buttons/flag-user-button.tsx
      //   services/web/modules/admin-tools/frontend/js/user-list/components/modals/flag-user-modal.tsx
      //   services/web/modules/admin-tools/app/src/UserListController.mjs
      //   services/web/frontend/js/features/ide-react/hooks/use-socket-listeners.ts
      //   services/web/app/views/user/accountSuspended.pug
      //   services/web/locales/en.json
      await step(admin.page, 'suspend and resume user', async () => {
        const editorPage = await second.context.newPage()
        try {
          await open(editorPage, secondProjectId)

          await admin.page.goto(`${base}/admin/user`)
          await admin.page
            .getByRole('button', { name: 'All users', exact: true })
            .click()
          const searchInput = admin.page
            .locator('form.user-search input[name="search"]:visible')
            .first()
          await searchInput.fill(second.email)
          await waitForSingleUserRow(admin.page, second.email)
          const row = findUserRow(admin.page, second.email)
          await row.waitFor()
          await row
            .getByRole('button', { name: 'Suspend', exact: true })
            .click()
          const modal = admin.page.locator('#action-user-modal')
          await modal.waitFor()
          await modal
            .getByRole('button', { name: 'Suspend', exact: true })
            .click()
          await modal.waitFor({ state: 'detached' })
          secondSuspended = true

          const stopped = await until(
            editorPage,
            ({ projectId }) => {
              if (!location.pathname.includes(projectId)) return true
              const body = document.body.innerText
              return (
                body.includes('Removed from project') ||
                body.includes('removed from this project')
              )
            },
            { projectId: secondProjectId },
            15000
          )
            .then(() => true)
            // The question fails when the page leaves for the login page meanwhile
            .catch(() => editorPage.url().includes('/login'))
          await shot(editorPage, 'admin suspended open editor')
          check(
            'suspending stops the ordinary person open editor',
            stopped,
            `url=${editorPage.url()}`
          )

          const blockedContext = await browser.newContext({
            viewport: { width: 1280, height: 800 },
          })
          blockedContext.setDefaultTimeout(12000)
          const blockedPage = await blockedContext.newPage()
          try {
            await blockedPage.goto(`${base}/login`)
            await blockedPage.fill('#email', second.email)
            await blockedPage.fill('#password', process.env.CHECK_PASSWORD)
            await blockedPage.click('form button[type=submit]')
            await blockedPage.waitForURL(/\/account-suspended/, {
              timeout: 15000,
            })
            const reason = await blockedPage.locator('main').innerText()
            await shot(blockedPage, 'admin suspended sign-in')
            check(
              'sign-in explains that the account is suspended',
              reason.includes('Your account is suspended') &&
                reason.includes('Sorry, this account has been suspended.'),
              reason
            )
          } finally {
            await blockedContext.close()
          }

          // Resume the ordinary account.
          await admin.page
            .getByRole('button', { name: 'Suspended users', exact: true })
            .click()
          await searchInput.fill(second.email)
          await waitForSingleUserRow(admin.page, second.email)
          const suspendedRow = findUserRow(admin.page, second.email)
          await suspendedRow.waitFor()
          await suspendedRow
            .getByRole('button', { name: 'Resume', exact: true })
            .click()
          await modal.waitFor()
          await modal
            .getByRole('button', { name: 'Resume', exact: true })
            .click()
          await modal.waitFor({ state: 'detached' })
          secondSuspended = false
          await admin.page
            .getByRole('button', { name: 'All users', exact: true })
            .click()

          // Sign back in on second.page and refresh CSRF so end-of-run cleanup works.
          await second.page.goto(`${base}/login`)
          await second.page.fill('#email', second.email)
          await second.page.fill('#password', process.env.CHECK_PASSWORD)
          await Promise.all([
            second.page.waitForURL(/\/project/),
            second.page.click('form button[type=submit]'),
          ])
          await refreshCsrf(second)

          const projectRow = second.page.locator(
            `tr.project-list-row[data-project-id="${secondProjectId}"]`
          )
          await projectRow.waitFor({ timeout: 15000 })
          check(
            'resumed person can sign in and still has their project',
            true,
            secondProjectId
          )
        } finally {
          await editorPage.close().catch(() => {})
        }
      })

      // Step 7: Ordinary person gets 403 or redirect for every admin address and
      // request, and learns nothing from the answer.
      // Routes from:
      //   services/web/app/src/router.mjs
      //   services/web/modules/admin-tools/app/src/AdminToolsRouter.mjs
      //   services/web/modules/editor-waiting-room/app/src/EditorWaitingRoomRouter.mjs
      //   services/web/modules/instance-stats/app/src/InstanceStatsRouter.mjs
      //   services/web/modules/user-activate/app/src/UserActivateRouter.mjs
      //   services/web/modules/launchpad/app/src/LaunchpadRouter.mjs
      await step(
        second.page,
        'ordinary account denied admin routes',
        async () => {
          const checks = [
            { method: 'GET', url: '/admin', accept: 'text/html' },
            {
              method: 'POST',
              url: '/admin/openEditor',
              accept: 'application/json',
              optional: true,
            },
            {
              method: 'POST',
              url: '/admin/closeEditor',
              accept: 'application/json',
              optional: true,
            },
            {
              method: 'POST',
              url: '/admin/disconnectAllUsers',
              accept: 'application/json',
              optional: true,
            },
            {
              method: 'POST',
              url: '/admin/flushProjectToTpds',
              accept: 'application/json',
              data: { project_id: DUMMY_ID },
            },
            {
              method: 'POST',
              url: '/admin/pollDropboxForUser',
              accept: 'application/json',
              data: { user_id: DUMMY_ID },
            },
            {
              method: 'POST',
              url: '/admin/messages',
              accept: 'application/json',
              data: { content: '' },
            },
            {
              method: 'POST',
              url: '/admin/messages/clear',
              accept: 'application/json',
            },
            { method: 'GET', url: '/admin/capacity', accept: 'text/html' },
            {
              method: 'GET',
              url: '/admin/capacity/data',
              accept: 'application/json',
            },
            { method: 'GET', url: '/admin/user', accept: 'text/html' },
            {
              method: 'POST',
              url: '/admin/user/create',
              accept: 'application/json',
              data: { email: 'blocked@example.invalid' },
            },
            {
              method: 'POST',
              url: `/admin/user/${DUMMY_ID}/send-activation`,
              accept: 'application/json',
            },
            {
              method: 'GET',
              url: `/admin/user/${DUMMY_ID}/info`,
              accept: 'application/json',
            },
            {
              method: 'POST',
              url: '/admin/users',
              accept: 'application/json',
              data: {},
            },
            {
              method: 'POST',
              url: `/admin/user/${DUMMY_ID}/delete`,
              accept: 'application/json',
              data: {},
            },
            {
              method: 'POST',
              url: `/admin/user/${DUMMY_ID}/update`,
              accept: 'application/json',
              data: { suspended: true },
            },
            {
              method: 'GET',
              url: `/admin/user/${DUMMY_ID}/storage`,
              accept: 'application/json',
            },
            {
              method: 'POST',
              url: `/admin/user/${DUMMY_ID}/storage`,
              accept: 'application/json',
              data: { quotaMB: '2' },
            },
            {
              method: 'DELETE',
              url: `/admin/user/${DUMMY_ID}`,
              accept: 'application/json',
            },
            {
              method: 'POST',
              url: `/admin/user/${DUMMY_ID}/restore`,
              accept: 'application/json',
            },
            {
              method: 'POST',
              url: `/admin/user/${DUMMY_ID}/projects`,
              accept: 'application/json',
              data: {},
            },
            { method: 'GET', url: '/admin/project', accept: 'text/html' },
            {
              method: 'POST',
              url: `/admin/project/${DUMMY_ID}/trash`,
              accept: 'application/json',
              data: { userId: DUMMY_ID },
            },
            {
              method: 'POST',
              url: `/admin/project/${DUMMY_ID}/untrash`,
              accept: 'application/json',
              data: { userId: DUMMY_ID },
            },
            {
              method: 'DELETE',
              url: `/admin/project/${DUMMY_ID}/purge`,
              accept: 'application/json',
            },
            {
              method: 'DELETE',
              url: `/admin/project/${DUMMY_ID}`,
              accept: 'application/json',
            },
            {
              method: 'POST',
              url: `/admin/project/${DUMMY_ID}/undelete`,
              accept: 'application/json',
              data: {},
            },
            {
              method: 'GET',
              url: '/admin/active-projects',
              accept: 'application/json',
            },
            {
              method: 'GET',
              url: '/admin/active-projects',
              accept: 'text/html',
            },
            {
              method: 'GET',
              url: '/admin/editor-places',
              accept: 'application/json',
            },
            {
              method: 'POST',
              url: '/launchpad/send_test_email',
              accept: 'application/json',
              data: {},
            },
          ]
          if (hasInstanceStats) {
            checks.push(
              {
                method: 'GET',
                url: '/admin/instance-stats',
                accept: 'text/html',
              },
              {
                method: 'GET',
                url: '/admin/instance-stats/api/series?metric=user_count&window=month',
                accept: 'application/json',
              }
            )
          }
          if (hasAdminRegister) {
            checks.push(
              { method: 'GET', url: '/admin/register', accept: 'text/html' },
              {
                method: 'POST',
                url: '/admin/register',
                accept: 'application/json',
                data: {},
              }
            )
          }

          const secretValues = [
            admin.email,
            second.email,
            secondProjectId,
            adminProjectId,
            ...LEAK_MARKERS,
          ].filter(Boolean)

          const failures = []
          for (const reqSpec of checks) {
            const res = await rawRequest(
              second,
              reqSpec.method,
              reqSpec.url,
              reqSpec.data,
              reqSpec.accept
            )
            const is403 = res.status === 403
            const isRedirect =
              [301, 302, 303, 307, 308].includes(res.status) &&
              isSafeRedirect(res.location)
            const isOptionalMissing = Boolean(
              reqSpec.optional && res.status === 404
            )
            const leaked = secretValues.filter(marker =>
              res.bodyText.includes(marker)
            )
            let jsonSafe = true
            if (is403 && res.contentType.includes('application/json')) {
              try {
                const parsed = JSON.parse(res.bodyText)
                const keys = Object.keys(parsed ?? {})
                jsonSafe =
                  keys.length === 0 ||
                  (keys.length === 1 &&
                    keys[0] === 'code' &&
                    SAFE_403_CODES.has(parsed.code))
              } catch {
                jsonSafe = false
              }
            }
            if (
              (!is403 && !isRedirect && !isOptionalMissing) ||
              leaked.length ||
              !jsonSafe
            ) {
              failures.push(
                `${reqSpec.method} ${reqSpec.url}: status=${res.status}, loc=${res.location}, leaked=${leaked.join('|')}, jsonSafe=${jsonSafe}`
              )
            }
          }
          check(
            `ordinary account refused on all ${checks.length} admin routes with no leaks`,
            failures.length === 0,
            failures.join('; ') || `${checks.length} routes checked`
          )
        }
      )

      // Step 8: Templates: publish from a project, see in gallery as ordinary person,
      // open as a project, take it back.
      // Names from:
      //   services/web/modules/template-gallery/frontend/js/features/template/components/menubar-manage-template.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template/components/manage-template-modal/manage-template-modal.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template/components/manage-template-modal/manage-template-modal-content.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template/components/form/template-form-fields.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template-gallery/components/search-form.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template-gallery/components/template-gallery-entry.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template/components/template-details.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template/components/delete-template-button.tsx
      //   services/web/modules/template-gallery/frontend/js/features/template/components/modals/template-action-modal.tsx
      //   services/web/app/src/Features/Templates/TemplatesRouter.mjs
      //   services/web/locales/en.json
      await step(admin.page, 'publish, use and delete template', async () => {
        await open(admin.page, adminProjectId)
        const recompileButton = admin.page.getByRole('button', {
          name: 'Recompile',
          exact: true,
        })
        await waitEnabled(recompileButton, 45000)
        await recompileButton.click()
        await admin.page
          .locator('.pdfjs-viewer canvas')
          .first()
          .waitFor({ timeout: 45000 })
        await waitEnabled(recompileButton, 45000)

        await admin.page
          .locator('.menu-bar-toggle', { hasText: /^File$/ })
          .locator('visible=true')
          .first()
          .click()
        const publishMenuItem = admin.page.getByRole('menuitem', {
          name: 'Publish as a Template',
          exact: true,
        })
        if ((await publishMenuItem.count()) === 0) {
          await admin.page.keyboard.press('Escape')
          check(
            'template publishing is enabled on the test copy',
            false,
            'Publish as a Template menu item is absent (set OVERLEAF_TEMPLATE_GALLERY=true)'
          )
          return
        }
        await publishMenuItem.click()
        const publishModal = admin.page.locator('#publish-template-modal')
        await publishModal.waitFor()
        await publishModal.locator('#form-title').fill(TEMPLATE_NAME)
        await publishModal.locator('#form-author').fill(TEMPLATE_AUTHOR)
        await publishModal
          .locator('#form-description')
          .fill(TEMPLATE_DESCRIPTION)
        await publishModal.locator('#submit-publish-template').click()
        await admin.page.waitForURL(/\/template\/[0-9a-f]{24}/, {
          timeout: 30000,
        })
        templateId = templateIdFromUrl(admin.page.url())
        check(
          'admin publishes a project as a template',
          Boolean(templateId) &&
            (await admin.page.locator('h1').first().innerText()).includes(
              TEMPLATE_NAME
            ),
          templateId
        )

        // Ordinary person sees it in the gallery and opens it as a project.
        await second.page.goto(`${base}/templates/all`)
        const gallerySearch = second.page.locator(
          '#gallery-search-form-control'
        )
        await gallerySearch.waitFor()
        await gallerySearch.fill(TEMPLATE_NAME)
        const entryLink = second.page.locator(
          `a.thumbnail-link[href="/template/${templateId}"]`
        )
        await entryLink.waitFor({ timeout: 15000 })
        check(
          'ordinary person finds the published template in the gallery',
          true,
          TEMPLATE_NAME
        )

        await entryLink.click()
        await second.page.waitForURL(new RegExp(`/template/${templateId}`))
        await second.page
          .getByRole('link', { name: 'Open as Template', exact: true })
          .click()
        await second.page.waitForURL(/\/project\/[0-9a-f]{24}/, {
          timeout: 30000,
        })
        const openedProjectId = projectIdFromUrl(second.page.url())
        if (openedProjectId) removeLater(second, openedProjectId)
        await second.page
          .locator('.cm-content')
          .first()
          .waitFor({ timeout: 20000 })
        await second.page.waitForTimeout(1000)
        check(
          'ordinary person opens the template as a new project',
          Boolean(openedProjectId) &&
            (await text(second.page)).includes('Your abstract.'),
          openedProjectId
        )

        // Admin takes the template back (deletes it).
        await admin.page.goto(`${base}/template/${templateId}`)
        await admin.page
          .getByRole('button', { name: 'Delete', exact: true })
          .click()
        // Existing modal id in template-action-modal.tsx is spelled "action-tempate-modal".
        const deleteModal = admin.page.locator('#action-tempate-modal')
        await deleteModal.waitFor()
        await deleteModal
          .getByRole('button', { name: 'Confirm', exact: true })
          .click()
        await admin.page.waitForURL(
          url => !url.pathname.includes(`/template/${templateId}`),
          {
            timeout: 15000,
          }
        )

        const afterDelete = await api(
          second,
          'GET',
          `/api/template?key=_id&val=${templateId}`
        )
        await second.page.goto(`${base}/templates/all`)
        await second.page
          .locator('#gallery-search-form-control')
          .fill(TEMPLATE_NAME)
        await second.page.waitForTimeout(500)
        const stillVisible = await second.page
          .locator(`a.thumbnail-link[href="/template/${templateId}"]`)
          .count()
        const deleted = afterDelete.body == null && stillVisible === 0
        if (deleted) templateId = null
        check(
          'deleted template disappears from the gallery and API',
          deleted,
          `api=${JSON.stringify(afterDelete.body)}, galleryCount=${stillVisible}`
        )
      })
    } finally {
      if (templateId) {
        await api(admin, 'DELETE', `/template/${templateId}/delete`).catch(
          () => {}
        )
      }
      if (systemMessagePosted) {
        await api(admin, 'POST', '/admin/messages/clear').catch(() => {})
      }
      if (secondSuspended && secondUserId) {
        await api(admin, 'POST', `/admin/user/${secondUserId}/update`, {
          suspended: false,
        }).catch(() => {})
        try {
          await second.page.goto(`${base}/login`)
          await second.page.fill('#email', second.email)
          await second.page.fill('#password', process.env.CHECK_PASSWORD)
          await Promise.all([
            second.page.waitForURL(/\/project/),
            second.page.click('form button[type=submit]'),
          ])
          await refreshCsrf(second)
        } catch {
          // Best-effort recovery for project cleanup in lib.mjs.
        }
      }
      await api(admin, 'POST', '/user/settings', {
        overallTheme: originalAdminTheme,
      }).catch(() => {})
    }
  }
)
