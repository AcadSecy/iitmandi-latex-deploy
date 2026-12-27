// Import three projects, check their compiles, then invite people from the
// report. The test copy must restrict invitations to existing accounts.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { api, base, check, open, removeLater, run, shot, step } from './lib.mjs'

const MAKE_ZIP = String.raw`
import io, sys, zipfile

out = io.BytesIO()
with zipfile.ZipFile(out, 'w') as archive:
    for number, name in enumerate(sys.argv[2:], 1):
        project = io.BytesIO()
        source = r'\documentclass{article}' '\n'
        if number == 3:
            source += (r'\usepackage{fontspec}' '\n'
                       r'\setmainfont{Missing Import Fixture Font}' '\n'
                       r'\begin{document}\end{document}' '\n'
                       f'% Imported project {number}.\n')
        else:
            source += (r'\begin{document}' '\n'
                       f'Imported project {number}.\n'
                       r'\end{document}' '\n')
        with zipfile.ZipFile(project, 'w') as inner:
            inner.writestr(sys.argv[1] + 'main.tex', source)
        archive.writestr(name + '.zip', project.getvalue())
sys.stdout.buffer.write(out.getvalue())
`

const denied = status => [302, 401, 403, 404].includes(status)
const projectList = `${base}/project`
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const focused = locator => locator.evaluate(el => el === document.activeElement)
const paste = (input, emails) =>
  input.evaluate((element, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      })
    )
  }, emails.join(', '))

// A page can hide horizontal overflow. Check the text as well as its container.
async function fits(locator) {
  return locator.evaluate(root => {
    const { left, right } = root.getBoundingClientRect()
    if (
      left < -1 ||
      right > document.documentElement.clientWidth + 1 ||
      root.scrollWidth > root.clientWidth + 1
    )
      return false
    const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (text.nextNode()) {
      const node = text.currentNode
      if (
        !node.textContent.trim() ||
        node.parentElement.closest('.visually-hidden')
      )
        continue
      range.selectNodeContents(node)
      if (
        [...range.getClientRects()].some(
          rect => rect.left < left - 1 || rect.right > right + 1
        )
      ) {
        return false
      }
    }
    return true
  })
}

// The lowest contrast of the texts that a locator finds with what is behind them
async function contrast(locator) {
  const ratios = await locator.evaluateAll(elements => {
    const parts = color => color.match(/[\d.]+/g).map(Number)
    const light = color => {
      const [r, g, b] = parts(color).map(value => {
        const v = value / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    return elements.map(element => {
      let behind = element
      while (parts(getComputedStyle(behind).backgroundColor)[3] === 0) {
        behind = behind.parentElement
      }
      const [low, high] = [
        light(getComputedStyle(element).color),
        light(getComputedStyle(behind).backgroundColor),
      ].sort((a, b) => a - b)
      return (high + 0.05) / (low + 0.05)
    })
  })
  return Math.min(...ratios)
}

await run(
  { accounts: ['owner', 'second', 'invited'] },
  async ({ owner, second, invited }) => {
    const people = [owner, second, invited]
    const page = owner.page
    const known = [second.email, invited.email]
    const missing = `no-account-${randomUUID().slice(0, 8)}@example.invalid`
    const addresses = [...known, missing]
    const originalThemes = await Promise.all(
      people.map(({ page }) =>
        page
          .locator('meta[name="ol-userSettings"]')
          .evaluate(meta => JSON.parse(meta.content).overallTheme ?? '')
      )
    )
    const setTheme = async (person, overallTheme) => {
      const { status } = await api(person, 'POST', '/user/settings', {
        overallTheme,
      })
      check(
        `import-share sets theme for ${person.name}`,
        status === 200,
        status
      )
    }

    async function one(width, theme) {
      const tag = `import-share-${width}-${theme}`
      const verify = (name, ok, detail) => check(`${tag} ${name}`, ok, detail)
      const prefix = `Browser check: import ${randomUUID().slice(0, 8)}`
      const names = ['Notes', 'शोधपत्र', 'LongProjectName'.repeat(8)].map(
        name => `${prefix} ${name}`.slice(0, 150)
      )
      const zip = execFileSync('python3', ['-I', '-c', MAKE_ZIP, '', ...names])
      const report = page.getByRole('dialog', {
        name: 'Import projects',
        exact: true,
      })
      const projects = []
      const invites = []
      const uploads = []
      const watchInvites = request => {
        const { pathname } = new URL(request.url())
        if (
          request.method() === 'POST' &&
          /^\/project\/[^/]+\/invite(?:\/|$)/.test(pathname)
        ) {
          const { email, privileges } = request.postDataJSON() ?? {}
          invites.push([pathname, email, privileges])
        }
      }
      const watchUploads = response => {
        if (
          response.ok() &&
          new URL(response.url()).pathname === '/project/new/upload'
        ) {
          uploads.push(
            response.json().then(({ project_id: id, unchanged }) => {
              if (!unchanged) removeLater(owner, id)
            })
          )
        }
      }
      const picture = async (screen, name, anchor, bounds) => {
        if (anchor) await anchor.scrollIntoViewIfNeeded()
        await shot(screen, `${tag}-${name}`)
        if (width === 360 && bounds) verify(`${name} fits`, await fits(bounds))
      }
      const reportPicture = (name, anchor) =>
        picture(page, name, anchor, report.locator('.modal-content'))
      const menuPicture = async (name, options) => {
        await reportPicture(name, options)
        if (width === 360) {
          const box = await options.boundingBox()
          verify(
            `${name} is visible top to bottom`,
            box &&
              box.y >= -1 &&
              box.y + box.height <= page.viewportSize().height + 1
          )
        }
      }
      const loadList = async person => {
        await person.page.goto(projectList)
        const expected = theme === 'light' ? 'light' : 'default'
        await person.page.locator(`body[data-theme="${expected}"]`).waitFor()
        verify(`${person.name} theme`, true)
      }
      const notice = (person, name) =>
        person.page.getByRole('alert').filter({
          has: person.page.getByText(name, { exact: true }),
        })
      const menu = button(page, /^(New project|Create a new project)$/i)
        .locator('visible=true')
        .first()
      const openUpload = async () => {
        await menu.click()
        await page
          .getByRole('menuitem', {
            name: 'Import from Overleaf',
            exact: true,
          })
          .click()
        return page.getByRole('dialog', {
          name: 'Import projects from Overleaf',
        })
      }
      const selectDownload = (upload, buffer) =>
        upload.locator('input[type=file]').first().setInputFiles({
          name: 'import-share.zip',
          mimeType: 'application/zip',
          buffer,
        })

      page.on('request', watchInvites)
      page.on('response', watchUploads)
      try {
        await loadList(owner)
        const upload = await openUpload()
        await picture(
          page,
          'import-guide',
          upload,
          upload.locator('.modal-content')
        )
        await picture(page, 'select-zip', button(upload, 'Select a .zip file'))
        const contactsLoaded = page.waitForResponse(
          response => new URL(response.url()).pathname === '/user/contacts',
          { timeout: 40000 }
        )
        await selectDownload(upload, zip)
        const [, contactsResponse] = await Promise.all([
          report
            .getByText('Created 3 of 3 projects.')
            .waitFor({ timeout: 30000 }),
          contactsLoaded,
        ])
        verify(
          'contacts loaded',
          contactsResponse.ok(),
          contactsResponse.status()
        )
        const contacts = contactsResponse.ok()
          ? ((await contactsResponse.json()).contacts ?? [])
          : []
        const suggestion = contacts.find(contact =>
          known.some(
            address => address.toLowerCase() === contact.email?.toLowerCase()
          )
        )
        for (const [index, name] of names.entries()) {
          const card = report
            .getByRole('listitem')
            .filter({ has: page.getByRole('link', { name, exact: true }) })
          await card.getByText('Main file: main.tex').waitFor()
          if (index === 2) {
            await card.getByText(/^The first compile failed/).waitFor({
              timeout: 60000,
            })
            await card.getByText('Compiler: XeLaTeX').waitFor()
            await card
              .getByText(/^Fonts not found here: Missing Import Fixture Font\./)
              .waitFor()
          } else {
            await card.getByText('The first compile made a PDF.').waitFor({
              timeout: 60000,
            })
          }
        }
        await reportPicture(
          'report',
          report.getByRole('heading', { name: 'Import projects' })
        )

        for (const [index, name] of names.entries()) {
          const number = index + 1
          const path = await report
            .getByRole('link', { name, exact: true })
            .getAttribute('href')
          const before = await Promise.all(
            [second, invited].map(person => api(person, 'GET', path))
          )
          verify(
            `project ${number} is private before sending`,
            before.every(r => denied(r.status))
          )
          const role = index === 0 ? 'Editor' : 'Viewer'
          const privileges = index === 0 ? 'readAndWrite' : 'readOnly'
          const label = `Share: ${name}`
          const toggle = button(report, label)
          const form = report.getByRole('region', { name: label, exact: true })
          const email = form.getByTestId('collaborator-email-input')
          const access = form.getByRole('combobox', {
            name: 'Select access level',
          })
          const send = button(form, 'Invite')
          projects.push({
            number,
            name,
            path,
            role,
            privileges,
            form,
            email,
            send,
          })

          await toggle.click()
          if (index === 0) {
            await reportPicture('open-sharing', toggle)
            if (suggestion) {
              await email.fill(suggestion.email)
              const suggestions = form.getByRole('listbox')
              await menuPicture('address-suggestions', suggestions)
              await email.press('Escape')
              await suggestions.waitFor({ state: 'hidden' })
              verify(
                'Escape closes suggestions and keeps focus',
                await focused(email)
              )
              await reportPicture('address-escape', email)
              await email.fill('')
            }
          }
          await email.click()
          await paste(email, addresses)
          for (const address of addresses)
            await form.getByText(address, { exact: true }).waitFor()
          await reportPicture(`project-${number}-addresses`, email)
          await email.press('Tab')
          verify(
            `project ${number} Tab reaches access level`,
            await focused(access)
          )
          await access.press('Enter')
          const choice = form.getByRole('option', { name: role, exact: true })
          await menuPicture(
            `project-${number}-role-menu`,
            form.getByRole('listbox')
          )
          if (index === 0) {
            await access.press('Escape')
            await choice.waitFor({ state: 'hidden' })
            verify(
              'Escape closes the role menu and keeps focus',
              await focused(access)
            )
            await access.press('Enter')
          }
          await choice.click()
          // The field shows the new level only once the page is drawn again
          for (let i = 0; i < 50 && (await access.inputValue()) !== role; i++)
            await page.waitForTimeout(100)
          verify(
            `project ${number} shows ${role}`,
            (await access.inputValue()) === role
          )
          await access.press('Tab')
          verify(`project ${number} Tab reaches Invite`, await focused(send))
          await reportPicture(`project-${number}-ready`, access)
        }
        verify(
          'no POST to /invite before Invite',
          invites.length === 0,
          invites.length
        )

        for (const {
          number,
          path,
          privileges,
          form,
          email,
          send,
        } of projects) {
          const rows = form.getByRole('listitem')
          const result = address =>
            rows.filter({ has: page.getByText(address, { exact: true }) })
          await send.click()
          for (const address of known)
            await result(address)
              .getByText(/^Invitation (added|sent)\.$/)
              .waitFor()
          await result(missing)
            .getByText(/Recipient must already have/)
            .waitFor()
          verify(
            `project ${number} reports all three results`,
            (await rows.count()) === 3
          )
          await reportPicture(`project-${number}-results`, result(missing))
          const readable = await contrast(
            form
              .locator('label, li span')
              .or(report.getByText(/^Separate multiple email addresses/))
          )
          verify(
            `project ${number} labels and results are easy to read`,
            readable >= 4.5,
            readable.toFixed(2)
          )

          const beforeRepeat = invites.length
          await email.click()
          await paste(email, known)
          await send.click()
          for (const address of known)
            await result(address).getByText('Already invited.').waitFor()
          verify(
            `project ${number} sends nothing on the second press`,
            invites.length === beforeRepeat
          )
          await reportPicture(`project-${number}-repeat`, result(second.email))

          const pending = (await api(owner, 'GET', `${path}/invites`)).body
            ?.invites
          const saved = pending?.map(i => [i.email, i.privileges]).sort()
          verify(
            `project ${number} has two pending invites with the chosen role`,
            isDeepStrictEqual(
              saved,
              known.map(address => [address, privileges]).sort()
            )
          )
        }
        const expected = projects.flatMap(({ path, privileges }) =>
          addresses.map(address => [`${path}/invite`, address, privileges])
        )
        verify(
          'one POST per project and address with the chosen role',
          isDeepStrictEqual(invites, expected),
          invites.length
        )

        const done = button(report, 'Done')
        await done.focus()
        await page.keyboard.press('Tab')
        verify(
          'Tab wraps inside the report',
          await focused(button(report, 'Close dialog'))
        )
        await page.keyboard.press('Shift+Tab')
        verify('Shift+Tab wraps back to Done', await focused(done))
        await reportPicture('tab-wrap', done)
        await Promise.all([
          page.waitForEvent('load'),
          page.keyboard.press('Escape'),
        ])
        await report.waitFor({ state: 'hidden' })
        await picture(page, 'report-closed', menu)

        for (const person of [second, invited]) {
          await loadList(person)
          for (const { number, name } of projects) {
            const alert = notice(person, name)
            await picture(
              person.page,
              `${person.name}-project-${number}-invitation`,
              button(alert, 'Join Project'),
              alert
            )
          }
        }
        for (const { number, name, path } of projects) {
          const alert = notice(second, name)
          await button(alert, 'Join Project').click()
          const link = alert.getByRole('link', {
            name: 'Open Project',
            exact: true,
          })
          await picture(second.page, `project-${number}-joined`, link, alert)
          verify(
            `project ${number} opens from the accepted invitation`,
            (await link.getAttribute('href')) === path
          )
        }
        for (const { number, path, privileges, role } of projects) {
          const members = (await api(owner, 'GET', `${path}/members`)).body
            ?.members
          const rights = members?.map(member => [
            member.email,
            member.privileges,
          ])
          verify(
            `project ${number} grants only ${role} to the second person`,
            isDeepStrictEqual(rights, [[second.email, privileges]])
          )
          const admin = await api(second, 'GET', `${path}/invites`)
          verify(
            `project ${number} grants no sharing administration`,
            denied(admin.status),
            admin.status
          )
          await open(second.page, path.split('/').at(-1))
          const editor = second.page.locator('.cm-content').first()
          verify(
            `project ${number} has the imported source`,
            (await editor.innerText()).includes(`Imported project ${number}.`)
          )
          const canWrite = await editor.evaluate(
            content =>
              content.isContentEditable && !content.cmView.view.state.readOnly
          )
          verify(
            `project ${number} editor matches ${role}`,
            canWrite === (role === 'Editor')
          )
          await picture(second.page, `project-${number}-editor`)
        }

        if (width === 1280 && theme === 'light') {
          const { name, path } = projects[0]
          const wrappedZip = execFileSync('python3', [
            '-I',
            '-c',
            MAKE_ZIP,
            'wrapper/',
            name,
          ])
          await loadList(owner)
          await selectDownload(await openUpload(), wrappedZip)
          verify(
            'a project with the same name is checked to skip',
            await report
              .getByRole('checkbox', { name, exact: true })
              .isChecked()
          )
          verify(
            'the same-name review blocks importing when every project is skipped',
            await button(report, 'Import').isDisabled()
          )
          await button(report, 'Cancel').click()

          const renamed = await api(owner, 'POST', `${path}/rename`, {
            newProjectName: `${name} renamed`,
          })
          verify(
            'renamed the earlier import',
            renamed.status === 200,
            renamed.status
          )
          await loadList(owner)
          const repeatUpload = await openUpload()
          const storageBefore = await api(owner, 'GET', '/user/storage')
          verify('storage endpoint responds', storageBefore.status === 200)
          await selectDownload(repeatUpload, wrappedZip)
          await report.getByText('Created 0 of 1 projects.').waitFor()
          await report.getByText(/^Skipped\. Its files are the same/).waitFor()
          verify(
            'the wrapped download links to the earlier import',
            (await report
              .getByRole('link', { name, exact: true })
              .getAttribute('href')) === path
          )
          verify(
            'the skipped import cannot be shared from the report',
            (await button(report, 'Invite').count()) === 0
          )
          if (storageBefore.body?.enabled) {
            // The cached figure includes upload reservations.
            const storageAfter = (await api(owner, 'GET', '/user/storage')).body
            verify(
              'the skipped import leaves storage usage unchanged',
              Number.isFinite(storageBefore.body.usedBytes) &&
                storageAfter?.usedBytes === storageBefore.body.usedBytes
            )
          }
          await button(report, 'Done').click()
        }
      } finally {
        page.off('request', watchInvites)
        page.off('response', watchUploads)
        await Promise.all(uploads)
      }
    }

    try {
      for (const theme of ['light', 'dark']) {
        await Promise.all(
          people.map(async person => {
            await setTheme(person, theme === 'light' ? 'light-' : '')
            await person.page.emulateMedia({ colorScheme: theme })
          })
        )
        for (const width of [1280, 360]) {
          await Promise.all(
            people.map(({ page }) =>
              page.setViewportSize({ width, height: 844 })
            )
          )
          await step(page, `import-share-${width}-${theme}`, () =>
            one(width, theme)
          )
        }
      }
    } finally {
      await Promise.all(
        people.map((person, index) => setTheme(person, originalThemes[index]))
      )
    }
  }
)
