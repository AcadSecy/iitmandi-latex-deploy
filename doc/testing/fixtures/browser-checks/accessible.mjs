// Accessibility in a real browser: opens the sign-in page, the project list,
// the editor (Code and Visual), the share dialog, the settings (account page
// and editor dialog), the bibliography form, the history view, the template
// gallery and the help pages. Runs axe-core (WCAG 2.1 A and AA) on each at
// 1280 and 390 pixels in light and dark, then walks with Tab through the
// project list, the editor toolbar and the Share dialog.
//
// How axe-core is found: services/web/package.json lists @storybook/addon-a11y,
// which brings axe-core (4.11.3 in yarn.lock) into .yarn/cache/axe-core-npm-*.zip.
// The script tries require.resolve('axe-core/axe.min.js') first (for Yarn PnP
// or NODE_PATH), then reads node_modules/axe-core/axe.min.js from that zip
// using Node's built-in fs and zlib modules.
//
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node accessible.mjs <base> <outdir>
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import zlib from 'node:zlib'
import { api, base, check, newProject, open, run, shot, step } from './lib.mjs'

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const THEMES = [
  { name: 'light', overallTheme: 'light-', expectedDataTheme: 'light' },
  { name: 'dark', overallTheme: '', expectedDataTheme: 'default' },
]
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')

function readZipEntry(zipPath, entryName) {
  const buf = fs.readFileSync(zipPath)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd === -1) throw new Error(`not a zip file: ${zipPath}`)
  const count = buf.readUInt16LE(eocd + 10)
  let offset = buf.readUInt32LE(eocd + 16)
  if (count === 0xffff || offset === 0xffffffff) {
    throw new Error(`ZIP64 archives are not supported: ${zipPath}`)
  }
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`invalid central directory in ${zipPath}`)
    }
    const method = buf.readUInt16LE(offset + 10)
    const compSize = buf.readUInt32LE(offset + 20)
    const nameLen = buf.readUInt16LE(offset + 28)
    const extraLen = buf.readUInt16LE(offset + 30)
    const commentLen = buf.readUInt16LE(offset + 32)
    const localOffset = buf.readUInt32LE(offset + 42)
    if (compSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error(`ZIP64 entry is not supported: ${zipPath}`)
    }
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen)
    if (name === entryName) {
      if (
        localOffset + 30 > buf.length ||
        buf.readUInt32LE(localOffset) !== 0x04034b50
      ) {
        throw new Error(`invalid local header in ${zipPath}`)
      }
      const localNameLen = buf.readUInt16LE(localOffset + 26)
      const localExtraLen = buf.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + localNameLen + localExtraLen
      const data = buf.subarray(start, start + compSize)
      if (data.length !== compSize) {
        throw new Error(`truncated entry ${entryName} in ${zipPath}`)
      }
      if (method === 0) return data.toString('utf8')
      if (method === 8) return zlib.inflateRawSync(data).toString('utf8')
      throw new Error(`unsupported zip compression method ${method}`)
    }
    offset += 46 + nameLen + extraLen + commentLen
  }
  throw new Error(`${entryName} not found in ${zipPath}`)
}

function loadAxeSource() {
  try {
    const resolved = createRequire(import.meta.url).resolve(
      'axe-core/axe.min.js'
    )
    return {
      source: fs.readFileSync(resolved, 'utf8'),
      from: resolved,
    }
  } catch {
    // Expected outside Yarn PnP; read from the repository's Yarn cache.
  }
  const cacheDir = path.join(REPO_ROOT, '.yarn', 'cache')
  if (!fs.existsSync(cacheDir)) {
    console.error(`axe-core not found: ${cacheDir} does not exist`)
    process.exit(2)
  }
  const zips = fs
    .readdirSync(cacheDir)
    .filter(file => /^axe-core-npm-.*\.zip$/.test(file))
    .sort()
  if (!zips.length) {
    console.error(`no axe-core-npm-*.zip found in ${cacheDir}`)
    process.exit(2)
  }
  const zipPath = path.join(cacheDir, zips.at(-1))
  return {
    source: readZipEntry(zipPath, 'node_modules/axe-core/axe.min.js'),
    from: zipPath,
  }
}

const axe = loadAxeSource()
console.log('INFO axe-core loaded from', path.relative(REPO_ROOT, axe.from))
console.log(
  'INFO exclusions: color-contrast skips .cm-editor .cm-line and .cm-editor .cm-lineNumbers outside .history-react (user-chosen editor colour themes); scrollable-region-focusable skips .cm-scroller when it contains a focusable .cm-content (axe-core 4.11.3 ignores contenteditable="true" without tabindex)'
)

async function runAxe(page, label, extraNote = '') {
  await page.waitForTimeout(300)
  const hasAxe = await page.evaluate(() => Boolean(window.axe))
  if (!hasAxe) await page.addScriptTag({ content: axe.source })
  const result = await page.evaluate(async tags => {
    const violations = []
    let incomplete = 0
    const collect = out => {
      violations.push(...out.violations)
      incomplete += out.incomplete.length
    }

    // Run all rules except the two that need targeted exclusions below.
    collect(
      await window.axe.run(document, {
        runOnly: { type: 'tag', values: tags },
        rules: {
          'color-contrast': { enabled: false },
          'scrollable-region-focusable': { enabled: false },
        },
      })
    )

    // The user chooses the editor colour theme, so skip all words and line
    // numbers in the source editor for color-contrast only. Keep checking the
    // history diff viewer, which uses fixed colours. All other rules still
    // inspect every editor element.
    const themeIgnored = Array.from(
      document.querySelectorAll(
        '.cm-editor .cm-line, .cm-editor .cm-lineNumbers'
      )
    ).filter(el => !el.closest('.history-react'))
    collect(
      await window.axe.run(
        themeIgnored.length
          ? { include: [document], exclude: themeIgnored }
          : document,
        { runOnly: { type: 'rule', values: ['color-contrast'] } }
      )
    )

    // CodeMirror 6 gives .cm-scroller tabindex="-1" and puts the focusable
    // .cm-content inside it. axe-core 4.11.3 does not count contenteditable
    // without tabindex as tabbable, so it reports a false positive in edit
    // mode. Skip .cm-scroller only while it holds a focusable .cm-content.
    const scrollerIgnored = Array.from(
      document.querySelectorAll('.cm-scroller')
    ).filter(el =>
      Boolean(
        el.querySelector(
          '.cm-content[contenteditable="true"], .cm-content[tabindex="0"]'
        )
      )
    )
    collect(
      await window.axe.run(
        scrollerIgnored.length
          ? { include: [document], exclude: scrollerIgnored }
          : document,
        { runOnly: { type: 'rule', values: ['scrollable-region-focusable'] } }
      )
    )

    return {
      dataTheme: document.body.dataset.theme ?? 'unset',
      violations: violations.map(v => ({
        id: v.id,
        impact: v.impact,
        count: v.nodes.length,
        target: v.nodes[0]?.target?.join(' ') ?? '',
      })),
      incomplete,
    }
  }, AXE_TAGS)
  const summary = result.violations
    .map(v => `${v.id} (${v.impact}, ${v.count}): ${v.target}`)
    .join('; ')
  const note = [
    `data-theme=${result.dataTheme}`,
    extraNote,
    summary || `incomplete=${result.incomplete}`,
  ]
    .filter(Boolean)
    .join(', ')
  check(`axe ${label}`, result.violations.length === 0, note)
  await shot(page, `axe ${label}`)
}

async function readFocusState(page) {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!el || el === document.body || el === document.documentElement) {
      return { lost: true, visible: false, desc: 'body' }
    }
    const labelFor = el.id
      ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
      : null
    const tagsWrapper = el.closest('.tags-input .tags')
    const elStyle = getComputedStyle(el)
    const isVisuallyHidden =
      el.getBoundingClientRect().width <= 2 &&
      el.getBoundingClientRect().height <= 2 &&
      elStyle.overflow === 'hidden'
    const targets = [el]
    if (isVisuallyHidden && labelFor) targets.push(labelFor)
    if (tagsWrapper) targets.push(tagsWrapper)

    const hasAlpha = color => {
      const m = color.match(/rgba?\(([^)]+)\)/)
      if (!m) return color !== 'transparent'
      const parts = m[1].split(/[,\s/]+/).filter(Boolean)
      return parts.length < 4 || Number(parts[3]) > 0
    }
    const hasOutline = style =>
      style.outlineStyle !== 'none' &&
      parseFloat(style.outlineWidth) >= 1 &&
      hasAlpha(style.outlineColor)
    const hasShadow = style => {
      if (!style.boxShadow || style.boxShadow === 'none') return false
      return style.boxShadow.split(/,(?![^(]*\))/).some(part => {
        const colorMatch = part.match(/rgba?\([^)]+\)/)
        if (!colorMatch || !hasAlpha(colorMatch[0])) return false
        const lengths = part
          .replace(colorMatch[0], '')
          .match(/-?\d+(?:\.\d+)?px/g)
        return Boolean(lengths?.some(len => Math.abs(parseFloat(len)) >= 1))
      })
    }

    const indicator = targets.find(target => {
      const style = getComputedStyle(target)
      return hasOutline(style) || hasShadow(style)
    })
    const rectTarget = isVisuallyHidden && labelFor ? labelFor : el
    const rect = rectTarget.getBoundingClientRect()
    const rectStyle = getComputedStyle(rectTarget)
    const onScreen =
      rect.width > 0 && rect.height > 0 && rectStyle.visibility !== 'hidden'
    const desc = [
      el.tagName.toLowerCase(),
      el.id ? `#${el.id}` : '',
      el.getAttribute('aria-label') ||
        el.textContent?.trim().slice(0, 30) ||
        '',
    ]
      .filter(Boolean)
      .join(' ')
    return {
      lost: false,
      visible: Boolean(indicator) && onScreen,
      hasIndicator: Boolean(indicator),
      onScreen,
      focusVisible: el.matches(':focus-visible'),
      desc,
    }
  })
}

async function switchEditorMode(page, mode) {
  const pattern = new RegExp(`^${mode}$`, 'i')
  const radio = page.getByRole('radio', { name: pattern })
  if (await radio.count()) {
    if (await radio.first().isChecked()) {
      return
    }
    if (await radio.first().isDisabled()) {
      throw new Error(`editor mode "${mode}" is disabled`)
    }
    const id = await radio.first().getAttribute('id')
    if (id) {
      await page.locator(`label[for="${id}"]`).first().click()
    } else {
      await radio.first().check({ force: true })
    }
    await page.waitForTimeout(800)
    return
  }
  const alt = page
    .getByRole('tab', { name: pattern })
    .or(page.getByRole('button', { name: pattern }))
  if (await alt.count()) {
    await alt.first().click()
    await page.waitForTimeout(800)
  }
}

async function ensureEditorPane(page, paneName) {
  const pattern = new RegExp(`^(?:${paneName})$`, 'i')
  const switcher = page.locator('.mobile-pane-switcher')
  const tab = switcher
    .getByRole('tab', { name: pattern })
    .or(switcher.getByRole('button', { name: pattern }))
    .locator('visible=true')
  if (await tab.count()) {
    await tab.first().click()
    await page.waitForTimeout(400)
  }
}

await run({ accounts: ['owner'] }, async ({ owner }, browser) => {
  const id = await newProject(owner, 'accessibility')
  const storageState = await owner.context.storageState()
  const originalTheme = await owner.page.evaluate(() => {
    const raw = document
      .querySelector('meta[name="ol-userSettings"]')
      ?.getAttribute('content')
    try {
      return JSON.parse(raw || '{}').overallTheme ?? ''
    } catch {
      return ''
    }
  })

  try {
    for (const theme of THEMES) {
      const saved = await api(owner, 'POST', '/user/settings', {
        overallTheme: theme.overallTheme,
      })
      check(
        `set theme to ${theme.name}`,
        saved.status === 200,
        `status=${saved.status}`
      )

      for (const viewport of VIEWPORTS) {
        const tag = `${viewport.width} ${theme.name}`
        const anonContext = await browser.newContext({
          viewport,
          colorScheme: theme.name,
          bypassCSP: true,
        })
        anonContext.setDefaultTimeout(15000)
        const anonPage = await anonContext.newPage()
        await step(anonPage, `${tag} sign-in`, async () => {
          await anonPage.goto(`${base}/login`)
          await anonPage.locator('main h1').first().waitFor()
          await runAxe(anonPage, `${tag} sign-in`)
        })
        await anonContext.close()

        const context = await browser.newContext({
          viewport,
          colorScheme: theme.name,
          bypassCSP: true,
          storageState,
        })
        context.setDefaultTimeout(15000)
        const page = await context.newPage()

        await step(page, `${tag} project list`, async () => {
          await page.goto(`${base}/project`)
          await page.locator('main h1').first().waitFor()
          await page.waitForTimeout(600)
          const actual = await page.evaluate(() => document.body.dataset.theme)
          check(
            `${tag} project list theme`,
            actual === theme.expectedDataTheme,
            `data-theme=${actual}, expected=${theme.expectedDataTheme}`
          )
          await runAxe(page, `${tag} project list`)
        })

        await step(page, `${tag} editor code`, async () => {
          await open(page, id)
          await ensureEditorPane(page, 'code|editor')
          await switchEditorMode(page, 'code')
          await page.locator('.cm-content').first().waitFor()
          const actual = await page.evaluate(() => document.body.dataset.theme)
          check(
            `${tag} editor code theme`,
            actual === theme.expectedDataTheme,
            `data-theme=${actual}, expected=${theme.expectedDataTheme}`
          )
          await runAxe(page, `${tag} editor code`)
        })

        await step(page, `${tag} editor visual`, async () => {
          await switchEditorMode(page, 'visual')
          await page.waitForTimeout(600)
          await runAxe(page, `${tag} editor visual`)
          await switchEditorMode(page, 'code')
        })

        await step(page, `${tag} share dialog`, async () => {
          await page
            .getByRole('button', { name: /^share$/i })
            .locator('visible=true')
            .first()
            .click()
          await page.locator('[role="dialog"]').first().waitFor()
          await runAxe(page, `${tag} share dialog`)
          await page.keyboard.press('Escape')
          await page
            .locator('[role="dialog"]')
            .first()
            .waitFor({ state: 'detached' })
        })

        await step(page, `${tag} editor settings dialog`, async () => {
          const fileBtn = page
            .locator('.menu-bar-toggle', { hasText: /^File$/ })
            .or(page.getByRole('button', { name: /^(file|menu)$/i }))
            .locator('visible=true')
            .first()
          await fileBtn.click()
          await page
            .getByRole('menuitem', { name: /^settings$/i })
            .first()
            .click()
          await page.locator('[role="dialog"]').first().waitFor()
          await runAxe(page, `${tag} editor settings dialog`)
          await page.keyboard.press('Escape')
          await page
            .locator('[role="dialog"]')
            .first()
            .waitFor({ state: 'detached' })
        })

        await step(page, `${tag} bibliography form`, async () => {
          const bibEditorEnabled = await page.evaluate(() => {
            const raw = document
              .querySelector('meta[name="ol-ExposedSettings"]')
              ?.getAttribute('content')
            try {
              return Boolean(JSON.parse(raw || '{}').enableBibEditor)
            } catch {
              return false
            }
          })
          if (!bibEditorEnabled) {
            console.log(
              `INFO skipping ${tag} bibliography form (enableBibEditor is false)`
            )
            return
          }
          await ensureEditorPane(page, 'files')
          const bibItem = page
            .getByRole('treeitem', { name: /sample\.bib/i })
            .first()
          await bibItem.waitFor()
          await bibItem.click()
          await page.waitForFunction(() => {
            const treeSelected = Array.from(
              document.querySelectorAll('[role="treeitem"]')
            ).some(
              el =>
                el.getAttribute('aria-selected') === 'true' &&
                /sample\.bib/i.test(
                  el.getAttribute('aria-label') || el.textContent || ''
                )
            )
            const tabRow = document.querySelector('.editor-tabs-row')
            const tabSelected =
              !tabRow ||
              Array.from(tabRow.querySelectorAll('[role="tab"]')).some(
                el =>
                  el.getAttribute('aria-selected') === 'true' &&
                  /sample\.bib/i.test(
                    el.getAttribute('aria-label') || el.textContent || ''
                  )
              )
            return treeSelected && tabSelected
          })
          await ensureEditorPane(page, 'code|editor')
          await page.waitForFunction(
            () => {
              const input = document.querySelector(
                'input[name="editor"][value="rich-text"]'
              )
              return Boolean(input && !input.disabled)
            },
            undefined,
            { timeout: 15000 }
          )
          await switchEditorMode(page, 'visual')
          await page.locator('.bibtex-visual-editor').first().waitFor()
          const card = page.locator('.bibtex-entry-card').first()
          if (await card.count()) {
            const openBtn = card.locator('.bibtex-entry-card-open-btn')
            if (await openBtn.count()) await openBtn.click()
            else await card.click()
          } else {
            await page.getByRole('button', { name: /^add$/i }).first().click()
            await page
              .getByRole('menuitem', { name: /enter manually/i })
              .first()
              .click()
          }
          await page.locator('.bibtex-entry-form').first().waitFor()
          await runAxe(page, `${tag} bibliography form`)
          if (await page.locator('[role="dialog"]').count()) {
            await page.keyboard.press('Escape')
            await page
              .locator('[role="dialog"]')
              .first()
              .waitFor({ state: 'detached' })
          }
          await ensureEditorPane(page, 'files')
          await page
            .getByRole('treeitem', { name: /main\.tex/i })
            .first()
            .click()
          await page.waitForFunction(() => {
            const treeSelected = Array.from(
              document.querySelectorAll('[role="treeitem"]')
            ).some(
              el =>
                el.getAttribute('aria-selected') === 'true' &&
                /main\.tex/i.test(
                  el.getAttribute('aria-label') || el.textContent || ''
                )
            )
            const tabRow = document.querySelector('.editor-tabs-row')
            const tabSelected =
              !tabRow ||
              Array.from(tabRow.querySelectorAll('[role="tab"]')).some(
                el =>
                  el.getAttribute('aria-selected') === 'true' &&
                  /main\.tex/i.test(
                    el.getAttribute('aria-label') || el.textContent || ''
                  )
              )
            return treeSelected && tabSelected
          })
          await ensureEditorPane(page, 'code|editor')
          await page.waitForFunction(
            () => {
              const input = document.querySelector(
                'input[name="editor"][value="cm6"]'
              )
              return Boolean(input && !input.disabled)
            },
            undefined,
            { timeout: 15000 }
          )
          await switchEditorMode(page, 'code')
        })

        await step(page, `${tag} history view`, async () => {
          await page
            .getByRole('button', { name: /^history$/i })
            .locator('visible=true')
            .first()
            .click()
          await page.locator('.history-react').first().waitFor()
          await page.waitForTimeout(800)
          await runAxe(page, `${tag} history view`)
          const back = page
            .getByRole('button', { name: /back to editor/i })
            .locator('visible=true')
          if (await back.count()) await back.first().click()
        })

        await step(page, `${tag} account settings`, async () => {
          await page.goto(`${base}/user/settings`)
          await page.locator('main h1').first().waitFor()
          await runAxe(page, `${tag} account settings`)
        })

        await step(page, `${tag} template gallery`, async () => {
          const response = await page.goto(`${base}/templates`)
          check(
            `${tag} template gallery opens`,
            Boolean(response && response.status() < 400),
            `status=${response?.status()}`
          )
          await page.locator('main h1').first().waitFor()
          await runAxe(page, `${tag} template gallery`)
          const allLink = page.locator('a[href="/templates/all"]').first()
          if (await allLink.count()) {
            await page.goto(`${base}/templates/all`)
            await page.locator('main h1').first().waitFor()
            await runAxe(page, `${tag} template gallery all`)
          }
        })

        await step(page, `${tag} help pages`, async () => {
          await page.goto(`${base}/learn`)
          await page.locator('main h1').first().waitFor()
          await runAxe(page, `${tag} help`)
          const extraHelpUrls = await page.evaluate(() => {
            const wanted = ['/report-problem', '/license']
            return wanted.filter(href =>
              Boolean(document.querySelector(`a[href="${href}"]`))
            )
          })
          for (const href of extraHelpUrls) {
            const response = await page.goto(`${base}${href}`)
            if (response && response.status() < 400) {
              await page.locator('main h1').first().waitFor()
              await runAxe(page, `${tag} help ${href.slice(1)}`)
            }
          }
        })

        await context.close()
      }
    }

    // Keyboard Tab walks at 1280px in light mode
    await api(owner, 'POST', '/user/settings', { overallTheme: 'light-' })
    const walkContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: 'light',
      bypassCSP: true,
      storageState,
    })
    walkContext.setDefaultTimeout(15000)
    const walkPage = await walkContext.newPage()

    await step(walkPage, 'tab walk project list', async () => {
      await walkPage.goto(`${base}/project`)
      await walkPage.locator('main h1').first().waitFor()
      await walkPage.waitForTimeout(500)
      await walkPage.evaluate(() => {
        window.__axeWalkSeen = new Set()
      })
      const problems = []
      let stops = 0
      try {
        for (let i = 0; i < 40; i++) {
          await walkPage.keyboard.press('Tab')
          const state = await readFocusState(walkPage)
          if (state.lost && stops > 0) {
            const checkAll = await walkPage.evaluate(() => {
              const seen = window.__axeWalkSeen
              const seenRadios = new Map()
              for (const item of seen) {
                if (
                  item.tagName === 'INPUT' &&
                  item.type === 'radio' &&
                  item.name
                ) {
                  const scope = item.form || document
                  let names = seenRadios.get(scope)
                  if (!names) seenRadios.set(scope, (names = new Set()))
                  names.add(item.name)
                }
              }
              const isTabbableVisible = el => {
                if (el.matches(':disabled')) return false
                if (el.tagName === 'INPUT' && el.type === 'hidden') return false
                if (el.tabIndex < 0) return false
                if (el.closest('[hidden], [inert]')) return false
                let details = el.closest('details')
                while (details) {
                  if (!details.open) {
                    const summary = details.querySelector(':scope > summary')
                    if (!summary || !summary.contains(el)) return false
                  }
                  details = details.parentElement?.closest('details') ?? null
                }
                if (
                  el.tagName === 'INPUT' &&
                  el.type === 'radio' &&
                  el.name &&
                  !el.checked &&
                  seenRadios.get(el.form || document)?.has(el.name)
                ) {
                  return false
                }
                const style = getComputedStyle(el)
                if (style.display === 'none' || style.visibility === 'hidden') {
                  return false
                }
                const rect = el.getBoundingClientRect()
                return rect.width > 0 && rect.height > 0
              }
              const candidates = Array.from(
                document.querySelectorAll(
                  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])'
                )
              ).filter(isTabbableVisible)
              const unseen = candidates.filter(el => !seen.has(el))
              return {
                allSeen: unseen.length === 0,
                unseenCount: unseen.length,
                unseenSample: unseen
                  .slice(0, 3)
                  .map(
                    el =>
                      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`
                  ),
              }
            })
            if (checkAll.allSeen) break
            stops++
            problems.push(
              `stop ${stops} (${state.desc}): lost=${state.lost} visible=${state.visible} focusVisible=${state.focusVisible} unseen=${checkAll.unseenCount} (${checkAll.unseenSample.join(', ')})`
            )
            continue
          }
          stops++
          if (state.lost || !state.visible) {
            problems.push(
              `stop ${stops} (${state.desc}): lost=${state.lost} visible=${state.visible} focusVisible=${state.focusVisible}`
            )
          }
          const wrapped = await walkPage.evaluate(() => {
            const el = document.activeElement
            if (!el) return false
            if (window.__axeWalkSeen.has(el)) return true
            window.__axeWalkSeen.add(el)
            return false
          })
          if (wrapped && stops > 5) break
        }
      } finally {
        await walkPage.evaluate(() => {
          delete window.__axeWalkSeen
        })
      }
      check(
        'tab walk project list: focus stays visible and is never lost',
        stops >= 3 && problems.length === 0,
        problems.join('; ') || `${stops} stops`
      )
    })

    await step(walkPage, 'tab walk editor toolbar', async () => {
      await open(walkPage, id)
      await switchEditorMode(walkPage, 'code')
      const problems = []
      let stops = 0
      let sawModeSwitch = false

      const walkBar = async selector => {
        const started = await walkPage.evaluate(sel => {
          const bar = document.querySelector(sel)
          const first = bar?.querySelector(
            'a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]'
          )
          if (!first) return false
          window.__axeWalkFirst = first
          window.__axeWalkSeen = new Set([first])
          first.focus()
          return true
        }, selector)
        if (!started) throw new Error(`no focusable item in ${selector}`)
        try {
          // Programmatic focus after a mouse click can leave :focus-visible
          // false; bounce with Tab and Shift+Tab so the first stop is reached
          // in keyboard modality.
          const isFocusVisible = await walkPage.evaluate(() =>
            Boolean(document.activeElement?.matches(':focus-visible'))
          )
          if (!isFocusVisible) {
            await walkPage.keyboard.press('Tab')
            await walkPage.keyboard.press('Shift+Tab')
            const backOnFirst = await walkPage.evaluate(
              () => document.activeElement === window.__axeWalkFirst
            )
            if (!backOnFirst) {
              await walkPage.evaluate(() => window.__axeWalkFirst?.focus())
            }
          }
          const firstState = await readFocusState(walkPage)
          stops++
          if (firstState.lost || !firstState.visible) {
            problems.push(
              `${selector} stop 0 (${firstState.desc}): lost=${firstState.lost} visible=${firstState.visible} focusVisible=${firstState.focusVisible}`
            )
          }
          for (let i = 0; i < 40; i++) {
            await walkPage.keyboard.press('Tab')
            const info = await walkPage.evaluate(sel => {
              const el = document.activeElement
              const wrapped = el ? window.__axeWalkSeen.has(el) : false
              if (el) window.__axeWalkSeen.add(el)
              return {
                inBar: Boolean(el?.closest(sel)),
                isModeSwitch: Boolean(el?.closest('.editor-toggle-switch')),
                wrapped,
              }
            }, selector)
            if (!info.inBar) break
            const state = await readFocusState(walkPage)
            stops++
            if (info.isModeSwitch) sawModeSwitch = true
            if (state.lost || !state.visible) {
              problems.push(
                `${selector} stop ${i + 1} (${state.desc}): lost=${state.lost} visible=${state.visible} focusVisible=${state.focusVisible}`
              )
            }
            if (info.wrapped && i > 3) break
          }
        } finally {
          await walkPage.evaluate(() => {
            delete window.__axeWalkFirst
            delete window.__axeWalkSeen
          })
        }
      }

      // Walk the project toolbar and the editor formatting toolbar separately
      // because the sidebar rail sits between them in tab order.
      await walkBar('.ide-redesign-toolbar')
      await walkBar('.ol-cm-toolbar')
      check(
        'tab walk editor toolbar: focus stays visible and is never lost',
        stops >= 5 && sawModeSwitch && problems.length === 0,
        problems.join('; ') || `${stops} stops, modeSwitch=${sawModeSwitch}`
      )
    })

    await step(walkPage, 'tab walk share dialog', async () => {
      const opener = walkPage
        .getByRole('button', { name: /^share$/i })
        .locator('visible=true')
        .first()
      await opener.focus()
      const marked = await opener.evaluate(el => {
        el.dataset.axeWalkOpener = '1'
        return document.activeElement === el
      })
      if (!marked) throw new Error('could not focus Share button')
      await walkPage.keyboard.press('Enter')
      await walkPage.locator('[role="dialog"]').first().waitFor()
      await walkPage.waitForTimeout(300)

      const startedInside = await walkPage.evaluate(() =>
        Boolean(
          document
            .querySelector('[role="dialog"]')
            ?.contains(document.activeElement)
        )
      )
      const problems = []
      if (!startedInside) problems.push('focus did not move inside dialog')
      let stops = 0
      for (let i = 0; i < 20; i++) {
        const state = await readFocusState(walkPage)
        const inside = await walkPage.evaluate(() =>
          Boolean(
            document
              .querySelector('[role="dialog"]')
              ?.contains(document.activeElement)
          )
        )
        stops++
        if (state.lost || !state.visible || !inside) {
          problems.push(
            `stop ${stops} (${state.desc}): lost=${state.lost} visible=${state.visible} focusVisible=${state.focusVisible} inside=${inside}`
          )
        }
        await walkPage.keyboard.press('Tab')
      }
      await walkPage.keyboard.press('Escape')
      await walkPage
        .locator('[role="dialog"]')
        .first()
        .waitFor({ state: 'detached' })
      await walkPage.waitForTimeout(200)
      const returned = await walkPage.evaluate(
        () =>
          document.activeElement ===
          document.querySelector('[data-axe-walk-opener="1"]')
      )
      check(
        'tab walk share dialog: trapped, visible, and Escape returns focus',
        stops >= 3 && problems.length === 0 && returned,
        problems.join('; ') || `${stops} stops, returned=${returned}`
      )
    })

    await walkContext.close()
  } finally {
    await api(owner, 'POST', '/user/settings', {
      overallTheme: originalTheme,
    }).catch(() => {})
  }
})
