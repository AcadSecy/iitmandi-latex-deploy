// Check the mail relay with the settings the web app reads (issue #99).
//
// The transport is built from the same OVERLEAF_EMAIL_* variables, through the
// same server-ce/config/settings.js and nodemailer version, as the running app.
// Run it in a throwaway container of the deployed image, never inside the live
// container. It prints the relay host, sender, public site URL and the relay's
// reply. It never prints the recipient, the SMTP user or the password.
//
//   (no flag)  connect, EHLO, STARTTLS and log in if credentials are set;
//              no message is sent
//   --send     send exactly one plain-text message to SMTP_CHECK_TO
//
// Example, on the server, with the approved settings in a private file
// smtp.env (one KEY=value per line, no quotes):
//
//   IMAGE=$(docker inspect iitmandi-latex --format '{{.Config.Image}}')
//   SITE=$(docker inspect iitmandi-latex \
//     --format '{{range .Config.Env}}{{println .}}{{end}}' |
//     sed -n 's/^OVERLEAF_SITE_URL=//p')
//   docker run --rm --network bridge --cpus 1 --memory 512m \
//     --env-file smtp.env -e OVERLEAF_SITE_URL="$SITE" \
//     -e OVERLEAF_APP_NAME="IIT Mandi LaTeX" -e SMTP_CHECK_IMAGE="$IMAGE" \
//     -e SMTP_CHECK_TO=someone@iitmandi.ac.in \
//     -v "$PWD/smtp-check.mjs:/overleaf/services/web/smtp-check.mjs:ro" \
//     -w /overleaf/services/web --entrypoint node "$IMAGE" smtp-check.mjs --send

import crypto from 'node:crypto'
import Settings from '@overleaf/settings'
import nodemailer from 'nodemailer'

const send = process.argv.includes('--send')
const to = process.env.SMTP_CHECK_TO
const email = Settings.email
const parameters = email?.parameters || {}
const defaultPort = parameters.secure ? 465 : 587

const report = {
  utc: new Date().toISOString(),
  mode: send ? 'send one message' : 'verify only, nothing sent',
  image: process.env.SMTP_CHECK_IMAGE || 'not given',
  siteUrl: Settings.siteUrl,
  appName: Settings.appName,
  relay: `${parameters.host}:${parameters.port ?? defaultPort}`,
  implicitTls: Boolean(parameters.secure),
  ehloName: parameters.name || 'container hostname (SMTP name unset)',
  rejectUnauthorizedTls: parameters.tls?.rejectUnauthorized ?? true,
  smtpLogin: parameters.auth ? 'configured' : 'none (relay must accept by IP)',
  from: email?.fromAddress,
}

function hideRecipient(value) {
  const text = String(value ?? '')
  return to ? text.split(to).join('<recipient>') : text
}

function finish(fields, code) {
  console.log(JSON.stringify({ ...report, ...fields }, null, 2))
  process.exit(code)
}

if (!email || !parameters.host) {
  finish({ result: 'FAIL: set the sender address and the SMTP host' }, 2)
}
if (parameters.AWSAccessKeyID || email.driver === 'ses') {
  finish({ result: 'FAIL: settings select Amazon SES, not SMTP' }, 2)
}
if (send && !to) {
  finish({ result: 'FAIL: set SMTP_CHECK_TO to the test recipient' }, 2)
}

// The same option set EmailSender passes to nodemailer, minus its logger so
// that no SMTP transcript is printed.
const transport = nodemailer.createTransport({
  host: parameters.host,
  port: parameters.port,
  secure: parameters.secure,
  auth: parameters.auth,
  ignoreTLS: parameters.ignoreTLS,
  requireTLS: Boolean(
    parameters.auth && !parameters.secure && !parameters.ignoreTLS
  ),
  tls: parameters.tls,
  name: parameters.name,
  logger: false,
  connectionTimeout: 20000,
  greetingTimeout: 20000,
  socketTimeout: 30000,
})

try {
  if (!send) {
    await transport.verify()
    finish(
      {
        result: parameters.auth
          ? 'verify ok: connected and login accepted'
          : 'verify ok: connected, no login attempted',
      },
      0
    )
  }

  const tag = crypto.randomBytes(4).toString('hex')
  const subject = `${Settings.appName} mail check ${report.utc} ${tag}`
  const info = await transport.sendMail({
    from: email.fromAddress,
    to,
    subject,
    text: [
      `This is a one-off test message from the ${Settings.appName} release instance.`,
      '',
      `Site: ${Settings.siteUrl}`,
      `Sent: ${report.utc}`,
      `Image: ${report.image}`,
      `Check id: ${tag}`,
      '',
      'No action is needed.',
    ].join('\n'),
  })
  const delivered = info.accepted.length === 1 && info.rejected.length === 0
  finish(
    {
      subject,
      accepted: info.accepted.length,
      rejected: info.rejected.length,
      relayResponse: hideRecipient(info.response),
      messageId: info.messageId,
      result: delivered
        ? 'relay accepted the message'
        : 'FAIL: relay did not accept the recipient',
    },
    delivered ? 0 : 1
  )
} catch (error) {
  finish(
    {
      result: 'FAIL',
      code: error.code,
      responseCode: error.responseCode,
      command: error.command,
      message: hideRecipient(error.message).split('\n')[0],
    },
    1
  )
}
