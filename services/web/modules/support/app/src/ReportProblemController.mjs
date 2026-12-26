import Path from 'node:path'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import { expressify } from '@overleaf/promise-utils'
import SourceCode from '../../../source-code/app/src/SourceCode.mjs'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import EmailHandler from '../../../../app/src/Features/Email/EmailHandler.mjs'
import EmailHelper from '../../../../app/src/Features/Helpers/EmailHelper.mjs'
import UrlHelper from '../../../../app/src/Features/Helpers/UrlHelper.mjs'
import { parseReq, z } from '../../../../app/src/infrastructure/Validation.mjs'

// "Report a problem": the student writes what went wrong and can leave out the
// link to the page they were on. The platform mails that, its version and their
// browser to the admin address (OVERLEAF_ADMIN_EMAIL). An installation that
// cannot send mail opens the student's own email app instead, with the same
// filled in.

// Control characters, including tabs, and the Unicode line separators
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g

// Values come from the browser: one line, limited length
function cleanText(text, max) {
  return typeof text === 'string'
    ? text.replace(CONTROL_CHARS, ' ').trim().slice(0, max)
    : ''
}

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, {
  granularity: 'grapheme',
})
const MIN_KEPT_GRAPHEMES = 40

// Only the path of a page on this site is kept. Query strings, fragments and
// share or invite token paths can carry secrets, so they never leave here.
function cleanPage(page) {
  if (
    typeof page !== 'string' ||
    !page.startsWith('/') ||
    page.startsWith('//') ||
    page.startsWith('/\\')
  ) {
    return ''
  }
  const path = cleanText(page.split(/[?#]/)[0], 200)
  return UrlHelper.isTokenPath(path) ? '' : path
}

function supportAddress() {
  const address = EmailHelper.parseEmail(Settings.adminEmail)
  return address === 'placeholder@example.com' ? null : address
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== ''
}

// Match EmailSender.mjs: without a host or SES credentials, the mailer either
// fails on localhost or only logs what it would have sent.
function canSendMail() {
  const parameters = Settings.email?.parameters
  if (!parameters || typeof parameters !== 'object') return false
  const hasSes =
    nonEmpty(parameters.AWSAccessKeyID) && nonEmpty(parameters.AWSSecretKey)
  if (Settings.email.driver === 'ses') {
    return hasSes
  }
  return nonEmpty(parameters.host) || hasSes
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
const MAX_MAILTO_MESSAGE_LENGTH = 1000
// What the platform mails itself can be longer
const MAX_MESSAGE_LENGTH = 5000

// What the student typed: line breaks are kept, other control characters are not
function cleanMessage(message) {
  return typeof message === 'string'
    ? message
        .split(/\r\n|\r|\n/)
        .map(line => line.replace(CONTROL_CHARS, ' '))
        .join('\n')
        .trim()
    : ''
}

// RFC 6068: line breaks in a mailto body are CRLF
function mailtoLink(email, details, message = '') {
  const body = [
    ...(
      message || 'What went wrong, and what were you doing when it happened?'
    ).split('\n'),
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

function longestPrefixLink(email, details, chars) {
  const cutLink = length =>
    mailtoLink(email, details, chars.slice(0, length).join('') + '...')
  let fits = 0
  let tooLong = chars.length
  while (tooLong - fits > 1) {
    const middle = Math.floor((fits + tooLong) / 2)
    if (cutLink(middle).length <= MAX_MAILTO_LENGTH) fits = middle
    else tooLong = middle
  }
  return { fits, link: cutLink(fits) }
}

// Hindi and other scripts take up to nine times as much room in a link, so a
// message can still be too long. Prefer keeping the whole message (shedding
// browser and page if needed); when it still must be cut, keep normal details
// unless they squeeze the message below MIN_KEPT_GRAPHEMES, and cut between
// grapheme clusters with "..." to show where.
function fittedMailtoLink(email, details, message) {
  if (!message) return mailtoLink(email, details, '')
  const link = mailtoLink(email, details, message)
  if (link.length <= MAX_MAILTO_LENGTH) return link

  const candidates = [details]
  const withoutBrowser =
    details.browser !== 'unknown' ? { ...details, browser: 'unknown' } : details
  if (withoutBrowser !== details) candidates.push(withoutBrowser)
  if (withoutBrowser.page) {
    candidates.push({ ...withoutBrowser, page: '' })
  }

  for (const candidate of candidates.slice(1)) {
    const shorter = mailtoLink(email, candidate, message)
    if (shorter.length <= MAX_MAILTO_LENGTH) return shorter
  }

  const chars = Array.from(
    GRAPHEME_SEGMENTER.segment(message),
    part => part.segment
  )
  let best
  for (const candidate of candidates) {
    best = longestPrefixLink(email, candidate, chars)
    if (best.fits >= MIN_KEPT_GRAPHEMES) return best.link
  }
  return best.link
}

// Shared by the page and the email, so the student sends the page link they saw.
// A browser string that would make the mail link too long is replaced by
// 'unknown'; a page link that still would is left out.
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
  if (email && mailtoLink(email, details).length > MAX_MAILTO_LENGTH) {
    details.page = ''
  }
  return details
}

function wantsHtml(req) {
  return req.accepts(['json', 'html']) === 'html'
}

async function renderReport(
  req,
  res,
  { page, email, sendsMail, reporter, status, sent, errorMessage, draft }
) {
  res.setHeader('Cache-Control', 'no-store')
  if (status) res.status(status)
  res.render(Path.resolve(import.meta.dirname, '../views/report-problem'), {
    page,
    email,
    sendsMail,
    maxMessageLength: sendsMail
      ? MAX_MESSAGE_LENGTH
      : MAX_MAILTO_MESSAGE_LENGTH,
    reporter,
    // only a mailto: link has a length to keep to
    details: await reportDetails(req, page, sendsMail ? null : email),
    ...(sent !== undefined ? { sent } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    ...(draft ? { draft } : {}),
  })
}

// Open to logged-out users: someone who cannot log in needs it most
async function showReport(req, res) {
  const page = cleanPage(
    typeof req.query.page === 'string'
      ? req.query.page
      : refererPath(req.headers.referer)
  )
  const email = supportAddress()
  const sendsMail = Boolean(email) && canSendMail()
  await renderReport(req, res, {
    page,
    email,
    sendsMail,
    reporter: SessionManager.getSessionUser(req.session)?.email,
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

async function sendRefusal(req, res, status, text, context) {
  if (!wantsHtml(req)) {
    return refuse(res, status, text)
  }
  await renderReport(req, res, {
    ...context,
    status,
    sent: false,
    errorMessage: text,
  })
}

async function submitReport(req, res) {
  const { body } = parseReq(req, submitReportSchema)
  const to = supportAddress()
  const sendsMail = Boolean(to) && canSendMail()
  const user = SessionManager.getSessionUser(req.session)
  const rawPage = cleanPage(body.page)
  const draft = {
    message: typeof body.message === 'string' ? body.message : '',
    email: typeof body.email === 'string' ? body.email : '',
    includePage: Boolean(body.include_page),
  }
  const htmlContext = {
    page: rawPage,
    email: to,
    sendsMail,
    reporter: user?.email,
    draft,
  }
  if (!to || !sendsMail) {
    return sendRefusal(
      req,
      res,
      503,
      to
        ? `Reports cannot be sent from here at the moment. Please write to ${to}.`
        : 'Reports cannot be sent from here at the moment.',
      htmlContext
    )
  }
  const message = cleanMessage(body.message)
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return sendRefusal(
      req,
      res,
      422,
      `Please write a message of up to ${MAX_MESSAGE_LENGTH} characters.`,
      htmlContext
    )
  }
  // Someone who is logged in reports as themselves, whatever the form says
  const reporter = user?.email || EmailHelper.parseEmail(body.email)
  if (!reporter) {
    const text =
      body.email === undefined
        ? `We could not send this without a reply address. If you were signed in, reload the page and try again, or write to ${to}.`
        : 'Please enter a valid email address.'
    return sendRefusal(req, res, 422, text, htmlContext)
  }
  const page = body.include_page ? rawPage : ''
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
    return sendRefusal(
      req,
      res,
      500,
      `Your report could not be sent. Please try again, or write to ${to}.`,
      htmlContext
    )
  }
  if (wantsHtml(req)) {
    return renderReport(req, res, {
      page: rawPage,
      email: to,
      sendsMail,
      reporter: user?.email,
      status: 200,
      sent: true,
    })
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
  const fields = (req.method === 'POST' ? req.body : req.query) || {}
  // Fitted with the page in, as the form was, then the page is left out if the
  // student unticked it
  const details = await reportDetails(req, cleanPage(fields.page), email)
  if (!fields.include_page) details.page = ''
  res.redirect(
    fittedMailtoLink(
      email,
      details,
      Array.from(
        cleanMessage(req.body?.message).slice(0, MAX_MAILTO_MESSAGE_LENGTH * 2)
      )
        .slice(0, MAX_MAILTO_MESSAGE_LENGTH)
        .join('')
    )
  )
}

export default {
  showReport: expressify(showReport),
  sendReport: expressify(sendReport),
  submitReport: expressify(submitReport),
}
