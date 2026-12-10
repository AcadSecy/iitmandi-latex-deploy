#!/usr/bin/env node
// Makes local test accounts for the load test, as a site admin would from
// /admin/register, and gives each a random password. Writes the accounts
// file the load test reads (readable only by you).
//
//   LOAD_TEST_ADMIN_PASSWORD=... node create-accounts.mjs --url URL --admin EMAIL --count 50
//
// Running it again for the same accounts gives them new passwords. The app
// lets one address set only 6 passwords a minute, so 50 accounts take about
// ten minutes.

import fs from 'node:fs'
import readline from 'node:readline'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { Session } from './lib/session.mjs'
import { LoginGate, login } from './lib/user.mjs'

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    admin: { type: 'string' },
    count: { type: 'string', default: '10' },
    prefix: { type: 'string', default: 'loadtest' },
    domain: { type: 'string', default: 'loadtest.invalid' },
    out: { type: 'string', default: 'accounts.txt' },
  },
})

if (!values.url || !values.admin) {
  console.log(
    'usage: node create-accounts.mjs --url URL --admin ADMIN_EMAIL [--count 10] ' +
      '[--prefix loadtest] [--domain loadtest.invalid] [--out accounts.txt]\n' +
      'The admin password comes from LOAD_TEST_ADMIN_PASSWORD, or is asked for.'
  )
  process.exit(2)
}

function askHidden(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  })
  process.stdout.write(question)
  rl._writeToOutput = () => {} // do not echo the password
  return new Promise(resolve =>
    rl.question('', answer => {
      rl.close()
      process.stdout.write('\n')
      resolve(answer)
    })
  )
}

const count = Number(values.count)
if (!Number.isInteger(count) || count < 1)
  throw new Error('--count must be a whole number')
const password =
  process.env.LOAD_TEST_ADMIN_PASSWORD ||
  (await askHidden(`Password for ${values.admin}: `))

const session = new Session(values.url)
await login(session, { login: values.admin, password }, new LoginGate(1))

const passwordGate = new LoginGate(5)
const lines = [
  `# Load-test accounts made ${new Date().toISOString()} on ${new URL(values.url).origin}`,
]
const width = String(count).length < 2 ? 2 : String(count).length
for (let i = 1; i <= count; i++) {
  const email = `${values.prefix}${String(i).padStart(width, '0')}@${values.domain}`
  const registered = await session.postJSON('/admin/register', { email })
  if (registered.status !== 200 || !registered.data?.setNewPasswordUrl) {
    throw new Error(
      `registering ${email} answered ${registered.status}: ${JSON.stringify(registered.data).slice(0, 120)}`
    )
  }
  const token = new URL(registered.data.setNewPasswordUrl).searchParams.get(
    'token'
  )
  const newPassword = randomBytes(12).toString('base64url')
  let set
  for (let attempt = 1; attempt <= 3; attempt++) {
    await passwordGate.take()
    set = await session.postJSON('/user/password/set', {
      passwordResetToken: token,
      password: newPassword,
      email,
    })
    if (set.status !== 429) break
    await sleep(60_000)
  }
  if (set.status !== 200) {
    throw new Error(
      `setting the password of ${email} answered ${set.status}: ${JSON.stringify(set.data).slice(0, 120)}`
    )
  }
  lines.push(`${email} ${newPassword}`)
  console.log(`made ${email}`)
}
fs.writeFileSync(values.out, lines.join('\n') + '\n', { mode: 0o600 })
fs.chmodSync(values.out, 0o600)
console.log(`${count} accounts written to ${values.out}`)
