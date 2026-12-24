// Converts every file of a directory through the real job manager, CLSI and
// Docker, and checks what is left behind. Not part of the unit tests: it needs
// a running CLSI with CONVERSION_PILOT_IMAGE set, and Docker.
//
//   python3 test/sandbox/make_files.py /tmp/files > /tmp/files.tsv
//   node test/sandbox/run_files.mjs http://127.0.0.1:3013 /tmp/files /tmp/out [/tmp/files.tsv]
//
// Never point it at a CLSI that people are using.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import {
  ConversionError,
  ConversionJobManager,
} from '../../app/src/ConversionJobManager.mjs'
import { readConversionPilotSettings } from '../../app/src/ConversionPilotSettings.mjs'
import { createSandboxClient } from '../../app/src/SandboxClient.mjs'

const [clsi, input, output, expected] = process.argv.slice(2)
const wanted = new Map(
  expected
    ? fs
        .readFileSync(expected, 'utf8')
        .trim()
        .split('\n')
        .map(line => line.split('\t'))
        .map(([outcome, name]) => [name, outcome])
    : []
)
const scratchRoot = fs.mkdtempSync(Path.join(os.tmpdir(), 'conversion-run-'))
const settings = readConversionPilotSettings({
  CONVERSION_PILOT_TIMEOUT_SECONDS: '60',
  ...process.env,
})
const jobs = new ConversionJobManager({
  settings,
  scratchRoot,
  appName: 'Test',
  convert: createSandboxClient(clsi),
})
await jobs.prepare()

let failures = 0
async function convert(name, user) {
  const upload = Path.join(scratchRoot, `upload-${user}`)
  fs.copyFileSync(Path.join(input, name), upload)
  const started = Date.now()
  let job
  try {
    for (;;) {
      try {
        job = await jobs.start({ userId: user, uploadPath: upload, fileName: name })
        break
      } catch (error) {
        if (!(error instanceof ConversionError)) throw error
        await new Promise(resolve => setTimeout(resolve, 500))
        fs.copyFileSync(Path.join(input, name), upload)
      }
    }
    await job.settled
  } catch (error) {
    console.log(`FAIL ${name}: ${error.stack}`)
    failures++
    return
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  const kept = fs.existsSync(job.dir ?? '/nonexistent')
  const problems = []
  if (kept !== (job.status === 'done')) problems.push('scratch directory')
  const outcome = wanted.get(name) ?? 'any'
  if (outcome !== 'any' && !outcome.split('-or-').includes(job.status)) problems.push(`expected ${outcome}`)
  if (['worker-error', 'sandbox-unavailable'].includes(job.failure)) problems.push('no clear reason')
  if (job.status === 'done') {
    const target = Path.join(output, name)
    fs.mkdirSync(target, { recursive: true })
    fs.writeFileSync(Path.join(target, 'main.tex'), job.draft)
    fs.copyFileSync(Path.join(input, name), Path.join(target, job.original))
    const without = job.pages.filter(page => job.kind === 'pdf' && !page.preview).length
    if (without) problems.push(`${without} pages without a preview`)
  }
  if (problems.length) failures++
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}: ${job.status} ${job.failure ?? ''} ${seconds}s ${problems.join(', ')}`)
  await jobs.cancel(user, job.id)
}

const names = fs.readdirSync(input).sort()
await Promise.all(
  Array.from({ length: settings.maxJobs }, async (_, index) => {
    while (names.length) await convert(names.shift(), `user-${index}`)
  })
)
await jobs.shutdown()
await new Promise(resolve => setTimeout(resolve, 1500))
const left = execFileSync('docker', ['ps', '-aq', '--filter', 'label=org.iitmandi.pdf-to-latex=job'], { encoding: 'utf8' }).trim()
const files = fs.readdirSync(scratchRoot)
if (left || files.length) {
  failures++
  console.log(`FAIL left behind: containers "${left}", files "${files}"`)
}
fs.rmdirSync(scratchRoot)
console.log(failures ? `${failures} failures` : 'all as expected, nothing left behind')
process.exit(failures ? 1 : 0)
