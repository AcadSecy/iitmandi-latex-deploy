// Download for arXiv on a running server.
// usage: CHECK_PASSWORD=... node arxiv.mjs <base> <login> <outdir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')
const [base, login, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 } })
const page = await ctx.newPage()
await page.goto(base + '/login')
await page.fill('#email', login)
await page.fill('#password', process.env.CHECK_PASSWORD)
await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])
const csrf = await page.$eval('meta[name="ol-csrfToken"]', m => m.content)

// the test project, zipped from its folder next to this script
const zipProject = name =>
  execFileSync('python3', [
    '-I',
    '-c',
    'import io,os,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nfor r,_,fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p=os.path.join(r,f)\n    z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
    new URL(`./projects/${name}/`, import.meta.url).pathname,
  ])
const zip = zipProject('arxiv-project')
const projectId = await page.evaluate(
  async ([b64, token]) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const form = new FormData()
    form.append('name', 'arxiv-project.zip')
    form.append('qqfile', new Blob([bytes]), 'arxiv-project.zip')
    const r = await fetch('/project/new/upload', {
      method: 'POST',
      headers: { 'X-Csrf-Token': token },
      body: form,
    })
    return (await r.json()).project_id
  },
  [zip.toString('base64'), csrf]
)
console.log('project', projectId)

const compile = await page.evaluate(
  async ([id, token]) => {
    const r = await fetch(`/project/${id}/compile?auto_compile=false`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': token },
      body: JSON.stringify({ check: 'silent', draft: false, incrementalCompilesEnabled: true }),
    })
    return r.json()
  },
  [projectId, csrf]
)
const bbl = (compile.outputFiles || []).find(f => f.path === 'output.bbl')
check('the compile made a .bbl', compile.status === 'success' && !!bbl, compile.status)

// fetch a download into a file and list it
const fetchZip = async (query, name) => {
  const res = await page.evaluate(
    async ([id, q]) => {
      const r = await fetch(`/project/${id}/download/arxiv${q}`)
      const buf = new Uint8Array(await r.arrayBuffer())
      let s = ''
      for (const b of buf) s += String.fromCharCode(b)
      return {
        status: r.status,
        type: r.headers.get('content-type'),
        disposition: r.headers.get('content-disposition'),
        b64: btoa(s),
      }
    },
    [projectId, query]
  )
  const file = `${out}/${name}`
  fs.writeFileSync(file, Buffer.from(res.b64, 'base64'))
  return { ...res, file }
}
const zipEntries = file =>
  JSON.parse(
    execFileSync('python3', [
      '-I',
      '-c',
      'import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({n:z.read(n).decode("utf-8","replace") for n in z.namelist()}))',
      file,
    ]).toString()
  )

const params = new URLSearchParams({ buildId: bbl.build })
const server = new URL(bbl.url, base).searchParams.get('clsiserverid')
if (server) params.set('clsiserverid', server)
const withBbl = await fetchZip(`?${params}`, 'with-bbl.zip')
check('download with the build is a ZIP', withBbl.status === 200 && /zip/.test(withBbl.type), `${withBbl.status} ${withBbl.disposition}`)
const entries = zipEntries(withBbl.file)
const names = Object.keys(entries).sort()
check(
  'ZIP has the sources and the .bbl named after the main file',
  JSON.stringify(names) ===
    JSON.stringify(['figs/plot.txt', 'paper/body.tex', 'paper/main.bbl', 'paper/main.tex', 'refs.bib']),
  JSON.stringify(names)
)
check(
  'the .bbl is the compiled one, not the uploaded copy',
  /\\begin\{thebibliography\}/.test(entries['paper/main.bbl'] ?? '') && /Newton/.test(entries['paper/main.bbl'] ?? ''),
  JSON.stringify((entries['paper/main.bbl'] ?? '').slice(0, 80))
)
check('stale .aux and .log stay out', !names.includes('paper/main.aux') && !names.includes('paper/main.log'))

const sourcesOnly = await fetchZip('', 'sources-only.zip')
const sourceNames = Object.keys(zipEntries(sourcesOnly.file)).sort()
check(
  'without a build, the ZIP has the sources only',
  sourcesOnly.status === 200 &&
    JSON.stringify(sourceNames) ===
      JSON.stringify(['figs/plot.txt', 'paper/body.tex', 'paper/main.tex', 'refs.bib']),
  JSON.stringify(sourceNames)
)

const gone = await page.evaluate(async id => {
  const r = await fetch(`/project/${id}/download/arxiv?buildId=18c1d2e3f4a-0123456789abcdef`)
  return { status: r.status, text: await r.text() }
}, projectId)
check('an expired build gets 409 and a message', gone.status === 409 && /Recompile the project/.test(gone.text), `${gone.status} ${gone.text.slice(0, 60)}`)

const bad = await page.evaluate(async id => {
  const r = await fetch(`/project/${id}/download/arxiv?buildId=..%2F..%2Fetc`)
  return r.status
}, projectId)
check('a build id that is not one is refused', bad === 400, String(bad))

const anon = await browser.newContext()
const anonRes = await anon.request.get(`${base}/project/${projectId}/download/arxiv`, { maxRedirects: 0 })
check('a signed-out request gets no ZIP', anonRes.status() !== 200, String(anonRes.status()))

fs.writeFileSync(`${out}/project-id`, projectId)
fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2))
const failed = results.filter(r => !r.ok).length
console.log(`${results.length - failed}/${results.length} checks passed`)
await browser.close()
process.exit(failed ? 1 : 0)
