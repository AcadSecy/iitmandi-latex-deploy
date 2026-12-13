// The source editor items of the 13 December feature survey, in a running
// editor: folding .bib entries (#252), opening a \ref target labelled in
// another file (#246), citation details from \cite (#249) and the
// whole-document outline (#258). It uploads projects/source-editor, works in
// it and deletes it.
// usage: CHECK_PASSWORD=... node source-editor.mjs <base> <login> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')

const [base, login, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) })
  console.log(ok ? 'PASS' : 'FAIL', name, '|', String(detail).slice(0, 200))
}
const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1400, height: 860 },
  deviceScaleFactor: 2,
})
const page = await ctx.newPage()
const consoleErrors = []
page.on('console', m => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200))
})
page.on('pageerror', e => consoleErrors.push('pageerror: ' + String(e).slice(0, 200)))
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (error) {
    check(name, false, String(error).split('\n')[0])
    await page.screenshot({ path: `${out}/fail-${name.replace(/\W+/g, '-')}.png` }).catch(() => {})
    await page.keyboard.press('Escape').catch(() => {})
  }
}
// the editor's own document, not what is drawn on screen
const docText = () =>
  page.evaluate(() => document.querySelector('.cm-content').cmView.view.state.doc.toString())
const selectedText = () =>
  page.evaluate(() => {
    const { state } = document.querySelector('.cm-content').cmView.view
    const { from, to } = state.selection.main
    return state.sliceDoc(from, to)
  })
const setCursor = (needle, offset = 0) =>
  page.evaluate(
    ([needle, offset]) => {
      const view = document.querySelector('.cm-content').cmView.view
      const i = view.state.doc.toString().indexOf(needle)
      if (i < 0) throw new Error(`not in the document: ${needle}`)
      view.dispatch({ selection: { anchor: i + offset } })
      view.focus()
    },
    [needle, offset]
  )
const waitForDoc = async (needle, timeout = 10000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if ((await docText()).includes(needle)) return true
    await page.waitForTimeout(250)
  }
  return false
}
// command tooltips (\ref, \cite) are part of the visual editor
const setMode = async mode => {
  await page.getByText(mode, { exact: true }).first().click()
  await page.waitForTimeout(800)
}
const openFile = async name => {
  await page.getByRole('treeitem', { name, exact: true }).first().click()
}

await page.goto(base + '/login')
await page.fill('#email', login)
await page.fill('#password', process.env.CHECK_PASSWORD)
await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])

// the test project, zipped from its folder next to this script
const zip = execFileSync('python3', [
  '-I',
  '-c',
  'import io,os,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nfor r,_,fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p=os.path.join(r,f)\n    z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
  new URL('./projects/source-editor/', import.meta.url).pathname,
])
const up = await page.evaluate(async b64 => {
  const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const form = new FormData()
  form.append('name', 'source-editor.zip')
  form.append('qqfile', new Blob([bytes]), 'source-editor.zip')
  const r = await fetch('/project/new/upload', {
    method: 'POST',
    body: form,
    headers: { 'X-Csrf-Token': csrf },
  })
  return await r.json()
}, zip.toString('base64'))
const projectId = up.project_id
check('project uploaded from a ZIP', up.success, projectId)
await page.goto(`${base}/project/${projectId}`)
await page.locator('.cm-content').first().waitFor()
await page.waitForTimeout(3000)
// Code mode, so commands are shown as typed
await page.getByText('Code', { exact: true }).first().click().catch(() => {})
await waitForDoc('\\section{Introduction}')

// ---- #246: \ref to a label in another file
await step('ref in another file', async () => {
  await setMode('Visual')
  await setCursor('\\ref{fig:x}', 6)
  const button = page.getByRole('button', { name: 'Go to target' })
  await button.waitFor({ timeout: 5000 })
  await shot('1-ref-tooltip')
  await button.click()
  const opened = await waitForDoc('\\section{Results}')
  const selected = await selectedText()
  check(
    'Go to target opens chapters/two.tex with the label selected',
    opened && selected === 'fig:x',
    `opened ${opened}; selected ${JSON.stringify(selected)}`
  )
  await shot('2-ref-opened-other-file')
})

await step('ref not found', async () => {
  await openFile('main.tex')
  await waitForDoc('\\section{Introduction}')
  await setCursor('\\ref{nope}', 6)
  await page.getByRole('button', { name: 'Go to target' }).click({ timeout: 5000 })
  const message = page.getByText('Label not found in any file')
  await message.waitFor({ timeout: 10000 })
  check(
    'a label in no file says so and stays in the file',
    (await docText()).includes('\\section{Introduction}'),
    'message shown'
  )
  await shot('3-ref-not-found')
})

// ---- #249: citation details
await step('cite details', async () => {
  await setCursor('knuth1984', 3)
  const tooltip = page.locator('.ol-cm-command-tooltip')
  await tooltip.getByText('Literate Programming').waitFor({ timeout: 15000 })
  const text = await tooltip.innerText()
  check(
    'the \\cite tooltip shows title, author and year',
    text.includes('Literate Programming') && text.includes('Knuth') && text.includes('1984'),
    text.replace(/\s+/g, ' ')
  )
  await shot('4-cite-tooltip')

  await setCursor('lamport1994', 3)
  await tooltip.getByText('A Document Preparation System').waitFor({ timeout: 10000 })
  check('with two keys it shows the one under the cursor', true, 'lamport1994')

  await setCursor('knuth1984', 3)
  const open = page.getByRole('button', { name: 'Open entry in refs.bib' })
  await open.click({ timeout: 10000 })
  const opened = await waitForDoc('@book{knuth1984')
  const line = await page.evaluate(() => {
    const { state } = document.querySelector('.cm-content').cmView.view
    return state.doc.lineAt(state.selection.main.head).text
  })
  check(
    'Open entry in refs.bib opens the .bib file at the entry',
    opened && line.includes('knuth1984'),
    line
  )
})

// ---- #252: folding .bib entries
await step('bib folding', async () => {
  if (!(await docText()).includes('@book{knuth1984')) {
    await openFile('refs.bib')
    await waitForDoc('@book{knuth1984')
  }
  await page.waitForTimeout(1000)
  await setMode('Code')
  // the gutter's hidden spacer element is not a marker
  const markers = page.locator(
    '.cm-foldGutter .cm-gutterElement:not([style*="visibility: hidden"]) span'
  )
  const count = await markers.count()
  check('two fold markers for the two multi-line entries', count === 2, `markers ${count}`)
  await markers.first().click()
  await page.locator('.cm-foldPlaceholder').first().waitFor({ timeout: 5000 })
  const placeholders = await page.locator('.cm-foldPlaceholder').count()
  check('a click folds the first entry', placeholders === 1, `placeholders ${placeholders}`)
  await shot('5-bib-folded')
  await page.locator('.cm-foldPlaceholder').first().click()
})

// ---- #258: whole-document outline
await step('whole document outline', async () => {
  await openFile('main.tex')
  await waitForDoc('\\section{Introduction}')
  const outline = page.locator('.outline-container')
  let toggle = page.getByLabel('Whole document')
  if (!(await toggle.isVisible().catch(() => false))) {
    await outline.getByRole('button').first().click()
    toggle = page.getByLabel('Whole document')
  }
  await outline.getByText('Introduction').waitFor({ timeout: 10000 })
  const before = await outline.innerText()
  check(
    'the outline of main.tex alone lists only its own heading',
    before.includes('Introduction') && !before.includes('Details'),
    before.replace(/\s+/g, ' ')
  )
  await toggle.check()
  await outline.getByText('Details').waitFor({ timeout: 15000 })
  const after = await outline.innerText()
  check(
    'Whole document adds the headings of chapters/two.tex in order',
    after.indexOf('Introduction') < after.indexOf('Results') &&
      after.indexOf('Results') < after.indexOf('Details'),
    after.replace(/\s+/g, ' ')
  )
  await shot('6-whole-document-outline')
  await outline.getByText('Details').click()
  const opened = await waitForDoc('\\section{Results}')
  const cursorLine = () =>
    page.evaluate(() => {
      const { state } = document.querySelector('.cm-content').cmView.view
      return state.doc.lineAt(state.selection.main.head).text
    })
  let line = await cursorLine()
  for (let i = 0; i < 20 && !line.includes('Details'); i++) {
    await page.waitForTimeout(250)
    line = await cursorLine()
  }
  check(
    'a heading in another file opens that file at the heading',
    opened && line.includes('Details'),
    line
  )
  await toggle.uncheck()
})

check(
  'no unexpected console errors',
  consoleErrors.length === 0,
  consoleErrors.slice(0, 5).join(' | ')
)
fs.writeFileSync(
  `${out}/results.json`,
  JSON.stringify({ at: new Date().toISOString(), results, consoleErrors }, null, 2)
)
// leave nothing behind
await page.evaluate(async id => {
  const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
  await fetch(`/project/${id}`, { method: 'DELETE', headers: { 'X-Csrf-Token': csrf } })
}, projectId)
await browser.close()
console.log(results.filter(r => r.ok).length + ' of ' + results.length + ' passed')
process.exitCode = results.every(r => r.ok) ? 0 : 1
