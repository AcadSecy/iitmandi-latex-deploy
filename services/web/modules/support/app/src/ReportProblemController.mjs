import Path from 'node:path'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import { expressify } from '@overleaf/promise-utils'
import SourceCode from '../../../source-code/app/src/SourceCode.mjs'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import EmailHandler from '../../../../app/src/Features/Email/EmailHandler.mjs'
import EmailHelper from '../../../../app/src/Features/Helpers/EmailHelper.mjs'
import { parseReq, z } from '../../../../app/src/infrastructure/Validation.mjs'

// "Report a problem" shows the student what the report will hold: the page
// they were on, the version of the platform and their browser. They can leave
// the page out, write their message and send it: the platform mails it to the
// admin address (OVERLEAF_ADMIN_EMAIL). An installation that cannot send mail
// opens the student's own email app instead, with the details filled in.

const MAX_MESSAGE_LENGTH = 5000

// Control characters, including tabs, and the Unicode line separators
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g

// Values come from the browser: one line, limited length
function cleanText(text, max) {
  return typeof text === 'string'
    ? text.replace(CONTROL_CHARS, ' ').trim().slice(0, max)
    : ''
}

// Only the path of a page on this site is kept. Query strings and fragments
// can carry tokens (password resets), so they never leave the platform.
function cleanPage(page) {
  if (
    typeof page !== 'string' ||
    !page.startsWith('/') ||
    page.startsWith('//')
  ) {
    return ''
  }
  return cleanText(page.split(/[?#]/)[0], 200)
}

function supportAddress() {
  const address = EmailHelper.parseEmail(Settings.adminEmail)
  return address === 'placeholder@example.com' ? null : address
}

// Without these settings the mailer only logs what it would have sent
function canSendMail() {
  return Boolean(Settings.email?.parameters)
}

// The page a footer or error-page link was clicked on, if it is on this site.
// Links that know their page pass ?page= instead.
function refererPath(referer) {
  try {
    const url = new URL(referer)
    return url.origin === new URL(Settings.siteUrl).origin ? url.pathname : ''
  } catch {
    return ''
  }
}

// Mail clients and phones refuse very long links
const MAX_MAILTO_LENGTH = 1900

// RFC 6068: line breaks in a mailto body are CRLF
function mailtoLink(email, details) {
  const body = [
    'What went wrong, and what were you doing when it happened?',
    '',
    '',
    '---',
    ...(details.page ? [`page: ${details.page}`] : []),
    `version: ${details.version}`,
    `browser: ${details.browser}`,
  ].join('\r\n')
  const query = new URLSearchParams({
    subject: `${Settings.appName}: problem report`,
    body,
  })
  // mail clients read "+" literally, so spaces must be %20
  return `mailto:${encodeURIComponent(email).replace('%40', '@')}?${query.toString().replace(/\+/g, '%20')}`
}

// Shared by the preview and the email, so the student sends what they saw. A
// browser string that would make the link too long is replaced by 'unknown'
// here, so the preview shows the same.
async function reportDetails(req, page, email) {
  // a report without the version is still worth sending
  const archive = await SourceCode.getArchive().catch(() => null)
  const details = {
    page: page ? Settings.siteUrl.replace(/\/$/, '') + page : '',
    version: archive ? archive.revision.slice(0, 12) : 'unknown',
    browser: cleanText(req.headers['user-agent'], 300) || 'unknown',
  }
  if (email && mailtoLink(email, details).length > MAX_MAILTO_LENGTH) {
    details.browser = 'unknown'
  }
  return details
}

// Open to logged-out users: someone who cannot log in needs it most
async function showReport(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const page = cleanPage(
    typeof req.query.page === 'string'
      ? req.query.page
      : refererPath(req.headers.referer)
  )
  const email = supportAddress()
  const sendsMail = Boolean(email) && canSendMail()
  res.render(Path.resolve(import.meta.dirname, '../views/report-problem'), {
    page,
    email,
    sendsMail,
    maxMessageLength: MAX_MESSAGE_LENGTH,
    reporter: SessionManager.getSessionUser(req.session)?.email,
    // only a mailto: link has a length to keep to
    details: await reportDetails(req, page, sendsMail ? null : email),
  })
}

const submitReportSchema = z.object({
  body: z.object({
    message: z.string(),
    email: z.string().optional(),
    page: z.string().optional(),
    include_page: z.string().optional(),
  }),
})

function refuse(res, status, text) {
  res.status(status).json({ message: { type: 'error', text } })
}

async function submitReport(req, res) {
  const { body } = parseReq(req, submitReportSchema)
  const to = supportAddress()
  if (!to || !canSendMail()) {
    return refuse(res, 503, 'Reports cannot be sent from here at the moment.')
  }
  const message = body.message.replace(/\r\n?/g, '\n').trim()
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return refuse(
      res,
      422,
      `Please write a message of up to ${MAX_MESSAGE_LENGTH} characters.`
    )
  }
  // Someone who is logged in reports as themselves, whatever the form says
  const user = SessionManager.getSessionUser(req.session)
  const reporter = user?.email || EmailHelper.parseEmail(body.email)
  if (!reporter) {
    return refuse(res, 422, 'Please enter a valid email address.')
  }
  const page = body.include_page ? cleanPage(body.page) : ''
  try {
    await EmailHandler.promises.sendEmail('problemReport', {
      to,
      replyTo: reporter,
      reporter,
      loggedIn: Boolean(user),
      message,
      details: await reportDetails(req, page, null),
    })
  } catch (err) {
    logger.error({ err, userId: user?._id }, 'could not send a problem report')
    return refuse(
      res,
      500,
      `Your report could not be sent. Please try again, or write to ${to}.`
    )
  }
  res.json({})
}

async function sendReport(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const email = supportAddress()
  if (!email) {
    res.status(503)
    return showReport(req, res)
  }
  // Fitted with the page in, as the preview was, then the page is left out if
  // the student unticked it
  const details = await reportDetails(req, cleanPage(req.query.page), email)
  if (!req.query.include_page) details.page = ''
  res.redirect(mailtoLink(email, details))
}

export default {
  showReport: expressify(showReport),
  sendReport: expressify(sendReport),
  submitReport: expressify(submitReport),
}
