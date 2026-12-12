// The new editor features in the running editor: Download for arXiv, the
// command palette, focus mode, word count and the slash menu blocks.
// usage: CHECK_PASSWORD=... node ui.mjs <base> <login> <projectId> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')
const [base, login, projectId, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}
const step = async (name, fn) => {
  try {
    await fn()
  } catch (error) {
    check(name, false, String(error).split('\n')[0])
    await page.screenshot({ path: `${out}/fail-${name.replace(/\W+/g, '-')}.png` })
  }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1400, height: 860 },
  deviceScaleFactor: 2,
  acceptDownloads: true,
})
const page = await ctx.newPage()
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const requests = []
page.on('request', r => requests.push(r.url()))

await page.goto(base + '/login')
await page.fill('#email', login)
await page.fill('#password', process.env.CHECK_PASSWORD)
await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])
await page.goto(`${base}/project/${projectId}`)
await page.locator('.cm-content').first().waitFor()
await page.waitForTimeout(2500)

const editorText = () =>
  page.$eval('.cm-content', el =>
    [...el.querySelectorAll('.cm-line')].map(l => l.textContent).join('\n')
  )

// ---- Download for arXiv from the Recompile menu
await step('arXiv download from the Recompile menu', async () => {
  await Promise.all([
    page.waitForResponse(r => /\/compile/.test(r.url()) && r.request().method() === 'POST', { timeout: 90000 }),
    page.getByRole('button', { name: 'Recompile' }).first().click(),
  ])
  await page.waitForTimeout(3000)
  await page.getByLabel('Toggle compile options menu').click()
  const item = page.getByRole('menuitem', { name: 'Download for arXiv (.zip)' })
  await item.waitFor()
  await shot('1-recompile-menu')
  const download = new Promise(resolve => {
    ctx.on('page', p => p.on('download', resolve))
    page.on('download', resolve)
  })
  await item.click()
  const d = await Promise.race([
    download,
    new Promise((_, reject) => setTimeout(() => reject(new Error('no download')), 30000)),
  ])
  const file = `${out}/${d.suggestedFilename()}`
  await d.saveAs(file)
  const names = JSON.parse(
    execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json;print(json.dumps(sorted(zipfile.ZipFile(sys.argv[1]).namelist())))', file]).toString()
  )
  check(
    'Recompile menu downloads the ZIP with the compiled .bbl',
    names.includes('paper/main.bbl') && names.includes('paper/main.tex'),
    `${d.suggestedFilename()} ${JSON.stringify(names)}`
  )
  for (const p of ctx.pages()) if (p !== page) await p.close()
})

// ---- File > Download lists it
await step('File > Download', async () => {
  await page.keyboard.press('Escape')
  await page.locator('.menu-bar-toggle', { hasText: /^File$/ }).click()
  const sub = page
    .locator('.dropdown-menu.show [role=menuitem]', { hasText: 'Download' })
    .filter({ hasText: 'chevron_right' })
    .first()
  await sub.hover()
  await sub.click()
  const item = page.getByRole('menuitem', { name: 'Download for arXiv (.zip)' })
  await item.waitFor({ timeout: 5000 })
  await shot('2-file-download-menu')
  check('File > Download has Download for arXiv', await item.isVisible())
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
})

// ---- word count without a compile request
await step('word count', async () => {
  const before = requests.length
  await page.locator('.menu-bar-toggle', { hasText: /^File$/ }).click()
  await page.getByRole('menuitem', { name: 'Word count' }).first().click()
  const modal = page.locator('.modal-dialog', { hasText: 'Word Count' }).first()
  await modal.waitFor()
  await page.waitForTimeout(3000)
  const text = (await modal.textContent()) ?? ''
  await shot('3-word-count')
  const wordcountCalls = requests.slice(before).filter(u => /\/wordcount/.test(u))
  check('word count opens and counts without /wordcount', /\d/.test(text) && wordcountCalls.length === 0, text.replace(/\s+/g, ' ').slice(0, 120))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
})

// ---- command palette
await step('command palette', async () => {
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('Control+p')
  const palette = page.locator('.command-palette')
  await palette.waitFor({ timeout: 5000 })
  await palette.locator('input').fill('arxiv')
  await page.waitForTimeout(800)
  const text = (await palette.textContent()) ?? ''
  await shot('4-command-palette')
  check('Ctrl+P opens the command palette and finds the arXiv download', /Download for arXiv/.test(text), text.replace(/\s+/g, ' ').slice(0, 120))
  await page.keyboard.press('Escape')
})

// ---- focus mode
await step('focus mode', async () => {
  const tree = page.locator('[role=tree]').first()
  const before = await tree.isVisible()
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('Control+Shift+m')
  await page.waitForTimeout(1200)
  const during = await tree.isVisible()
  await shot('5-focus-mode')
  await page.keyboard.press('Control+Shift+m')
  await page.waitForTimeout(1200)
  const after = await tree.isVisible()
  check('Ctrl+Shift+M hides the panels and brings them back', before && !during && after, JSON.stringify({ before, during, after }))
})

// ---- slash menu blocks and the label picker
await step('slash menu', async () => {
  await page.locator('[role=treeitem][aria-label="body.tex"]').first().click()
  await page.waitForTimeout(1500)
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/')
  const popup = page.locator('.cm-tooltip-autocomplete')
  await popup.waitFor({ timeout: 5000 })
  const options = await popup.locator('[role=option]').allTextContents()
  await shot('6-slash-menu')
  const wanted = ['Section', 'Subsection', 'Bullet list', 'Numbered list', 'Numbered equation', 'Footnote', 'Code listing', 'Reference']
  check('slash menu lists the new blocks', wanted.every(w => options.some(o => o.includes(w))), JSON.stringify(options))
  await popup.locator('[role=option]', { hasText: 'Numbered equation' }).click()
  await page.waitForTimeout(500)
  await page.keyboard.type('E = mc^2')
  const afterEq = await editorText()
  check(
    'Numbered equation inserts an equation with a label',
    /\\begin\{equation\}\s*E = mc\^2\s*\\label\{eq:placeholder\}\s*\\end\{equation\}/.test(afterEq),
    JSON.stringify(afterEq)
  )
  // labels come from the server 2 s after the last edit, as for \ref{}
  await page.waitForTimeout(5000)
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/ref')
  await popup.waitFor({ timeout: 5000 })
  await page.waitForTimeout(800)
  const labelText = (await popup.textContent()) ?? ''
  await shot('7-ref-picker')
  check('/ref lists the label under Equation', /Equation/.test(labelText) && /eq:placeholder/.test(labelText), labelText)
  await popup.locator('[role=option]', { hasText: 'eq:placeholder' }).click()
  await page.waitForTimeout(500)
  const afterRef = await editorText()
  check('picking a label inserts \\ref{label}', afterRef.split('\n').at(-1) === '\\ref{eq:placeholder}', JSON.stringify(afterRef.split('\n').slice(-2)))
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(500)
  const undone = await editorText()
  check('one undo takes the line back to the typed /ref', undone.split('\n').at(-1) === '/ref', JSON.stringify(undone.split('\n').slice(-2)))
})

fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2))
const failed = results.filter(r => !r.ok).length
console.log(`${results.length - failed}/${results.length} checks passed`)
await browser.close()
process.exit(failed ? 1 : 0)
