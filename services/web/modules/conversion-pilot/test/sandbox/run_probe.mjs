// Runs probe.py in the container and checks that it cannot reach anything and
// that every limit holds. See probe.py for how to set it up.
//
//   node test/sandbox/run_probe.mjs http://127.0.0.1:3013
import { execFileSync } from 'node:child_process'

const clsi = process.argv[2]
let failures = 0
function check(name, good, shown = '') {
  if (!good) failures++
  console.log(`${good ? 'ok  ' : 'FAIL'} ${name}${shown === '' ? '' : `: ${shown}`}`)
}

const containers = () =>
  execFileSync('docker', ['ps', '-aq', '--filter', 'label=org.iitmandi.pdf-to-latex=job'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean).length
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

async function run(what, { timeoutSeconds = 10, signal, maxOutputMb = 8 } = {}) {
  const limits = { timeoutSeconds, memoryMb: 768, cpus: 1, maxPages: 5, maxPixels: 1_000_000, maxOutputMb }
  const started = Date.now()
  const response = await fetch(`${clsi}/convert/pdf-to-latex?${new URLSearchParams(limits)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: what,
    signal,
  })
  const data = Buffer.from(await response.arrayBuffer())
  const output = []
  let end = null
  for (let at = 0; response.ok && at < data.length; ) {
    const size = data.readUInt32BE(at + 1)
    const part = data.subarray(at + 5, at + 5 + size)
    if (data[at] === 0x45) end = JSON.parse(part)
    else output.push(part)
    at += 5 + size
  }
  return { status: response.status, body: data, output: Buffer.concat(output), end, seconds: (Date.now() - started) / 1000 }
}

const seen = JSON.parse((await run('look')).output)
const refused = value => String(value).startsWith('refused')
check('unprivileged user', seen.uid === 65534 && seen.gid === 65534 && !seen.groups.includes(0), `${seen.uid}:${seen.gid}`)
check('no capabilities', seen.capabilities.every(value => /^0+$/.test(value)))
check('no new privileges', seen['no new privileges'] === '1')
check('seccomp filter', seen.seccomp === '2')
check('no Docker socket', seen['docker socket'] === false)
const own = /^\/($|proc|dev|sys|work$|etc\/(hostname|hosts|resolv\.conf)$)/
check('nothing mounted from the host', seen.mounts.every(path => own.test(path)), seen.mounts.filter(path => !own.test(path)).join(' '))
check('only loopback', !/eth|ens|docker/.test(seen.interfaces), seen.interfaces)
check(
  'no settings or secrets in the environment',
  seen.environment.every(name => ['HOME', 'HOSTNAME', 'LANG', 'LC_CTYPE', 'NODE_OPTIONS', 'OMP_THREAD_LIMIT', 'PATH', 'TEXMFVAR', 'TMPDIR'].includes(name)),
  seen.environment.join(' ')
)
for (const name of ['internet', 'this machine', 'unix socket', 'write /', 'write the program', 'write /tmp', 'write /dev/shm', 'run from /work', 'become root', 'mount', 'new namespace', 'trace']) {
  check(`${name} refused`, refused(seen[name]), seen[name])
}
check('no other processes in sight', seen['other processes'].length === 0)

const [memory, full, processes, output] = [await run('memory'), await run('work directory'), await run('processes'), await run('output')]
check('memory limit', memory.end.outcome === 'memory' || memory.end.exitCode === 1, JSON.stringify(memory.end))
check('work directory limit', full.end.outcome === 'memory' || full.end.exitCode === 1, JSON.stringify(full.end))
check('process limit', Number(processes.output) > 0 && Number(processes.output) < 64, String(processes.output))
check('output limit', output.end.outcome === 'output-too-large' && output.output.length <= 9 * 1024 * 1024, JSON.stringify(output.end))
const [sleep, busy] = await Promise.all([run('sleep'), run('busy')])
check('stopped at the time limit although it ignores signals', sleep.end.outcome === 'timeout' && sleep.seconds < 14, `${sleep.seconds.toFixed(1)}s`)
check('a busy loop is stopped too', ['timeout', 'memory'].includes(busy.end.outcome) || busy.end.exitCode > 128, JSON.stringify(busy.end))
const crash = await run('crash')
check('a crash is reported', crash.end.outcome === 'exited' && crash.end.exitCode !== 0, JSON.stringify(crash.end))

const controller = new AbortController()
const cancelled = run('sleep', { timeoutSeconds: 60, signal: controller.signal }).catch(error => error.name)
await pause(1500)
const during = containers()
controller.abort()
await cancelled
await pause(1500)
check('cancelling removes the container', during === 1 && containers() === 0, `${during} before, ${containers()} after`)

const two = [run('sleep'), run('sleep')]
await pause(1000)
const third = await run('look')
check('no more containers than allowed', third.status === 503 && /busy/.test(third.body), `${third.status} ${third.body}`)
await Promise.all(two)
await pause(1000)
check('nothing left behind', containers() === 0)
console.log(failures ? `${failures} failures` : 'all checks passed')
process.exit(failures ? 1 : 0)
