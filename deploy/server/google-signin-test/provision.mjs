// Makes the local password accounts that run.sh lists on standard input, one
// per line: "EMAIL PASSWORD [admin] [secondary=EMAIL]". It registers them the
// way create-admin.sh does. Run in the app container from services/web:
//
//   node google-signin-test/provision.mjs < accounts.txt
//
// Prints the addresses it made, never the passwords.
import crypto from 'node:crypto'
import UserRegistrationHandler from '../app/src/Features/User/UserRegistrationHandler.mjs'
import UserUpdater from '../app/src/Features/User/UserUpdater.mjs'
import { db } from '../app/src/infrastructure/mongodb.mjs'

let input = ''
for await (const chunk of process.stdin) input += chunk

const register = UserRegistrationHandler.promises || UserRegistrationHandler
const updater = UserUpdater.promises || UserUpdater

for (const line of input.split('\n')) {
  if (!line.trim()) continue
  const [email, password, ...flags] = line.trim().split(/\s+/)
  const user = await register.registerNewUser({
    email,
    password,
    analyticsId: crypto.randomUUID(),
  })
  if (flags.includes('admin')) {
    await db.users.updateOne({ _id: user._id }, { $set: { isAdmin: true } })
  }
  for (const flag of flags) {
    if (!flag.startsWith('secondary=')) continue
    const secondary = flag.slice('secondary='.length)
    await updater.addEmailAddress(user._id, secondary, {}, {
      initiatorId: user._id,
      ipAddress: '127.0.0.1',
    })
    await updater.confirmEmail(user._id, secondary)
  }
  console.log(`made ${email}${flags.length ? ` (${flags.join(', ')})` : ''}`)
}
process.exit(0)
