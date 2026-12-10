#!/usr/bin/env node
// Simulates people writing in the editor at the same time: see README.md.

import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { parseAccounts } from './lib/session.mjs'
import { Recorder, markdown, timelineCsv } from './lib/stats.mjs'
import { LoginGate, SimulatedUser } from './lib/user.mjs'

const USAGE = `usage: node load-test.mjs --url URL --accounts FILE [options]

  --url URL              the app, for example http://172.19.17.79:8080
  --accounts FILE        one account per line: login, space, password
  --users N              how many people (default: one per account)
  --ramp SECONDS         start them evenly over this long (default 60)
  --duration SECONDS     then keep everyone working this long (default 300)
  --edit-every MS        type every this many ms, give or take 20% (default 2000)
  --chars N              characters per edit (default 6)
  --compile-every SECONDS  compile about this often (default 60)
  --no-pdf               do not download the PDF after a compile
  --logins-per-minute N  pace logins under the app's limit of 20 per address (default 15)
  --wait-timeout SECONDS give up on the waiting room after this long (default 600)
  --project NAME         each account's project, made if missing (default "Load test")
  --out DIR              where the report goes (default results/<time>)`

function number(value, name, { min = 0 } = {}) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < min)
    throw new Error(`--${name} must be a number of at least ${min}`)
  return n
}

function settingsFrom(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      accounts: { type: 'string' },
      users: { type: 'string' },
      ramp: { type: 'string', default: '60' },
      duration: { type: 'string', default: '300' },
      'edit-every': { type: 'string', default: '2000' },
      chars: { type: 'string', default: '6' },
      'compile-every': { type: 'string', default: '60' },
      'no-pdf': { type: 'boolean', default: false },
      'logins-per-minute': { type: 'string', default: '15' },
      'wait-timeout': { type: 'string', default: '600' },
      project: { type: 'string', default: 'Load test' },
      out: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help || !values.url || !values.accounts) {
    console.log(USAGE)
    process.exit(values.help ? 0 : 2)
  }
  const accounts = parseAccounts(fs.readFileSync(values.accounts, 'utf8'))
  const users = values.users
    ? number(values.users, 'users', { min: 1 })
    : accounts.length
  if (users > accounts.length) {
    throw new Error(
      `--users ${users} needs ${users} accounts; ${values.accounts} has ${accounts.length}`
    )
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return {
    accounts: accounts.slice(0, users),
    report: {
      url: new URL(values.url).origin,
      users,
      rampSeconds: number(values.ramp, 'ramp'),
      durationSeconds: number(values.duration, 'duration', { min: 1 }),
      editEveryMs: number(values['edit-every'], 'edit-every', { min: 100 }),
      charsPerEdit: number(values.chars, 'chars', { min: 1 }),
      compileEverySeconds: number(values['compile-every'], 'compile-every', {
        min: 5,
      }),
      fetchPdf: !values['no-pdf'],
      loginsPerMinute: number(
        values['logins-per-minute'],
        'logins-per-minute',
        { min: 1 }
      ),
      waitTimeoutMs:
        number(values['wait-timeout'], 'wait-timeout', { min: 10 }) * 1000,
      projectName: values.project,
    },
    out: values.out ?? path.join('results', stamp),
  }
}

async function main() {
  const {
    accounts,
    report: settings,
    out,
  } = settingsFrom(process.argv.slice(2))
  const recorder = new Recorder()
  const gate = new LoginGate(settings.loginsPerMinute)
  const stop = new AbortController()
  const stopAt =
    recorder.startedAt +
    (settings.rampSeconds + settings.durationSeconds) * 1000
  const log = line =>
    console.log(
      `[${Math.round((Date.now() - recorder.startedAt) / 1000)} s] ${line}`
    )

  process.on('SIGINT', () => {
    if (stop.signal.aborted) process.exit(130)
    log(
      'stopping: finishing what is in flight and writing the report (Ctrl+C again to quit now)'
    )
    stop.abort()
  })

  log(
    `${settings.users} users against ${settings.url}, ramp-up ${settings.rampSeconds} s, then ${settings.durationSeconds} s`
  )
  const progress = setInterval(() => {
    const t = recorder.timings
    const edits = t.get('edit applied')?.length ?? 0
    const compiles = t.get('compile')?.length ?? 0
    const errors = [...recorder.errors.values()].reduce(
      (sum, e) => sum + e.count,
      0
    )
    const g = recorder.gauges
    log(
      `editing ${g.editing}, waiting ${g.waiting}, compiling ${g.compiling} | edits ${edits}, compiles ${compiles}, errors ${errors}`
    )
  }, 10_000)

  const spacing =
    settings.users > 1 ? (settings.rampSeconds * 1000) / settings.users : 0
  const runs = accounts.map(async (account, i) => {
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, i * spacing)
        stop.signal.addEventListener(
          'abort',
          () => (clearTimeout(timer), reject(new Error('stopped'))),
          { once: true }
        )
      })
    } catch {
      return
    }
    const user = new SimulatedUser({
      account,
      settings,
      recorder,
      gate,
      stopAt,
      signal: stop.signal,
      log,
    })
    await user.run()
  })
  await Promise.all(runs)
  clearInterval(progress)

  const report = recorder.report(settings)
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, 'results.json'),
    JSON.stringify(report, null, 2) + '\n'
  )
  fs.writeFileSync(path.join(out, 'timeline.csv'), timelineCsv(report))
  const summary = markdown(report)
  fs.writeFileSync(path.join(out, 'summary.md'), summary)
  console.log('\n' + summary)
  log(`report written to ${out}/ (summary.md, results.json, timeline.csv)`)
}

main().catch(error => {
  console.error(error.message)
  process.exit(1)
})
