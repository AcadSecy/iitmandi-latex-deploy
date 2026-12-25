// The bibliography editor, drawing a symbol, project inspection and the
// statistics page, in a running portal. It uploads a small project, works in
// it and deletes it. Takes about a minute.
// usage: CHECK_PASSWORD=... node new-tools.mjs <base> <admin login> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')
const [base, login, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(ok ? 'PASS' : 'FAIL', name, '|', String(detail).slice(0, 220))
}
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1900, height: 950 } })
const page = await ctx.newPage()
page.setDefaultTimeout(9000)
const errors = []
page.on(
  'console',
  m => m.type() === 'error' && errors.push(m.text().slice(0, 220))
)
page.on('pageerror', e => errors.push('pageerror: ' + String(e).slice(0, 220)))
page.on(
  'response',
  r => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`)
)
// a request that a page change cuts off is no fault, but say which one it was
const cut = []
page.on('requestfailed', r =>
  cut.push(`${r.failure()?.errorText} ${r.url().replace(base, '')}`)
)
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (error) {
    check(name, false, String(error).split('\n').slice(0, 3).join(' '))
    await shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {})
    await page.keyboard.press('Escape').catch(() => {})
  }
}

const MAIN = `\\documentclass{article}
\\usepackage{graphicx}
\\begin{document}
\\section{One}\\label{sec:one}
See \\ref{sec:one} and \\cite{sharma2020}.
\\input{chapters/two}
$x$
\\bibliographystyle{plain}
\\bibliography{refs}
\\end{document}
`
const BIB = `% please keep this line
@string{ieee = "IEEE Transactions"}

@article{sharma2020,
  author    = {Sharma, Asha},
  title     = {A title: हिंदी में शीर्षक},
  journal   = ieee # " on Things",
  year      = 2020,
}

@Book{knuth, Author="Donald E. Knuth", title={The {\\TeX}book}, YEAR=1984, publisher = {Addison--Wesley}}
text between the entries stays
@misc{last, title={Last one}, howpublished={\\url{https://example.org/a_b}}, year={2021}}
`

await page.goto(base + '/login')
await page.fill('#email', login)
await page.fill('#password', process.env.CHECK_PASSWORD)
await Promise.all([
  page.waitForURL(/\/project/),
  page.click('button[type=submit]'),
])
const zip = execFileSync('python3', [
  '-I',
  '-c',
  'import io,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nz.writestr("main.tex",sys.argv[1])\nz.writestr("refs.bib",sys.argv[2])\nz.writestr("chapters/two.tex","\\\\section{Two}\\nText.\\n")\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
  MAIN,
  BIB,
])
const { project_id: projectId } = await page.evaluate(async b64 => {
  const form = new FormData()
  form.append('name', 'new-tools.zip')
  form.append(
    'qqfile',
    new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))]),
    'new-tools.zip'
  )
  const r = await fetch('/project/new/upload', {
    method: 'POST',
    body: form,
    headers: {
      'X-Csrf-Token': document.querySelector('meta[name="ol-csrfToken"]')
        .content,
    },
  })
  return await r.json()
}, zip.toString('base64'))
check('project uploaded', projectId, projectId)
const open = async () => {
  await page.goto(`${base}/project/${projectId}`)
  await page.locator('.cm-content').first().waitFor({ timeout: 20000 })
}
const docText = () =>
  page.evaluate(() =>
    document.querySelector('.cm-content').cmView.view.state.doc.toString()
  )
await open()

await step('project inspection', async () => {
  const tab = page.getByRole('tab', { name: /inspect/i })
  await tab.click()
  await page.getByRole('button', { name: 'Analyze Project' }).click()
  await page.getByText('Dependency Tree').first().waitFor({ timeout: 15000 })
  const text = await page.locator('.ide-rail-content').first().innerText()
  check(
    'project inspection lists the files',
    /two/.test(text),
    text.replace(/\s+/g, ' ')
  )
  await shot('1-inspection')
})

await step('draw a symbol', async () => {
  await page.locator('.cm-content').first().click()
  await page.getByRole('button', { name: 'Insert symbol' }).click()
  await page.getByRole('button', { name: 'Draw a symbol' }).click()
  const box = await page
    .locator('canvas.symbol-palette-draw-canvas')
    .boundingBox()
  const at = (x, y) => [box.x + box.width * x, box.y + box.height * y]
  // a capital sigma in one stroke
  const line = [
    [0.65, 0.2],
    [0.35, 0.2],
    [0.52, 0.5],
    [0.35, 0.8],
    [0.65, 0.8],
  ]
  await page.mouse.move(...at(...line[0]))
  await page.mouse.down()
  for (const p of line.slice(1))
    await page.mouse.move(...at(...p), { steps: 12 })
  await page.mouse.up()
  const found = page.locator('.symbol-palette-draw-results button')
  await found.first().waitFor({ timeout: 20000 })
  const names = await found.evaluateAll(l =>
    l.map(b => b.getAttribute('aria-label') || b.textContent)
  )
  await shot('2-draw-symbol')
  check(
    'a drawn sigma is found',
    names.some(n => /sum|sigma/i.test(n)),
    names.join(', ')
  )
})

await step('bibliography editor', async () => {
  await page
    .getByRole('tab', { name: /file tree|files/i })
    .first()
    .click()
  await page.getByRole('treeitem', { name: 'refs.bib' }).click()
  await page.waitForFunction(() =>
    document
      .querySelector('.cm-content')
      ?.cmView?.view.state.doc.toString()
      .includes('sharma2020')
  )
  check('opening the file changes nothing', (await docText()) === BIB)
  await page
    .locator('.toggle-switch-label:visible', { hasText: 'Visual' })
    .click()
  const cards = page.locator('.bibtex-entry-card-content')
  await cards.first().waitFor({ timeout: 15000 })
  check(
    'the symbol list makes room for the form',
    (await page.locator('canvas.symbol-palette-draw-canvas').count()) === 0
  )
  const list = (await cards.allInnerTexts()).map(t => t.replace(/\s+/g, ' '))
  check(
    'all three entries are listed',
    list.length === 3 && /हिंदी में शीर्षक/.test(list[0]),
    list.join(' / ')
  )
  check(
    'a TeX logo in a title is shown',
    /TeXbook|TeX book/.test(list[1]),
    list[1]
  )
  await shot('3-bibliography')
  await cards.nth(2).locator('.bibtex-entry-card-title').click()
  const title = page.getByLabel(/^title/i).first()
  await title.fill('नया शीर्षक')
  await title.press('Tab')
  await page.waitForTimeout(1200)
  await shot('4-bibliography-form')
  await page
    .locator('.toggle-switch-label:visible', { hasText: 'Code' })
    .click()
  await page.locator('.cm-content').first().waitFor()
  const now = await docText()
  check(
    'one field changed, the rest is as before',
    now === BIB.replace('Last one', 'नया शीर्षक'),
    now.slice(-150)
  )
  await page.waitForTimeout(1500)
  await open()
  await page.getByRole('treeitem', { name: 'refs.bib' }).click()
  await page.waitForFunction(() =>
    document
      .querySelector('.cm-content')
      ?.cmView?.view.state.doc.toString()
      .includes('sharma2020')
  )
  check('the change is saved', (await docText()) === now)
})

await step('statistics page', async () => {
  const response = await page.goto(base + '/admin/instance-stats')
  await page
    .locator('#active-users canvas, #active-users svg')
    .first()
    .waitFor({ timeout: 12000 })
  check(
    'the statistics page draws its charts',
    response.status() === 200,
    response.status()
  )
  await shot('5-statistics')
})

await page.goto(base + '/project')
const gone = await page.evaluate(async id => {
  const h = {
    'X-Csrf-Token': document.querySelector('meta[name="ol-csrfToken"]').content,
  }
  return (await fetch(`/project/${id}`, { method: 'DELETE', headers: h }))
    .status
}, projectId)
check('test project removed', gone === 200, gone)
const real = errors.filter(
  e => !(cut.length && e.includes('error fetching the JSON'))
)
check('no errors in the page', real.length === 0, real.join(' || '))
console.log('requests cut off:', cut.join(' || ') || 'none')
await browser.close()
process.exit(failed ? 1 : 0)
