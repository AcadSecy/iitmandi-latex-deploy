// Running-app checks for the PDF to LaTeX pilot (#143, #144), against a
// loopback test stack started with CONVERSION_PILOT_ENABLED=true. It converts
// the #105 fixtures through the New project menu, edits and accepts one draft,
// compiles the project Accept made, cancels one, closes one on a phone-sized
// screen and converts a photo of a printed page. After each it lists the job directories left
// in the container. Results go to LATEX_PREVIEW_OUT; the password is never
// printed.
//
//   LATEX_PREVIEW_URL=http://127.0.0.1:8080 LATEX_PREVIEW_LOGIN=b00001 \
//   LATEX_PREVIEW_PASSWORD=... LATEX_PREVIEW_CONTAINER=iitmandi-latex \
//   LATEX_PREVIEW_OUT=/tmp/conversion-144 node doc/testing/fixtures/conversion-pilot-144.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const endpoint = new URL(process.env.LATEX_PREVIEW_URL || 'http://127.0.0.1:8080')
assert.equal(endpoint.hostname, '127.0.0.1')
const base = endpoint.origin
const out = process.env.LATEX_PREVIEW_OUT
const container = process.env.LATEX_PREVIEW_CONTAINER || 'iitmandi-latex'
assert.ok(out, 'LATEX_PREVIEW_OUT is required')
assert.ok(process.env.LATEX_PREVIEW_LOGIN && process.env.LATEX_PREVIEW_PASSWORD, 'LATEX_PREVIEW_LOGIN and LATEX_PREVIEW_PASSWORD are required')
fs.mkdirSync(out, { recursive: true })
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'recognition-105')
const MARK = '% Checked against the original by the pilot reviewer'

const results = []
function check(id, name, ok, detail = '') {
  results.push({ id, check: name, result: ok ? 'PASS' : 'FAIL', detail })
  console.log(`RESULT ${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${detail ? ' :: ' + detail : ''}`)
}
const note = (id, name, detail) => {
  results.push({ id, check: name, result: 'OBSERVED', detail })
  console.log(`NOTE [${id}] ${name} :: ${detail}`)
}
const jobDirs = () =>
  execFileSync('docker', ['exec', container, 'sh', '-c', 'ls /var/lib/overleaf/tmp/dumpFolder/conversion-pilot 2>/dev/null || true'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN })

async function signedIn(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const requests = []
  page.on('request', r => {
    if (/conversion-pilot|\/project\/new\/upload/.test(r.url())) requests.push(`${r.method()} ${new URL(r.url()).pathname}${new URL(r.url()).search}`)
  })
  page.on('response', r => {
    if (/conversion-pilot\/jobs\/[^/?]+(\?|$)/.test(r.url()) && r.request().method() !== 'GET') requests.push(`  -> ${r.status()}`)
  })
  await page.goto(base + '/login')
  await page.fill('#email', process.env.LATEX_PREVIEW_LOGIN)
  await page.fill('#password', process.env.LATEX_PREVIEW_PASSWORD)
  await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])
  return { context, page, requests }
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` })

async function openDialog(page) {
  await page.goto(base + '/project')
  await page.getByRole('button', { name: /New project/i }).first().click()
  await page.getByRole('menuitem', { name: 'PDF to LaTeX (pilot)' }).or(page.getByText('PDF to LaTeX (pilot)', { exact: true })).first().click()
  await page.locator('.modal.show input[type=file]').waitFor({ state: 'attached' })
  await delay(600)
}
async function convert(page, file) {
  await page.locator('.modal.show input[type=file]').setInputFiles(path.join(fixtures, file))
  const started = Date.now()
  await page.locator('.modal.show').getByRole('button', { name: 'Convert', exact: true }).click()
  const draft = page.getByLabel('LaTeX draft, which you can edit')
  const refused = page.locator('.modal.show').getByText('Nothing was kept and no project was made.')
  await draft.or(refused).first().waitFor({ timeout: 90_000 })
  await delay(800)
  return { ms: Date.now() - started, draft, done: await draft.isVisible() }
}
const projectIds = async page =>
  page.evaluate(async () => {
    const token = document.querySelector('meta[name="ol-csrfToken"]').content
    const r = await fetch('/api/project', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': token }, body: JSON.stringify({ filters: {}, page: { size: 200 }, sort: { by: 'lastUpdated', order: 'desc' } }) })
    return (await r.json()).projects.map(p => p.id)
  })

// ------------------------------------------------------------ accept on a laptop
{
  const id = 'accept'
  const { context, page, requests } = await signedIn({ width: 1366, height: 900 })
  const before = await projectIds(page)
  await openDialog(page)
  await shot(page, '1-dialog')
  check(id, 'the New project menu offers the pilot and opens its dialog', await page.locator('.modal.show').getByText('Convert a PDF to LaTeX (pilot)').isVisible())
  const run = await convert(page, 'mixed-scan.pdf')
  check(id, 'mixed-scan.pdf converts to a draft in the running app', run.done, `${run.ms} ms from Convert to the review`)
  const dirs = jobDirs()
  note(id, 'job directories while reviewing', JSON.stringify(dirs))
  const pageImages = await page.locator('.modal.show img').count()
  check(id, 'the review shows the pages of the original', pageImages >= 3, `${pageImages} images`)
  const notes = await page.locator('.modal.show').innerText()
  check(id, 'the review says page 2 was read from a picture', /The text of page 2 was read from a picture of the page/.test(notes))
  await shot(page, '2-review')
  const draftText = await run.draft.inputValue()
  await run.draft.fill(`${MARK}\n${draftText}`)
  const accept = page.locator('.modal.show').getByRole('button', { name: 'Accept and create project' })
  await Promise.all([page.waitForURL(/\/project\/[0-9a-f]{24}/, { timeout: 60_000 }), accept.click()])
  const projectId = page.url().match(/project\/([0-9a-f]{24})/)[1]
  await page.locator('.cm-content').first().waitFor({ timeout: 45_000 })
  await delay(2500)
  const tree = await page.locator('[role=tree] [role=treeitem]').allInnerTexts()
  check(id, 'Accept makes a project with main.tex and original.pdf', tree.some(t => t.includes('main.tex')) && tree.some(t => t.includes('original.pdf')), JSON.stringify(tree.map(t => t.trim())))
  const first = await page.locator('.cm-line').first().innerText()
  check(id, 'main.tex starts with the line added in the review', first === MARK, JSON.stringify(first))
  check(id, 'the project ZIP went through the Upload project route', requests.some(r => r.startsWith('POST /project/new/upload')))
  const compile = await page.evaluate(async projectId => {
    const token = document.querySelector('meta[name="ol-csrfToken"]').content
    const r = await fetch(`/project/${projectId}/compile?auto_compile=false`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': token }, body: JSON.stringify({ check: 'silent', draft: false, incrementalCompilesEnabled: true, rootDoc_id: null, stopOnFirstError: false }) })
    const body = await r.json()
    return { status: body.status, files: (body.outputFiles || []).map(f => f.path) }
  }, projectId)
  check(id, 'the accepted project compiles to a PDF', compile.status === 'success' && compile.files.includes('output.pdf'), JSON.stringify(compile))
  await page.getByRole('button', { name: 'Recompile' }).first().click().catch(() => {})
  await delay(6000)
  await shot(page, '3-accepted-project')
  check(id, 'no job directory is left after Accept', jobDirs().length === 0, JSON.stringify(jobDirs()))
  const after = await projectIds(page)
  check(id, 'Accept made exactly one project', after.length === before.length + 1)
  note(id, 'conversion requests', JSON.stringify(requests))
  await context.close()
}

// ------------------------------------------------------------ cancel on a laptop
{
  const id = 'cancel'
  const { context, page, requests } = await signedIn({ width: 1366, height: 900 })
  const before = await projectIds(page)
  await openDialog(page)
  const run = await convert(page, 'two-column.pdf')
  check(id, 'two-column.pdf converts to a draft', run.done, `${run.ms} ms`)
  check(id, 'its job directory exists while reviewing', jobDirs().length === 1)
  await page.locator('.modal.show').getByRole('button', { name: 'Cancel', exact: true }).click()
  await delay(1500)
  check(id, 'Cancel closes the dialog', !(await page.locator('.modal.show').isVisible()))
  const del = requests.find(r => /^(POST|DELETE) \/conversion-pilot\/jobs\/[^/]+(\?_method=DELETE)?$/.test(r))
  check(id, 'Cancel goes out as POST ?_method=DELETE with METHOD_OVERRIDE on', /^POST .*\?_method=DELETE$/.test(del || ''), del)
  const status = requests[requests.indexOf(del) + 1]
  check(id, 'the server answers the cancel with 204', status === '  -> 204', status)
  check(id, 'no job directory is left after Cancel', jobDirs().length === 0, JSON.stringify(jobDirs()))
  check(id, 'Cancel makes no project', (await projectIds(page)).length === before.length)
  await context.close()
}

// ------------------------------------------------------------ phone, close the dialog
{
  const id = 'phone'
  const { context, page } = await signedIn({ width: 390, height: 844 })
  const before = await projectIds(page)
  await openDialog(page)
  const run = await convert(page, 'mixed-scan.pdf')
  check(id, 'mixed-scan.pdf converts on a phone-sized screen', run.done, `${run.ms} ms`)
  await shot(page, '4-review-phone')
  const box = await page.locator('.modal.show').getByRole('button', { name: 'Accept and create project' }).boundingBox()
  check(id, 'Accept stays on screen on a phone', box && box.y + box.height <= 844, JSON.stringify(box))
  await page.locator('.modal.show .btn-close, .modal.show [aria-label=Close]').first().click()
  await delay(1500)
  check(id, 'closing the dialog discards the job', jobDirs().length === 0, JSON.stringify(jobDirs()))
  check(id, 'closing makes no project', (await projectIds(page)).length === before.length)
  await context.close()
}

// ------------------------------------------------------------ a photo is read
{
  const id = 'photo'
  const { context, page } = await signedIn({ width: 1366, height: 900 })
  await openDialog(page)
  const run = await convert(page, 'phone-photo.jpg')
  const text = await page.locator('.modal.show').innerText()
  check(id, 'a photo of a page converts and asks for its text to be checked', run.done && /was read from a picture|shown as a picture/.test(text), `${run.ms} ms`)
  await shot(page, '5-photo')
  await page.locator('.modal.show').getByRole('button', { name: 'Cancel', exact: true }).click()
  await delay(1500)
  check(id, 'nothing is kept after Cancel', jobDirs().length === 0, JSON.stringify(jobDirs()))
  await context.close()
}

// ------------------------------------------------------------ containers
{
  const left = execFileSync('docker', ['ps', '-aq', '--filter', 'label=org.iitmandi.pdf-to-latex=job'], { encoding: 'utf8' }).trim()
  check('containers', 'no conversion container is left', left === '', left)
}

await browser.close()
fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2) + '\n')
const failed = results.filter(r => r.result === 'FAIL').length
console.log(`${results.filter(r => r.result === 'PASS').length} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
