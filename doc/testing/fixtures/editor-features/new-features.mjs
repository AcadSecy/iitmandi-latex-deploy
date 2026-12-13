// The editor features of the next pull request, in a running editor: paste
// cells from a spreadsheet as a table, paste an image as a figure, the
// equation editor, figure alt text, Accessible PDF, Tidy .bib file and the
// /ref filter. It uploads projects/new-features-project, works in it, compiles
// it and deletes it.
// usage: CHECK_PASSWORD=... node new-features.mjs <base> <login> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import zlib from 'node:zlib'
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
const menu = async (top, item) => {
  await page.locator('.menu-bar-toggle', { hasText: new RegExp(`^${top}$`) }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).first().click()
}
// the editor's own document, not what is drawn on screen
const docText = () =>
  page.evaluate(() => document.querySelector('.cm-content').cmView.view.state.doc.toString())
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

await page.goto(base + '/login')
await page.fill('#email', login)
await page.fill('#password', process.env.CHECK_PASSWORD)
await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])

// the test project, zipped from its folder next to this script
const zip = execFileSync('python3', [
  '-I',
  '-c',
  'import io,os,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nfor r,_,fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p=os.path.join(r,f)\n    z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
  new URL('./projects/new-features-project/', import.meta.url).pathname,
])
const up = await page.evaluate(async b64 => {
  const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const form = new FormData()
  form.append('name', 'new-features-project.zip')
  form.append('qqfile', new Blob([bytes]), 'new-features-project.zip')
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

// ---- paste cells from a spreadsheet
await step('paste table', async () => {
  await setCursor('\\cite{', 0)
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', 'Name\tMarks\nAsha\t91\nRavi\t87\n')
    document
      .querySelector('.cm-content')
      .dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
      )
  })
  const offer = page.getByRole('button', { name: 'Convert to table' })
  await offer.waitFor({ timeout: 5000 })
  const pasted = await docText()
  check(
    'pasted cells stay as text and a Convert to table offer appears',
    pasted.includes('Asha\t91'),
    'offer shown'
  )
  await shot('1-paste-table-offer')
  await offer.click()
  await page.waitForTimeout(500)
  const text = await docText()
  check(
    'Convert to table makes a tabular',
    /\\begin\{table\}[\s\S]*\\begin\{tabular\}[\s\S]*Asha & 91[\s\S]*\\end\{table\}/.test(text) &&
      !text.includes('Asha\t91'),
    text
      .slice(text.indexOf('\\begin{table}'), text.indexOf('\\end{table}') + 11)
      .replace(/\n/g, ' ⏎ ')
      .slice(0, 300)
  )
  await shot('2-paste-table-converted')
})

// ---- paste an image
await step('paste image', async () => {
  await setCursor('\\bibliographystyle', 0)
  const upload = page.waitForResponse(
    r => /\/project\/[0-9a-f]+\/upload/.test(r.url()) && r.request().method() === 'POST',
    { timeout: 20000 }
  )
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 48
    const g = canvas.getContext('2d')
    g.fillStyle = '#2a7'
    g.fillRect(0, 0, 64, 48)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    const dt = new DataTransfer()
    dt.items.add(new File([blob], 'image.png', { type: 'image/png' }))
    document
      .querySelector('.cm-content')
      .dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
      )
  })
  const r = await upload
  await page.waitForTimeout(2000)
  const text = await docText()
  const m = text.match(/\\includegraphics(\[[^\]]*\])?\{(figures\/[^}]+)\}/)
  check(
    'a pasted PNG is uploaded to figures/ and a figure is inserted',
    r.status() === 200 && m,
    `upload ${r.status()}; ${m ? m[0] : 'no figure'}`
  )
  const tree = await page.$$eval('[role=treeitem]', els => els.map(e => e.textContent.trim()))
  check(
    'the file tree shows the figures folder',
    tree.some(t => /figures/.test(t)),
    JSON.stringify(tree).slice(0, 200)
  )
  await shot('3-paste-image')
})

// ---- equation editor
await step('equation editor', async () => {
  await setCursor('\\bibliographystyle', 0)
  await page.getByRole('button', { name: 'Equation editor' }).first().click()
  const modal = page.locator('.modal-dialog', { hasText: 'Equation editor' })
  await modal.waitFor()
  await page.waitForTimeout(2500)
  const visual = await page.locator('math-field').count()
  const latex = modal.getByLabel('LaTeX')
  await latex.fill('E = mc^2 + \\frac{a}{b}')
  await page.waitForTimeout(800)
  await shot('4-equation-editor')
  check(
    'the equation editor opens with the visual field',
    visual > 0,
    `math-field elements: ${visual}`
  )
  await modal.getByRole('button', { name: 'Insert', exact: true }).click()
  await page.waitForTimeout(800)
  const text = await docText()
  check(
    'Insert puts the equation in the document',
    text.includes('\\frac{a}{b}'),
    (text.match(/.*\\frac\{a\}\{b\}.*/) || [''])[0].slice(0, 160)
  )
})

// ---- figure alt text, through Insert figure > From project files
await step('figure alt text', async () => {
  await setCursor('\\bibliographystyle', 0)
  const figureButton = page.locator('button[aria-label="Insert figure"]:visible')
  if (!(await figureButton.count()))
    await page.getByRole('button', { name: 'More editor toolbar items' }).click()
  await figureButton.first().click()
  await page.locator('.list-group-item:visible', { hasText: 'From project files' }).click()
  const modal = page.locator('.modal-dialog', { hasText: 'Image file' })
  await modal.waitFor()
  await modal.getByRole('combobox').first().click()
  await page
    .getByRole('option', { name: /frog\.png/ })
    .first()
    .click()
  const alt = modal.getByLabel('Alt text')
  await alt.waitFor({ timeout: 8000 })
  await alt.fill('A frog {sitting')
  await page.waitForTimeout(300)
  const warning = (await modal.locator('.invalid-feedback').allTextContents()).join(' ').trim()
  const beforeText = await docText()
  await modal.getByRole('button', { name: 'Insert figure' }).click()
  await page.waitForTimeout(600)
  const stillOpen = await modal.isVisible()
  await shot('5a-figure-alt-text-unbalanced')
  check(
    'an unbalanced { in the alt text is refused with a message',
    warning.endsWith('Every { in the alt text needs a matching }.') &&
      stillOpen &&
      (await docText()) === beforeText,
    `${warning}; modal still open: ${stillOpen}`
  )
  await alt.fill('A green frog, 50% {sitting} on a [leaf]')
  await page.waitForTimeout(300)
  await shot('5-figure-alt-text')
  await modal.getByRole('button', { name: 'Insert figure' }).click()
  await page.waitForTimeout(1000)
  const text = await docText()
  const m = text.match(/\\includegraphics\[[^\n]*\]\{frog\.png\}/g) || []
  const withAlt = m.find(x => x.includes('alt='))
  check(
    'the inserted figure carries the alt text, escaped',
    withAlt &&
      withAlt.includes('alt={A green frog, 50\\% {sitting} on a \\lbrack{}leaf\\rbrack{}}'),
    withAlt || JSON.stringify(m)
  )
})

// ---- Accessible PDF
await step('accessible pdf', async () => {
  await menu('Insert', 'Accessible PDF')
  const modal = page.locator('.modal-dialog', { hasText: 'Accessible PDF' })
  await modal.waitFor()
  await page.waitForTimeout(600)
  await shot('6-accessible-pdf')
  await modal.getByRole('button', { name: 'Add to the main document' }).click()
  await page.waitForTimeout(800)
  const text = await docText()
  check(
    'Accessible PDF adds \\DocumentMetadata as the first line',
    text.startsWith(
      '\\DocumentMetadata{lang=en, pdfversion=2.0, pdfstandard=ua-2, tagging=on}\n\\documentclass'
    ),
    text.split('\n')[0]
  )
  // once only
  await menu('Insert', 'Accessible PDF')
  await modal.waitFor()
  await modal.getByRole('button', { name: 'Add to the main document' }).click()
  await page.waitForTimeout(500)
  const again = await modal.textContent()
  check(
    'a second time it says the line is there and changes nothing',
    /already has a \\DocumentMetadata/.test(again) &&
      (await docText()).split('DocumentMetadata').length === 2,
    again.replace(/\s+/g, ' ').slice(0, 120)
  )
  await modal.locator('.modal-footer').getByRole('button', { name: 'Close' }).click()
})

// ---- compile everything
await step('compile', async () => {
  const resp = page.waitForResponse(
    r => /\/compile\?/.test(r.url()) && r.request().method() === 'POST',
    { timeout: 120000 }
  )
  await page.getByRole('button', { name: 'Recompile' }).first().click()
  const r = await resp
  const body = await r.json()
  const pdf = (body.outputFiles || []).find(f => f.path === 'output.pdf')
  // look inside the PDF, including its compressed streams, for the tags
  let structure = false
  let altTexts = []
  if (pdf) {
    const bytes = await (await page.request.get(new URL(pdf.url, base).href)).body()
    fs.writeFileSync(`${out}/output.pdf`, bytes)
    const parts = [bytes.toString('latin1')]
    const marker = /stream\r?\n/g
    let m
    while ((m = marker.exec(parts[0]))) {
      const end = parts[0].indexOf('endstream', m.index)
      try {
        parts.push(
          zlib
            .inflateSync(bytes.subarray(m.index + m[0].length, end), {
              finishFlush: zlib.constants.Z_SYNC_FLUSH,
            })
            .toString('latin1')
        )
      } catch {}
    }
    const all = parts.join('\n')
    structure = /\/StructTreeRoot/.test(all)
    // an /Alt is a (literal) or a <hex> string, UTF-16 when it starts FEFF
    const hex = h => {
      const b = Buffer.from(h.replace(/\s+/g, ''), 'hex')
      return b[0] === 0xfe && b[1] === 0xff
        ? b.subarray(2).swap16().toString('utf16le')
        : b.toString('latin1')
    }
    altTexts = [...all.matchAll(/\/Alt\s*(?:\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f\s]*)>)/g)].map(a =>
      a[2] === undefined ? a[1] : hex(a[2])
    )
  }
  await page.waitForTimeout(4000)
  await shot('7-compiled')
  check(
    'the project compiles with the table, pasted figure, equation, alt text and \\DocumentMetadata',
    body.status === 'success' && pdf,
    `status ${body.status}; files ${(body.outputFiles || []).map(f => f.path).join(',')}`
  )
  check(
    'the PDF is tagged and carries the figure alt text',
    structure && altTexts.includes('A green frog, 50% sitting on a [leaf]'),
    `StructTreeRoot: ${structure}; /Alt: ${JSON.stringify(altTexts)}`
  )
  const log = (body.outputFiles || []).find(f => f.path === 'output.log')
  if (log) {
    const text = await page.evaluate(async url => (await fetch(url)).text(), log.url)
    const errors = text.split('\n').filter(l => l.startsWith('!'))
    check(
      'the compile log has no LaTeX errors',
      errors.length === 0,
      errors.slice(0, 3).join(' | ') ||
        'none; ' +
          (text.match(/tagpdf|DocumentMetadata|PDF\/UA|pdfmanagement/gi) || []).length +
          ' tagging mentions'
    )
  }
})

// ---- Tidy .bib file, from the command palette (Ctrl+P)
await step('tidy bib', async () => {
  await page.locator('[role=treeitem]', { hasText: 'refs.bib' }).first().click()
  await page.waitForTimeout(2500)
  const before = await docText()
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('Control+p')
  await page.keyboard.type('tidy', { delay: 40 })
  await page.waitForTimeout(500)
  await shot('8a-tidy-bib-palette')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  const after = await docText()
  const toast = await page
    .locator('.ol-toast, [role=status], [role=alert], .notification')
    .allTextContents()
  await shot('8-tidy-bib')
  check(
    'Tidy .bib file sorts the entries and removes the duplicate',
    after.indexOf('knuth1984') < after.indexOf('lamport1994') &&
      after.split('@book{knuth1984').length === 2 &&
      before.split('@book{knuth1984').length === 3,
    toast.join(' / ').replace(/\s+/g, ' ').slice(0, 200)
  )
})

// ---- /ref filter
await step('ref filter', async () => {
  await page.locator('[role=treeitem]', { hasText: 'main.tex' }).first().click()
  await page.waitForTimeout(2500)
  await setCursor('\\bibliography{refs}', 0)
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.type('/referencefig', { delay: 40 })
  await page.waitForTimeout(800)
  const options = await page.$$eval('.cm-tooltip-autocomplete li', els =>
    els.map(e => e.textContent.trim())
  )
  await shot('9-ref-filter')
  check(
    '/referencefig lists fig:plot and not sec:results',
    options.some(o => o.includes('fig:plot')) && !options.some(o => o.includes('sec:results')),
    JSON.stringify(options).slice(0, 200)
  )
  await page.keyboard.press('Escape')
})

check(
  'no unexpected console errors',
  consoleErrors.filter(e => !/favicon|ERR_ABORTED/.test(e)).length === 0,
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
