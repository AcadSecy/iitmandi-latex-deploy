// Register one disposable test user from stdin "email password".
// Run inside the disposable app container only; prints the email, never the password.
import crypto from 'node:crypto'
import UserRegistrationHandler from '/overleaf/services/web/app/src/Features/User/UserRegistrationHandler.mjs'

let input = ''
for await (const chunk of process.stdin) input += chunk
const handler = UserRegistrationHandler.promises || UserRegistrationHandler
for (const line of input.split('\n')) {
  const [email, password] = line.trim().split(/\s+/)
  if (!email) continue
  await handler.registerNewUser({ email, password, analyticsId: crypto.randomUUID() })
  console.log(`registered ${email}`)
}
process.exit(0)
