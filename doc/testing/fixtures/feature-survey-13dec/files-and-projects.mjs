// Folder download (#262) in a running server: right-click a folder in the
// file tree, choose Download, and get a ZIP of just that folder. It uploads
// projects/files-and-projects, checks the ZIP of figures/ and of fig/ (which
// must not take figures/), checks access as a signed-in non-member and as a
// read-only collaborator, and deletes the project at the end.
//
// usage: CHECK_PASSWORD=... node files-and-projects.mjs <base> <login> <outdir>
// For the access checks, also set CHECK_OTHER_LOGIN (and CHECK_OTHER_PASSWORD
// when it differs from CHECK_PASSWORD): a second account that is not a member
// of anything this script makes. It gets one invite email. Without it, those
// checks print SKIP.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || 'playwright'
)
const [base, login, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) })
  console.log(ok ? 'PASS' : 'FAIL', name, '|', String(detail).slice(0, 200))
}
const skip = (name, why) => {
  results.push({ name, ok: null, detail: why })
  console.log('SKIP', name, '|', why)
}
const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1400, height: 860 },
  acceptDownloads: true,
})
const page = await ctx.newPage()
const consoleErrors = []
page.on('console', m => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200))
})
page.on('pageerror', e =>
  consoleErrors.push('pageerror: ' + String(e).slice(0, 200))
)
const shot = (p, name) => p.screenshot({ path: `${out}/${name}.png` })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (error) {
    check(name, false, String(error).split('\n')[0])
    await page
      .screenshot({ path: `${out}/fail-${name.replace(/\W+/g, '-')}.png` })
      .catch(() => {})
    await page.keyboard.press('Escape').catch(() => {})
  }
}
const signIn = async (p, email, password) => {
  await p.goto(base + '/login')
  await p.fill('#email', email)
  await p.fill('#password', password)
  await Promise.all([
    p.waitForURL(u => !/\/login/.test(new URL(u).pathname), {
      timeout: 60000,
    }),
    p.click('button[type=submit]'),
  ])
}
// a JSON request from the page, with its CSRF token
const call = (p, method, path, body) =>
  p.evaluate(
    async ([method, path, body]) => {
      const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
      const r = await fetch(path, {
        method,
        headers: {
          'X-Csrf-Token': csrf,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const text = await r.text()
      let json = null
      try {
        json = JSON.parse(text)
      } catch {}
      return { status: r.status, json }
    },
    [method, path, body]
  )
// the names inside a ZIP file
const zipNames = file =>
  JSON.parse(
    execFileSync('python3', [
      '-I',
      '-c',
      'import json,sys,zipfile\nprint(json.dumps(sorted(n for n in zipfile.ZipFile(sys.argv[1]).namelist() if not n.endswith("/"))))',
      file,
    ]).toString()
  )
// a project name as the server puts it in a file name
const safeName = name => name.replace(/[^\p{L}\p{Nd}]/gu, '_')

await signIn(page, login, process.env.CHECK_PASSWORD)

// the test project, zipped from its folder next to this script
const zip = execFileSync('python3', [
  '-I',
  '-c',
  'import io,os,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nfor r,_,fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p=os.path.join(r,f)\n    z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
  new URL('./projects/files-and-projects/', import.meta.url).pathname,
])
const up = await page.evaluate(async b64 => {
  const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const form = new FormData()
  form.append('name', 'files-and-projects.zip')
  form.append('qqfile', new Blob([bytes]), 'files-and-projects.zip')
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
await page
  .getByRole('treeitem', { name: 'main.tex' })
  .waitFor({ timeout: 60000 })
await page.waitForTimeout(2000)
const projectName = await page
  .locator('meta[name="ol-projectName"]')
  .getAttribute('content')
const folderId = name =>
  page
    .locator(`[role=treeitem][aria-label="${name}"] .entity`)
    .first()
    .getAttribute('data-file-id')
const figuresUrl = `${base}/Project/${projectId}/folder/${await folderId('figures')}/download/zip`
const projectZipUrl = `${base}/Project/${projectId}/download/zip`

// ---- right-click figures, Download
await step('folder download from the menu', async () => {
  const figures = page.getByRole('treeitem', { name: 'figures' })
  await figures.locator('.entity').first().click({ button: 'right' })
  const menu = page.getByRole('menu')
  await menu.waitFor()
  await shot(page, '1-folder-menu')
  const download = page.waitForEvent('download', { timeout: 60000 })
  await menu.getByRole('menuitem', { name: 'Download', exact: true }).click()
  const file = await download
  const saved = `${out}/${file.suggestedFilename()}`
  await file.saveAs(saved)
  const expectedName = `${safeName(projectName)}-figures.zip`
  check(
    'the ZIP is named <project>-figures.zip',
    file.suggestedFilename() === expectedName,
    `${file.suggestedFilename()} (expected ${expectedName})`
  )
  const names = zipNames(saved)
  check(
    'the ZIP holds exactly figures/a.png and figures/b.png',
    JSON.stringify(names) ===
      JSON.stringify(['figures/a.png', 'figures/b.png']),
    JSON.stringify(names)
  )
})

// ---- a folder named fig does not take figures/
await step('fig folder', async () => {
  const r = await page.request.get(
    `${base}/Project/${projectId}/folder/${await folderId('fig')}/download/zip`
  )
  const saved = `${out}/fig.zip`
  fs.writeFileSync(saved, await r.body())
  const names = r.status() === 200 ? zipNames(saved) : []
  check(
    'the ZIP of fig/ holds fig/x.png only, nothing from figures/',
    r.status() === 200 && JSON.stringify(names) === '["fig/x.png"]',
    `${r.status()} ${JSON.stringify(names)}`
  )
})

// ---- access: a signed-in non-member, then a read-only collaborator
const otherLogin = process.env.CHECK_OTHER_LOGIN
if (!otherLogin) {
  skip('a signed-in non-member gets 403', 'CHECK_OTHER_LOGIN not set')
  skip(
    'a read-only collaborator can download the folder',
    'CHECK_OTHER_LOGIN not set'
  )
} else {
  const otherCtx = await browser.newContext()
  const other = await otherCtx.newPage()
  await step('access', async () => {
    await signIn(
      other,
      otherLogin,
      process.env.CHECK_OTHER_PASSWORD || process.env.CHECK_PASSWORD
    )
    const folder = await other.request.get(figuresUrl, { maxRedirects: 0 })
    const whole = await other.request.get(projectZipUrl, { maxRedirects: 0 })
    check(
      'a signed-in non-member gets 403, as for the project ZIP',
      folder.status() === 403 && whole.status() === folder.status(),
      `folder ${folder.status()}, project ${whole.status()}`
    )

    const email = await other
      .locator('meta[name="ol-usersEmail"]')
      .getAttribute('content')
    const invite = await call(page, 'POST', `/project/${projectId}/invite`, {
      email,
      privileges: 'readOnly',
    })
    await other.goto(`${base}/project`)
    const notes = await call(other, 'GET', '/notifications')
    const notice = (notes.json || []).find(
      n => n.messageOpts?.projectId === projectId && n.messageOpts?.token
    )
    const accepted = notice
      ? await call(
          other,
          'POST',
          `/project/${projectId}/invite/token/${notice.messageOpts.token}/accept`,
          {}
        )
      : { status: 'no invite notification' }
    const r = await other.request.get(figuresUrl)
    const saved = `${out}/read-only-figures.zip`
    fs.writeFileSync(saved, await r.body())
    const names = r.status() === 200 ? zipNames(saved) : []
    check(
      'a read-only collaborator can download the folder',
      r.status() === 200 && names.length === 2,
      `invite ${invite.status}, accept ${accepted.status}, download ${r.status()} ${JSON.stringify(names)}`
    )
  })
  await otherCtx.close()
}

check(
  'no unexpected console errors',
  consoleErrors.filter(e => !/favicon|ERR_ABORTED/.test(e)).length === 0,
  consoleErrors.slice(0, 5).join(' | ')
)
fs.writeFileSync(
  `${out}/results.json`,
  JSON.stringify(
    { at: new Date().toISOString(), results, consoleErrors },
    null,
    2
  )
)
// leave nothing behind
await page.evaluate(async id => {
  const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
  await fetch(`/project/${id}`, {
    method: 'DELETE',
    headers: { 'X-Csrf-Token': csrf },
  })
}, projectId)
await browser.close()
console.log(
  results.filter(r => r.ok).length +
    ' of ' +
    results.filter(r => r.ok !== null).length +
    ' passed'
)
process.exitCode = results.every(r => r.ok !== false) ? 0 : 1
