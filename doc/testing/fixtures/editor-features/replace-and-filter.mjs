// Replace all in project search, and the file tree filter, in the running
// editor. usage: CHECK_PASSWORD=... node scenario.mjs <base> <login> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')
const [base, login, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const log = (...a) => console.log(...a)
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  log(ok ? 'PASS' : 'FAIL', name, detail)
}

const browser = await chromium.launch()
const newPage = async () => {
  const ctx = await browser.newContext({
    viewport: { width: 1400, height: 860 },
    deviceScaleFactor: 2,
  })
  return ctx.newPage()
}
const page = await newPage()
const shot = async (p, name) => {
  await p.screenshot({ path: `${out}/${name}.png` })
  log('screenshot', name)
}

const signIn = async p => {
  await p.goto(base + '/login')
  await p.fill('#email', login)
  await p.fill('#password', process.env.CHECK_PASSWORD)
  await Promise.all([
    p.waitForURL(/\/project/),
    p.click('button[type=submit]'),
  ])
}
await signIn(page)

const csrf = p => p.$eval('meta[name="ol-csrfToken"]', m => m.content)

// a project with "colour" in four files: 3 + 2 + 1 + 1 matches
// the test project, zipped from its folder next to this script
const zipProject = name =>
  execFileSync('python3', [
    '-I',
    '-c',
    'import io,os,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nfor r,_,fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p=os.path.join(r,f)\n    z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
    new URL(`./projects/${name}/`, import.meta.url).pathname,
  ])
const zip = zipProject('colour-project')
const projectId = await page.evaluate(
  async ([b64, token]) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const form = new FormData()
    form.append('name', 'colour-project.zip')
    form.append('qqfile', new Blob([bytes]), 'colour-project.zip')
    const r = await fetch('/project/new/upload', {
      method: 'POST',
      headers: { 'X-Csrf-Token': token },
      body: form,
    })
    return (await r.json()).project_id
  },
  [zip.toString('base64'), await csrf(page)]
)
log('project', projectId)
fs.writeFileSync(`${out}/project-id`, projectId)

const zipText = async p => {
  // read the project as stored on the server, through the ZIP download
  const b64 = await p.evaluate(async id => {
    const r = await fetch(`/project/${id}/download/zip`)
    const buf = new Uint8Array(await r.arrayBuffer())
    let s = ''
    for (const c of buf) s += String.fromCharCode(c)
    return btoa(s)
  }, projectId)
  const zipPath = `${out}/download-${Date.now()}.zip`
  fs.writeFileSync(zipPath, Buffer.from(b64, 'base64'))
  return JSON.parse(
    execFileSync('python3', [
      '-I',
      '-c',
      'import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: z.read(n).decode() for n in z.namelist()}))',
      zipPath,
    ]).toString()
  )
}

const openEditor = async p => {
  await p.goto(base + '/project/' + projectId)
  await p.locator('.cm-content').first().waitFor()
  await p.waitForTimeout(2500)
}
const editorText = p =>
  p.$eval('.cm-content', el =>
    [...el.querySelectorAll('.cm-line')].map(l => l.textContent).join('\n')
  )
const closeSearch = async p => {
  // in this layout search is a tab of the side rail: go back to the file tree
  const input = p.locator('#full-project-search input[name=search]')
  if (await input.isVisible()) {
    const labels = await p.$$eval('.ide-rail [aria-label], .ide-rail button', els =>
      els.map(e => e.getAttribute('aria-label') || e.textContent)
    )
    const tab = p
      .locator('.ide-rail')
      .getByRole('tab', { name: /file tree/i })
      .first()
    if (await tab.count()) {
      await tab.click()
    } else {
      console.log('rail labels', JSON.stringify(labels))
      await p.locator('.ide-rail button, .ide-rail [role=tab]').first().click()
    }
    await p.waitForTimeout(800)
  }
}
const openFile = async (p, name) => {
  await closeSearch(p)
  try {
    await p
      .locator(`[role=treeitem][aria-label="${name}"]`)
      .first()
      .click({ timeout: 8000 })
  } catch (error) {
    await p.screenshot({ path: `${out}/fail-open-${name}.png` })
    const info = await p.evaluate(() => ({
      search: !!document.querySelector('.full-project-search'),
      panels: [...document.querySelectorAll('[data-panel-id]')].map(
        e => `${e.getAttribute('data-panel-id')}:${e.getAttribute('data-panel-size')}`
      ),
    }))
    console.log('openFile failed', name, JSON.stringify(info))
    throw error
  }
  await p.waitForTimeout(1500)
}
const expandFolder = async (p, name) => {
  const item = p.locator(`[role=treeitem][aria-label="${name}"]`).first()
  if ((await item.getAttribute('aria-expanded')) !== 'true') {
    await item.click()
  }
}

await openEditor(page)
await expandFolder(page, 'chapters')

// a second browser with chapters/intro.tex open while the replace runs
const watcher = await newPage()
await signIn(watcher)
await openEditor(watcher)
await expandFolder(watcher, 'chapters')
await openFile(watcher, 'intro.tex')
check(
  'second browser shows intro.tex before',
  (await editorText(watcher)).includes('colour one, colour two')
)

// ---- file tree filter
const filter = page.getByTestId('file-tree-filter')
await filter.fill('tex')
await page.waitForTimeout(500)
const visible = async () =>
  page.$$eval('[data-testid=file-tree-list-root] [role=treeitem]', els =>
    els.map(e => e.getAttribute('aria-label'))
  )
const texNames = await visible()
await shot(page, '1-filter-tex')
check(
  'filter "tex" shows the .tex files and their folder only',
  JSON.stringify(texNames) ===
    JSON.stringify(['chapters', 'intro.tex', 'results.tex', 'main.tex']),
  JSON.stringify(texNames)
)
await filter.fill('RESULT')
await page.waitForTimeout(300)
check(
  'filter ignores case',
  JSON.stringify(await visible()) ===
    JSON.stringify(['chapters', 'results.tex']),
  JSON.stringify(await visible())
)
await filter.fill('nothing-like-this')
await page.waitForTimeout(300)
const emptyMsg = await page.locator('.file-tree-filter-empty').textContent()
await shot(page, '2-filter-no-match')
check('no match message', /No file names match/.test(emptyMsg ?? ''), emptyMsg)
await filter.press('Escape')
await page.waitForTimeout(300)
check(
  'Escape clears the filter',
  (await filter.inputValue()) === '' && (await visible()).length === 5,
  JSON.stringify(await visible())
)

// ---- Replace all
await openFile(page, 'main.tex')
await page.locator('.cm-content').first().click()
await page.keyboard.press('Control+Shift+F')
const form = page.locator('#full-project-search')
await form.locator('input[name=search]').waitFor()
await form.locator('input[name=search]').fill('colour')
await form.locator('input[name=replace]').fill('color')
await page.getByRole('button', { name: 'Replace All' }).first().click()
const confirm = page.locator('.full-project-replace-confirm')
await confirm.waitFor()
const confirmText = (await confirm.textContent()) ?? ''
await shot(page, '3-replace-confirm')
check(
  'confirmation counts the matches before anything changes',
  /Replace 7 results in 4 files\?/.test(confirmText),
  confirmText
)
const before = await zipText(page)
check(
  'nothing changed before confirming',
  before['main.tex'].includes('The colour of the sky')
)

await page.evaluate(() => {
  window.__sawProgressModal = false
  new MutationObserver(() => {
    if (document.querySelector('.full-project-replace-modal')) {
      window.__sawProgressModal = true
    }
  }).observe(document.body, { childList: true, subtree: true })
})
await confirm.getByRole('button', { name: 'Replace All' }).click()
const done = page.locator('.notification', { hasText: 'Replaced' })
await done.waitFor({ timeout: 60000 })
await page.waitForTimeout(1500)
const doneText = (await done.textContent()) ?? ''
await shot(page, '4-replace-done')
check(
  'a progress dialog blocks the editor while files are changed',
  await page.evaluate(() => window.__sawProgressModal),
  ''
)
check(
  'the progress dialog closes when done',
  (await page.locator('.full-project-replace-modal').count()) === 0,
  ''
)
check(
  'result says 7 results in 4 files',
  /Replaced 7 results in 4 files/.test(doneText),
  doneText
)
const countsAfter = await page.locator('.match-counts').textContent()
check(
  'searching again finds no matches',
  /0 results/.test(countsAfter ?? ''),
  countsAfter
)

const mainAfter = await editorText(page)
check(
  'open file changed in the editor',
  mainAfter.includes('The color of the sky. color matters.') &&
    mainAfter.includes('colors is a different word.'),
  JSON.stringify(mainAfter.split('\n').slice(4, 6))
)

await watcher.waitForTimeout(1500)
const watcherText = await editorText(watcher)
check(
  'second browser received the change to intro.tex live',
  watcherText.includes('color one, color two'),
  JSON.stringify(watcherText)
)
await shot(watcher, '5-second-browser-live')

const after = await zipText(page)
check(
  'server copy of every file changed',
  after['main.tex'].includes('The color of the sky. color matters.') &&
    after['chapters/intro.tex'] === 'Intro: color one, color two.\n' &&
    after['chapters/results.tex'] === 'Results: the color.\n' &&
    after['refs.bib'].includes('title={On color}'),
  JSON.stringify(after)
)

// one undo in the editor restores the open file's replacements
await page.locator('.cm-content').first().click()
await page.keyboard.press('Control+z')
await page.waitForTimeout(2000)
const undone = await editorText(page)
check(
  'one undo restores the open file',
  undone.includes('The colour of the sky. Colour matters.') &&
    undone.includes('Colours is a different word.'),
  JSON.stringify(undone.split('\n').slice(4, 6))
)
await shot(page, '6-after-undo')

// ---- in Reviewing mode, the replacements are tracked
await closeSearch(page)
await openEditor(page)
await expandFolder(page, 'chapters')
// The same request the Reviewing item of the mode switcher sends.
const reviewStatus = await page.evaluate(
  async ([id, token]) => {
    const userId = document.querySelector('meta[name="ol-user_id"]')?.content
    const res = await fetch(`/project/${id}/track_changes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      body: JSON.stringify({ on_for: { [userId]: true } }),
    })
    return res.status
  },
  [projectId, await csrf(page)]
)
log('track changes for me', reviewStatus)
await page.waitForTimeout(1500)
await shot(page, '6b-reviewing-mode')
await openFile(page, 'main.tex')
await page.locator('.cm-content').first().click()
await page.keyboard.press('Control+Shift+F')
await form.locator('input[name=search]').fill('color')
await form.locator('input[name=replace]').fill('hue')
await page.getByRole('button', { name: 'Replace All' }).first().click()
await confirm.waitFor()
const trackedNote = (await confirm.textContent()) ?? ''
check(
  'confirmation says the replacements are tracked',
  /tracked changes/.test(trackedNote),
  trackedNote
)
await confirm.getByRole('button', { name: 'Replace All' }).click()
await page.locator('.notification', { hasText: 'Replaced' }).waitFor({
  timeout: 60000,
})
await page.waitForTimeout(1500)
await openFile(page, 'intro.tex')
await page.waitForTimeout(2000)
const inserted = await page.$$eval('.ol-cm-change-i', els =>
  els.map(e => e.textContent)
)
const deleted = await page.$$eval('.ol-cm-change-d, .ol-cm-change-focus', els =>
  els.length
)
await shot(page, '7-tracked-in-closed-file')
check(
  'a file that was not open shows the replacements as tracked changes',
  inserted.filter(t => t === 'hue').length === 2 && deleted >= 2,
  JSON.stringify({ inserted, deleted })
)

fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2))
const failed = results.filter(r => !r.ok).length
log(`${results.length - failed}/${results.length} checks passed`)
await browser.close()
process.exit(failed ? 1 : 0)
