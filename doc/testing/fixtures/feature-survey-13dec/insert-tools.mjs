// Insert > Plot (pgfplots, from a function and from a project .csv file) and
// Insert > Commutative diagram (tikz-cd), in a running editor. It creates a
// blank project, inserts two function plots, uploads data.csv and plots it,
// inserts two diagrams, compiles, checks the log and deletes the project.
// usage: CHECK_PASSWORD=... node insert-tools.mjs <base> <login> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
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
  viewport: { width: 1400, height: 900 },
  deviceScaleFactor: 2,
})
const page = await ctx.newPage()
const consoleErrors = []
page.on('console', m => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200))
})
page.on('pageerror', e =>
  consoleErrors.push('pageerror: ' + String(e).slice(0, 200))
)
// requests to any host but this server while a dialog is open
const baseHost = new URL(base).host
let watching = false
const otherHosts = []
page.on('request', r => {
  const url = new URL(r.url())
  if (
    watching &&
    /^(https?|wss?):$/.test(url.protocol) &&
    url.host !== baseHost
  ) {
    otherHosts.push(r.url().slice(0, 120))
  }
})
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (error) {
    check(name, false, String(error).split('\n')[0])
    await page
      .screenshot({ path: `${out}/fail-${name.replace(/\W+/g, '-')}.png` })
      .catch(() => {})
    await page.keyboard.press('Escape').catch(() => {})
  } finally {
    watching = false
  }
}
const menu = async (top, item) => {
  await page
    .locator('.menu-bar-toggle', { hasText: new RegExp(`^${top}$`) })
    .click()
  await page.getByRole('menuitem', { name: item, exact: true }).first().click()
}
// the editor's own document, not what is drawn on screen
const docText = () =>
  page.evaluate(() =>
    document.querySelector('.cm-content').cmView.view.state.doc.toString()
  )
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
const count = (text, needle) => text.split(needle).length - 1
const preamble = text => text.slice(0, text.indexOf('\\begin{document}'))

await page.goto(base + '/login')
await page.fill('#email', login)
await page.fill('#password', process.env.CHECK_PASSWORD)
await Promise.all([
  page.waitForURL(/\/project/),
  page.click('button[type=submit]'),
])

// a blank article
const created = await page.evaluate(async name => {
  const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
  const r = await fetch('/project/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': csrf },
    body: JSON.stringify({ projectName: name, template: 'none' }),
  })
  return await r.json()
}, `insert-tools-check-${Date.now()}`)
const projectId = created.project_id
check('blank project created', projectId, projectId)
await page.goto(`${base}/project/${projectId}`)
await page.locator('.cm-content').first().waitFor({ timeout: 60000 })
await page.waitForFunction(() =>
  document
    .querySelector('.cm-content')
    ?.cmView?.view.state.doc.toString()
    .includes('\\end{document}')
)
await page.waitForTimeout(2000)

// opens Insert > Plot and returns the dialog
const openPlot = async () => {
  await setCursor('\\end{document}')
  watching = true
  await menu('Insert', 'Plot')
  const modal = page.locator('.modal-dialog', { hasText: 'Insert plot' })
  await modal.waitFor()
  return modal
}

// ---- a function plot, twice
await step('plot of a function', async () => {
  const modal = await openPlot()
  await modal.getByLabel('Function of x').fill('x^2')
  await modal.getByLabel('From x =').fill('-2')
  await modal.getByLabel('To x =').fill('2')
  await modal.getByLabel('x-axis label').fill('$x$')
  await modal.getByLabel('Caption').fill('The square of x, 100% computed')
  await page.waitForTimeout(300)
  await shot('1-plot-function')
  await modal.getByRole('button', { name: 'Insert', exact: true }).click()
  await modal.waitFor({ state: 'detached' })
  const text = await docText()
  check(
    'Insert > Plot writes an axis with \\addplot of x^2 on -2 to 2',
    /\\begin\{axis\}[\s\S]*\\addplot\[[^\]]*domain=-2:2[^\]]*\] \{x\^2\};[\s\S]*\\end\{axis\}/.test(
      text
    ) && text.includes('\\caption{The square of x, 100\\% computed}'),
    (text.match(/.*\\addplot.*/) || [''])[0]
  )
  check(
    'the preamble loads pgfplots exactly once, with a compat level',
    count(preamble(text), '\\usepackage{pgfplots}') === 1 &&
      count(text, '\\pgfplotsset{compat=1.18}') === 1,
    preamble(text).replace(/\n/g, ' ⏎ ').slice(-200)
  )

  const again = await openPlot()
  await again.getByLabel('Function of x').fill('sin(x)')
  await again.getByLabel('From x =').fill('-3.14')
  await again.getByLabel('To x =').fill('3.14')
  await again.getByRole('button', { name: 'Insert', exact: true }).click()
  await again.waitFor({ state: 'detached' })
  const second = await docText()
  check(
    'a second plot keeps one \\usepackage{pgfplots}',
    count(second, '\\addplot[') === 2 &&
      count(preamble(second), '\\usepackage{pgfplots}') === 1 &&
      second.includes('trig format plots=rad'),
    `addplot: ${count(second, '\\addplot[')}, usepackage: ${count(second, '\\usepackage{pgfplots}')}`
  )
})

// ---- data.csv, uploaded through the file tree, plotted v against t
await step('plot of a data file', async () => {
  const upload = page.waitForResponse(
    r =>
      /\/project\/[0-9a-f]+\/upload/i.test(r.url()) &&
      r.request().method() === 'POST',
    { timeout: 30000 }
  )
  await page
    .getByRole('button', { name: 'Upload', exact: true })
    .first()
    .click()
  const input = page.locator('.modal input[type=file]').first()
  await input.waitFor({ state: 'attached' })
  await input.setInputFiles({
    name: 'data.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('t,v\n0,0\n1,1\n2,4\n3,9\n4,16\n'),
  })
  const r = await upload
  await page
    .locator('[role=treeitem]', { hasText: 'data.csv' })
    .first()
    .waitFor({ timeout: 15000 })
  // the upload dialog closes by itself once the upload is done
  await page.keyboard.press('Escape').catch(() => {})
  check('data.csv is uploaded', r.status() === 200, `upload ${r.status()}`)
  await page.waitForTimeout(1500)

  const modal = await openPlot()
  await modal.getByText('Data file', { exact: true }).click()
  const file = modal.getByLabel('File', { exact: true })
  await file.waitFor({ timeout: 30000 })
  await file.selectOption('data.csv')
  const xColumn = modal.getByLabel('x values')
  await xColumn.waitFor({ timeout: 15000 })
  await xColumn.selectOption({ label: 't' })
  await modal.getByLabel('y values').selectOption({ label: 'v' })
  await page.waitForTimeout(300)
  await shot('2-plot-data-file')
  await modal.getByRole('button', { name: 'Insert', exact: true }).click()
  await modal.waitFor({ state: 'detached' })
  const text = await docText()
  check(
    'the data plot is an \\addplot table of v against t from data.csv',
    text.includes('\\addplot table[x=t, y=v, col sep=comma]{data.csv};') &&
      count(preamble(text), '\\usepackage{pgfplots}') === 1,
    (text.match(/.*\\addplot table.*/) || ['none'])[0]
  )
})

// opens Insert > Commutative diagram and returns the dialog
const openDiagram = async () => {
  await setCursor('\\end{document}')
  watching = true
  await menu('Insert', 'Commutative diagram')
  const modal = page.locator('.modal-dialog', {
    hasText: 'Commutative diagram',
  })
  await modal.waitFor()
  return modal
}

// ---- a commutative diagram A -f-> B, twice
await step('commutative diagram', async () => {
  const modal = await openDiagram()
  await modal.getByLabel('Row 1, column 1', { exact: true }).fill('A')
  await modal.getByLabel('Row 1, column 2', { exact: true }).fill('B')
  await modal.getByLabel('Row 2, column 1', { exact: true }).fill('C')
  await modal
    .getByLabel('From', { exact: true })
    .selectOption({ label: 'Row 1, column 1: A' })
  await modal
    .getByLabel('To', { exact: true })
    .selectOption({ label: 'Row 1, column 2: B' })
  await modal.getByLabel('Label', { exact: true }).fill('f')
  await modal.getByRole('button', { name: 'Add arrow' }).click()
  // a second arrow, typed from the keyboard: Enter in the label adds it
  await modal
    .getByLabel('To', { exact: true })
    .selectOption({ label: 'Row 2, column 1: C' })
  await modal
    .getByLabel('Arrow style')
    .selectOption({ label: 'Hook (inclusion)' })
  await modal.getByLabel('Label', { exact: true }).fill('g')
  await modal.getByLabel('Label', { exact: true }).press('Enter')
  await page.waitForTimeout(300)
  await shot('3-commutative-diagram')
  await modal.getByRole('button', { name: 'Insert', exact: true }).click()
  await modal.waitFor({ state: 'detached' })
  const text = await docText()
  check(
    'Insert > Commutative diagram writes a tikzcd with an arrow labelled f',
    /\\begin\{tikzcd\}[\s\S]*A \\arrow\[r, "f"\][\s\S]*& B[\s\S]*\\end\{tikzcd\}/.test(
      text
    ) && text.includes('\\arrow[d, hook, "g"'),
    (text.match(/.*\\arrow.*/) || ['none'])[0]
  )

  const again = await openDiagram()
  await again.getByLabel('Row 1, column 1', { exact: true }).fill('X')
  await again.getByLabel('Row 1, column 2', { exact: true }).fill('Y')
  await again.getByRole('button', { name: 'Add arrow' }).click()
  await again.getByRole('button', { name: 'Insert', exact: true }).click()
  await again.waitFor({ state: 'detached' })
  const second = await docText()
  check(
    'the preamble loads tikz-cd exactly once',
    count(second, '\\begin{tikzcd}') === 2 &&
      count(preamble(second), '\\usepackage{tikz-cd}') === 1,
    `tikzcd: ${count(second, '\\begin{tikzcd}')}, usepackage: ${count(second, '\\usepackage{tikz-cd}')}`
  )
})

check(
  'no requests to other hosts while the dialogs were open',
  otherHosts.length === 0,
  otherHosts.slice(0, 5).join(' | ') || 'none'
)

// ---- compile everything
await step('compile', async () => {
  fs.writeFileSync(`${out}/main.tex`, await docText())
  const resp = page.waitForResponse(
    r => /\/compile\?/.test(r.url()) && r.request().method() === 'POST',
    { timeout: 180000 }
  )
  await page.getByRole('button', { name: 'Recompile' }).first().click()
  const r = await resp
  const body = await r.json()
  const pdf = (body.outputFiles || []).find(f => f.path === 'output.pdf')
  await page.waitForTimeout(4000)
  await shot('4-compiled')
  check(
    'the project compiles to a PDF with the plots and diagrams',
    body.status === 'success' && pdf,
    `status ${body.status}; files ${(body.outputFiles || []).map(f => f.path).join(',')}`
  )
  const log = (body.outputFiles || []).find(f => f.path === 'output.log')
  if (!log) {
    check('the compile log has no LaTeX errors', false, 'no output.log')
    return
  }
  const text = await page.evaluate(
    async url => (await fetch(url)).text(),
    log.url
  )
  fs.writeFileSync(`${out}/output.log`, text)
  const errors = text.split('\n').filter(l => l.startsWith('!'))
  check(
    'the compile log has no LaTeX errors',
    errors.length === 0,
    errors.slice(0, 3).join(' | ') || 'none'
  )
  check(
    'pgfplots does not run in backwards compatibility mode',
    !/backwards compatibility mode/.test(text),
    (text.match(/.*compatibility mode.*/) || ['none'])[0]
  )
})

check(
  'no unexpected console errors',
  consoleErrors.filter(e => !/favicon|ERR_ABORTED/.test(e)).length === 0,
  consoleErrors.slice(0, 5).join(' | ')
)
fs.writeFileSync(
  `${out}/results.json`,
  JSON.stringify(
    { at: new Date().toISOString(), results, consoleErrors, otherHosts },
    null,
    2
  )
)
// leave nothing behind
if (projectId) {
  await page.evaluate(async id => {
    const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
    await fetch(`/project/${id}`, {
      method: 'DELETE',
      headers: { 'X-Csrf-Token': csrf },
    })
  }, projectId)
}
await browser.close()
console.log(
  results.filter(r => r.ok).length + ' of ' + results.length + ' passed'
)
process.exitCode = results.every(r => r.ok) ? 0 : 1
