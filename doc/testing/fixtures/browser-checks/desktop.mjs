// What one person does on a desktop browser in ten minutes: sign in, make a
// project from a template, type, compile, open the PDF, jump from the PDF to
// the source and back, switch to Visual and back, search and replace, upload a
// picture, add a comment, download the PDF and the source, rename, copy and
// delete the project. Runs in Chromium, Firefox and WebKit. Takes about a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... [CHECK_BROWSER=chromium|firefox|webkit] node desktop.mjs <base> <outdir>
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import {
  api,
  base,
  check,
  forgetProject,
  output,
  removeLater,
  run,
  shot,
  step,
  text,
} from './lib.mjs'

const TITLE = 'Browser check: desktop'
const RENAMED = 'Browser check: desktop renamed'
const COPIED = 'Browser check: desktop copy'
const MARKER = 'desktopcheckone'
const REPLACED = 'desktopchecktwo'
const PICTURE = 'desktop-check.png'
const COMMENT = 'Desktop check comment'
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)
const ZIP_CHECK = `
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
names = sorted(z.namelist())
main = z.read('main.tex').decode('utf-8', 'replace') if 'main.tex' in names else ''
print(json.dumps({'hasPicture': sys.argv[2] in names, 'replaced': main.count(sys.argv[3]), 'old': main.count(sys.argv[4])}))
`
const count = (all, word) => all.split(word).length - 1
const projectIdFromUrl = url => url.match(/\/project\/([0-9a-f]{24})/)?.[1]

await run({ accounts: ['owner'] }, async ({ owner }) => {
  const { page } = owner
  let id
  let copyId
  let mainId
  let currentName = TITLE

  const cursorLine = () =>
    page.evaluate(() => {
      const { view } = document.querySelector('.cm-content').cmView
      return view.state.doc.lineAt(view.state.selection.main.head).number
    })
  const lineOf = word =>
    page.evaluate(word => {
      const { doc } = document.querySelector('.cm-content').cmView.view.state
      const at = doc.toString().indexOf(word)
      return at < 0 ? -1 : doc.lineAt(at).number
    }, word)
  const selectWord = word =>
    page.evaluate(word => {
      const { view } = document.querySelector('.cm-content').cmView
      const at = view.state.doc.toString().indexOf(word)
      if (at < 0) throw new Error(`text not found in editor: ${word}`)
      view.focus()
      view.dispatch({ selection: { anchor: at, head: at + word.length } })
    }, word)
  const waitSaved = async (word, expected) => {
    for (let i = 0; i < 40; i++) {
      const saved = await owner.context.request.get(
        `${base}/Project/${id}/doc/${mainId}/download`
      )
      if (saved.ok() && count(await saved.text(), word) === expected)
        return true
      await page.waitForTimeout(500)
    }
    return false
  }
  const openMenu = async label => {
    await page
      .locator('.menu-bar-toggle', { hasText: new RegExp(`^${label}$`) })
      .locator('visible=true')
      .first()
      .click()
  }
  const openTitleMenu = async item => {
    // Away from Recompile first: its tooltip covers the title
    await page.mouse.move(0, 0)
    await page.locator('#project-title-options').click()
    await page.getByRole('menuitem', { name: item, exact: true }).click()
  }
  // Handles downloads that open either on the current page or via a target="_blank" popup
  const downloadAndSave = async (file, trigger) => {
    const context = page.context()
    const popups = []
    let onPage
    let onDownload
    let timer
    try {
      const download = await new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`timed out waiting for download: ${file}`)),
          30000
        )
        onDownload = d => {
          clearTimeout(timer)
          resolve(d)
        }
        onPage = p => {
          popups.push(p)
          p.once('download', onDownload)
        }
        page.once('download', onDownload)
        context.on('page', onPage)
        trigger().catch(error => {
          clearTimeout(timer)
          reject(error)
        })
      })
      const saved = output(file)
      await download.saveAs(saved)
      return {
        name: download.suggestedFilename(),
        bytes: fs.readFileSync(saved),
      }
    } finally {
      clearTimeout(timer)
      if (onDownload) {
        page.off('download', onDownload)
        for (const popup of popups) popup.off('download', onDownload)
      }
      if (onPage) context.off('page', onPage)
      await Promise.all(popups.map(popup => popup.close().catch(() => {})))
    }
  }
  const recompileButton = page.getByRole('button', {
    name: 'Recompile',
    exact: true,
  })
  const waitEnabled = async (locator, timeout) => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (
        (await locator.isVisible().catch(() => false)) &&
        (await locator.isEnabled().catch(() => false))
      )
        return
      await page.waitForTimeout(250)
    }
    throw new Error(`button did not become enabled within ${timeout} ms`)
  }
  const waitText = async (predicate, timeout = 5000) => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (predicate(await text(page))) return true
      await page.waitForTimeout(150)
    }
    return predicate(await text(page))
  }
  const listProjects = async () =>
    (await api(owner, 'GET', '/user/projects')).body?.projects ?? []

  await step(page, 'create from template', async () => {
    await page
      .getByRole('button', { name: /new project/i })
      .locator('visible=true')
      .first()
      .click()
    await page
      .getByRole('menuitem', { name: 'Example project', exact: true })
      .click()
    await page.locator('#example-project-modal #project-name').fill(TITLE)
    await page
      .locator('#example-project-modal')
      .getByRole('button', { name: 'Create', exact: true })
      .click()
    await page.waitForURL(/\/project\/[0-9a-f]{24}/, { timeout: 20000 })
    id = projectIdFromUrl(page.url())
    if (!id) throw new Error(`no project id in URL: ${page.url()}`)
    removeLater(owner, id)
    await page.locator('.cm-content').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    mainId = await page
      .locator('[data-file-id]', { hasText: 'main.tex' })
      .first()
      .getAttribute('data-file-id')
    check(
      'project made from Example project template',
      Boolean(mainId) && (await text(page)).includes('Your abstract.'),
      id
    )
    await shot(page, 'desktop 1 created')
  })

  if (!id || !mainId) return

  await step(page, 'type', async () => {
    await page.evaluate(() => {
      const { view } = document.querySelector('.cm-content').cmView
      const phrase = 'Your abstract.'
      const at = view.state.doc.toString().indexOf(phrase)
      if (at < 0) throw new Error('abstract text not found')
      view.focus()
      view.dispatch({ selection: { anchor: at + phrase.length } })
    })
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type(`Here is ${MARKER} and ${MARKER}.`, { delay: 10 })
    const saved = await waitSaved(MARKER, 2)
    check(
      'typed text appears twice and is saved',
      count(await text(page), MARKER) === 2 && saved,
      `saved: ${saved}`
    )
  })

  let pdfReady = false
  await step(page, 'a command typed quickly', async () => {
    const command = '\\cite{greenwade93}'
    await page.keyboard.press('Enter')
    await page.keyboard.type(command)
    // Long enough for a list of suggestions to open, if there is one
    await page.waitForTimeout(600)
    await page.keyboard.press('Enter')
    await page.keyboard.type('Next line.')
    const typed = `\n${command}\nNext line.`
    const now = await text(page)
    check(
      'Enter after a whole command starts a new line',
      now.includes(typed),
      now.slice(now.indexOf(command), now.indexOf(command) + 60)
    )
    await page.evaluate(typed => {
      const { view } = document.querySelector('.cm-content').cmView
      const from = view.state.doc.toString().indexOf(typed)
      if (from >= 0)
        view.dispatch({ changes: { from, to: from + typed.length } })
    }, typed)
  })

  await step(page, 'words in the panels', async () => {
    // As on a laptop, where the panel beside the editor is narrow
    const size = page.viewportSize()
    await page.setViewportSize({ width: 1366, height: 768 })
    try {
      const heading = page.locator('.file-tree-toolbar h4')
      await heading.waitFor()
      const [needs, has] = await heading.evaluate(h => [
        h.scrollWidth,
        h.clientWidth,
      ])
      check('the heading "File tree" is not cut', needs <= has, [needs, has])
      await page.getByRole('tab', { name: 'Project search' }).click()
      const boxes = page.locator('.full-project-search-form input[placeholder]')
      await boxes.first().waitFor()
      const cut = await boxes.evaluateAll(inputs =>
        inputs
          .filter(input => {
            const style = getComputedStyle(input)
            const pen = document.createElement('canvas').getContext('2d')
            pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
            const room =
              input.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight)
            return pen.measureText(input.placeholder).width > room
          })
          .map(input => input.placeholder)
      )
      check(
        'the hints in the search panel are not cut',
        (await boxes.count()) > 1 && !cut.length,
        cut.join(' | ')
      )
      await shot(page, 'desktop 2 search panel')
      await page.getByRole('tab', { name: 'File tree' }).click()
      await heading.waitFor()
      await shot(page, 'desktop 2 file tree')
    } finally {
      await page.setViewportSize(size)
    }
  })

  await step(page, 'compile and open PDF', async () => {
    await waitEnabled(recompileButton, 45000)
    const [compileRes] = await Promise.all([
      page.waitForResponse(
        r =>
          r.url().includes(`/project/${id}/compile`) &&
          r.request().method() === 'POST',
        { timeout: 45000 }
      ),
      recompileButton.click(),
    ])
    await page
      .locator('.pdfjs-viewer canvas')
      .first()
      .waitFor({ timeout: 45000 })
    await waitEnabled(recompileButton, 45000)
    let hasMarker = false
    for (let i = 0; i < 120; i++) {
      const layerText = await page
        .locator('.pdfjs-viewer .textLayer')
        .first()
        .innerText()
        .catch(() => '')
      if (layerText.includes(MARKER)) {
        hasMarker = true
        break
      }
      await page.waitForTimeout(300)
    }
    const canvasOk = await page.evaluate(() => {
      const c = document.querySelector('.pdfjs-viewer canvas')
      return Boolean(c && c.width > 0 && c.height > 0)
    })
    pdfReady = compileRes.ok() && canvasOk && hasMarker
    check(
      'compile finishes and opens the PDF with the typed text',
      pdfReady,
      `compile ${compileRes.status()}, canvas: ${canvasOk}, marker in PDF text layer: ${hasMarker}`
    )
    await shot(page, 'desktop 2 pdf')
  })

  await step(page, 'PDF to source and back', async () => {
    if (!pdfReady) {
      check('jump from PDF to source', false, 'PDF is not ready')
      check('jump from source to PDF', false, 'PDF is not ready')
      return
    }
    const targetLine = await lineOf(MARKER)
    await page.evaluate(() => {
      const { view } = document.querySelector('.cm-content').cmView
      view.focus()
      view.dispatch({ selection: { anchor: 0 } })
    })
    await page.waitForTimeout(200)
    const span = page
      .locator('.pdfjs-viewer .textLayer span', { hasText: MARKER })
      .first()
    const [syncPdfRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes(`/project/${id}/sync/pdf`), {
        timeout: 15000,
      }),
      span.dblclick(),
    ])
    const syncPdf = await syncPdfRes.json().catch(() => null)
    const pdfLine = syncPdf?.code?.[0]?.line
    let landed = await cursorLine()
    for (let i = 0; i < 20 && landed === 1; i++) {
      await page.waitForTimeout(150)
      landed = await cursorLine()
    }
    check(
      'jump from PDF to source',
      syncPdfRes.status() === 200 &&
        typeof pdfLine === 'number' &&
        landed === pdfLine &&
        Math.abs(landed - targetLine) <= 3,
      `status ${syncPdfRes.status()}, synctex line ${pdfLine}, cursor ${landed}, marker line ${targetLine}`
    )

    await selectWord(MARKER)
    await page.waitForTimeout(250)
    const goToPdf = page.getByRole('button', {
      name: 'Go to code location in PDF',
      exact: true,
    })
    await waitEnabled(goToPdf, 5000)
    const [syncCodeRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes(`/project/${id}/sync/code`), {
        timeout: 15000,
      }),
      goToPdf.click(),
    ])
    const syncCode = await syncCodeRes.json().catch(() => null)
    let highlighted = false
    for (let i = 0; i < 20 && !highlighted; i++) {
      highlighted = await page.evaluate(() =>
        [...document.querySelectorAll('.pdfjs-viewer div')].some(
          el => el.style.backgroundColor === 'rgb(255, 255, 0)'
        )
      )
      if (!highlighted) await page.waitForTimeout(150)
    }
    await shot(page, 'desktop 3 synctex')
    check(
      'jump from source to PDF',
      syncCodeRes.status() === 200 &&
        Array.isArray(syncCode?.pdf) &&
        syncCode.pdf.length > 0 &&
        highlighted,
      `status ${syncCodeRes.status()}, highlights ${syncCode?.pdf?.length ?? 0}, drawn ${highlighted}`
    )
  })

  await step(page, 'Visual and back', async () => {
    await page
      .locator('.toggle-switch-label:visible', { hasText: 'Visual' })
      .click()
    await page
      .locator('.cm-content[aria-label="Visual Editor editing"]')
      .waitFor({ timeout: 10000 })
    await page.locator('.cm-editor.ol-cm-parsed').waitFor({ timeout: 10000 })
    await shot(page, 'desktop 4 visual')
    const inVisual = (await text(page)).includes(MARKER)
    await page
      .locator('.toggle-switch-label:visible', { hasText: 'Code' })
      .click()
    await page
      .locator('.cm-content[aria-label="Source Editor editing"]')
      .waitFor({ timeout: 10000 })
    const inCode = (await text(page)).includes(MARKER)
    check(
      'switch to Visual and back to Code',
      inVisual && inCode,
      `visual ${inVisual}, code ${inCode}`
    )
  })

  await step(page, 'search and replace', async () => {
    await openMenu('Edit')
    await page.getByRole('menuitem', { name: 'Find', exact: true }).click()
    const form = page.locator('.ol-cm-search-form')
    await form.waitFor({ timeout: 5000 })
    await form.locator('input[name="search"]').fill(MARKER)
    await form.locator('input[name="replace"]').fill(REPLACED)
    await form
      .locator('.ol-cm-search-form-position', { hasText: 'of 2' })
      .waitFor({ timeout: 5000 })
    await form.getByRole('button', { name: 'Replace All', exact: true }).click()
    const replacedInEditor = await waitText(
      doc => count(doc, MARKER) === 0 && count(doc, REPLACED) === 2
    )
    await page.keyboard.press('Escape')
    await form.waitFor({ state: 'detached', timeout: 5000 })
    const saved = await waitSaved(REPLACED, 2)
    check(
      'search and replace updates both occurrences and saves',
      replacedInEditor && saved,
      `editor ${replacedInEditor}, saved ${saved}`
    )
  })

  await step(page, 'upload picture', async () => {
    await page
      .locator('.file-tree-toolbar-action-buttons')
      .getByRole('button', { name: 'Upload', exact: true })
      .click()
    const input = page
      .locator('.modal input.uppy-Dashboard-input:not([webkitdirectory])')
      .first()
    await input.waitFor({ state: 'attached', timeout: 10000 })
    await input.setInputFiles({
      name: PICTURE,
      mimeType: 'image/png',
      buffer: PNG,
    })
    await page.locator('.modal').waitFor({ state: 'detached', timeout: 20000 })
    await page
      .locator('[data-file-id]', { hasText: PICTURE })
      .first()
      .waitFor({ timeout: 10000 })
    const entities =
      (await api(owner, 'GET', `/project/${id}/entities`)).body?.entities ?? []
    const stored = entities.some(e => e.path === `/${PICTURE}`)
    check('uploaded picture appears in the project', stored, PICTURE)
  })

  await step(page, 'add comment', async () => {
    if (!(await page.locator('.cm-content').first().isVisible())) {
      await page
        .locator('[data-file-id]', { hasText: 'main.tex' })
        .first()
        .click()
      await page.locator('.cm-content').first().waitFor({ timeout: 10000 })
    }
    await selectWord(REPLACED)
    await openMenu('Insert')
    await page.getByRole('menuitem', { name: 'Comment', exact: true }).click()
    const box = page.locator('.review-panel-add-comment-editor .cm-content')
    await box.waitFor({ timeout: 10000 })
    check(
      'the first comment does not lie over "No comments or suggestions"',
      (await page.locator('.review-panel-empty-state').count()) === 0
    )
    await box.click()
    await page.keyboard.type(COMMENT, { delay: 10 })
    const submit = page.locator(
      '.review-panel-add-comment-buttons button[type="submit"]'
    )
    await waitEnabled(submit, 5000)
    await submit.click()
    await page
      .locator('.review-panel-entry-comment', { hasText: COMMENT })
      .first()
      .waitFor({ timeout: 10000 })
    await shot(page, 'desktop 5 comment')
    const threads = (await api(owner, 'GET', `/project/${id}/threads`)).body
    const saved = Object.values(threads ?? {}).some(thread =>
      thread.messages?.some(message => message.content === COMMENT)
    )
    check('comment is visible and saved', saved, COMMENT)
  })

  await step(page, 'pages of the template gallery', async () => {
    const gallery = await page.context().newPage()
    try {
      const templates = Array.from({ length: 8 }, (_, i) => ({
        id: String(i).padStart(24, '0'),
        version: '1',
        name: `Gallery ${i + 1}`,
        author: '',
        description: '',
        lastUpdated: '2026-01-01T00:00:00.000Z',
      }))
      await gallery.route(/\/api\/templates\?/, route =>
        route.fulfill({ json: { totalSize: templates.length, templates } })
      )
      await gallery.setViewportSize({ width: 1000, height: 500 })
      await gallery.goto(`${base}/templates/all`)
      await gallery.getByRole('button', { name: 'Go to next page' }).click()
      const first = gallery.getByText('Gallery 7', { exact: true })
      await first.waitFor()
      await gallery.waitForTimeout(800)
      const top = await gallery
        .locator('.gallery-container')
        .evaluate(list => list.getBoundingClientRect().top)
      check(
        'the next page of the gallery opens at its top',
        top >= 0 && top < 500,
        top
      )
    } finally {
      await gallery.close()
    }
  })

  await step(page, 'download PDF and source', async () => {
    const pdf = await downloadAndSave('desktop.pdf', () =>
      openTitleMenu('Download as PDF')
    )
    check(
      'download PDF returns a PDF file',
      pdf.name.toLowerCase().endsWith('.pdf') &&
        pdf.bytes.length > 1000 &&
        pdf.bytes.subarray(0, 5).toString('latin1') === '%PDF-',
      `${pdf.name}, ${pdf.bytes.length} bytes`
    )
    const zip = await downloadAndSave('desktop.zip', () =>
      openTitleMenu('Download as source (.zip)')
    )
    const headerOk =
      zip.name.toLowerCase().endsWith('.zip') &&
      zip.bytes.length > 500 &&
      zip.bytes.subarray(0, 2).toString('latin1') === 'PK'
    const contents = headerOk
      ? JSON.parse(
          execFileSync('python3', [
            '-I',
            '-c',
            ZIP_CHECK,
            output('desktop.zip'),
            PICTURE,
            REPLACED,
            MARKER,
          ]).toString()
        )
      : null
    check(
      'download source ZIP contains the edited text and picture',
      Boolean(
        headerOk &&
        contents.hasPicture &&
        contents.replaced === 2 &&
        contents.old === 0
      ),
      `${zip.name}, ${zip.bytes.length} bytes, ${JSON.stringify(contents)}`
    )
  })

  await step(page, 'rename project', async () => {
    await openTitleMenu('Rename')
    const input = page.locator(
      'input.ide-redesign-toolbar-editable-project-name'
    )
    await input.waitFor({ timeout: 5000 })
    await input.fill(RENAMED)
    await input.press('Enter')
    await page
      .locator('#project-title-options', { hasText: RENAMED })
      .waitFor({ timeout: 10000 })
    let found = false
    for (let i = 0; i < 20 && !found; i++) {
      found = (await listProjects()).some(
        project => project._id === id && project.name === RENAMED
      )
      if (!found) await page.waitForTimeout(250)
    }
    if (found) currentName = RENAMED
    check('project is renamed', found, RENAMED)
  })

  await step(page, 'copy project', async () => {
    await openTitleMenu('Make a copy')
    const input = page.locator('#clone-project-form-name')
    await input.waitFor({ timeout: 5000 })
    await input.fill(COPIED)
    await page.locator('.modal button[type="submit"]').click()
    await page.waitForURL(
      url => {
        const next = projectIdFromUrl(url.href)
        return Boolean(next && next !== id)
      },
      { timeout: 20000 }
    )
    copyId = projectIdFromUrl(page.url())
    removeLater(owner, copyId)
    await page.locator('.cm-content').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const titleOk = await page
      .locator('#project-title-options', { hasText: COPIED })
      .isVisible()
    const hasText = count(await text(page), REPLACED) === 2
    const hasPicture = await page
      .locator('[data-file-id]', { hasText: PICTURE })
      .first()
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false)
    await shot(page, 'desktop 6 copy')
    check(
      'project copy has the new name, text and picture',
      titleOk && hasText && hasPicture,
      `${copyId}, title ${titleOk}, text ${hasText}, picture ${hasPicture}`
    )
  })

  await step(page, 'delete project', async () => {
    currentName =
      (await listProjects()).find(project => project._id === id)?.name ??
      currentName
    await page.goto(`${base}/project`)
    const row = page.locator(`tr.project-list-row[data-project-id="${id}"]`)
    await row.waitFor({ timeout: 15000 })
    await row
      .getByRole('button', { name: `Trash: ${currentName}`, exact: true })
      .click()
    const modal = page.locator('#action-project-modal')
    await modal.waitFor({ timeout: 5000 })
    await modal.getByRole('button', { name: 'Confirm', exact: true }).click()
    await row.waitFor({ state: 'detached', timeout: 15000 })
    await modal.waitFor({ state: 'detached', timeout: 5000 })

    await page
      .getByRole('button', { name: 'Trash', exact: true })
      .locator('visible=true')
      .first()
      .click()
    await row.waitFor({ timeout: 15000 })
    await row
      .getByRole('button', { name: `Delete: ${currentName}`, exact: true })
      .click()
    await modal.waitFor({ timeout: 5000 })
    await modal.getByRole('button', { name: 'Confirm', exact: true }).click()
    await row.waitFor({ state: 'detached', timeout: 15000 })
    await shot(page, 'desktop 7 deleted')

    const remaining = await listProjects()
    const status = (await api(owner, 'GET', `/project/${id}`)).status
    const gone =
      !remaining.some(project => project._id === id) && status !== 200
    if (gone) forgetProject(id)
    check(
      'project is trashed and deleted permanently',
      gone,
      `GET /project/${id}: ${status}`
    )
  })
})
