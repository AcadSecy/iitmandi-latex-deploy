import Path from 'node:path'
import Settings from '@overleaf/settings'
import { expressify } from '@overleaf/promise-utils'
import SourceCode from '../../../source-code/app/src/SourceCode.mjs'
import EmailHelper from '../../../../app/src/Features/Helpers/EmailHelper.mjs'

// "Report a problem": the student writes what went wrong and can leave out the
// link to the page they were on. Their email app then opens a message to the
// admin address (OVERLEAF_ADMIN_EMAIL) with that, the version of the platform
// and their browser filled in, which they can still change before sending.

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
const MAX_MESSAGE_LENGTH = 1000

// What the student typed: line breaks are kept, other control characters are not
function cleanMessage(message) {
  return typeof message === 'string'
    ? message
        .slice(0, 2 * MAX_MESSAGE_LENGTH) // a line break may arrive as CRLF
        .split(/\r\n|\r|\n/)
        .map(line => line.replace(CONTROL_CHARS, ' '))
        .join('\n')
        .trim()
        .slice(0, MAX_MESSAGE_LENGTH)
    : ''
}

// RFC 6068: line breaks in a mailto body are CRLF
function mailtoLink(email, details, message = '') {
  const body = [
    ...(message || 'What went wrong, and what were you doing when it happened?').split(
      '\n'
    ),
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

// Hindi and other scripts take up to nine times as much room in a link, so a
// message can still be too long. It is then cut, with "..." to show where.
function fittedMailtoLink(email, details, message) {
  const link = mailtoLink(email, details, message)
  if (link.length <= MAX_MAILTO_LENGTH) return link

  const chars = Array.from(message)
  const cutLink = length =>
    mailtoLink(
      email,
      details,
      length ? chars.slice(0, length).join('') + '...' : ''
    )
  let fits = 0
  let tooLong = chars.length
  while (tooLong - fits > 1) {
    const middle = Math.floor((fits + tooLong) / 2)
    if (cutLink(middle).length <= MAX_MAILTO_LENGTH) fits = middle
    else tooLong = middle
  }
  return cutLink(fits)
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

// Open to logged-out users: someone who cannot log in needs it most
async function showReport(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const page = cleanPage(
    typeof req.query.page === 'string'
      ? req.query.page
      : refererPath(req.headers.referer)
  )
  const email = supportAddress()
  res.render(Path.resolve(import.meta.dirname, '../views/report-problem'), {
    page,
    email,
    details: await reportDetails(req, page, email),
    maxMessageLength: MAX_MESSAGE_LENGTH,
  })
}

async function sendReport(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const email = supportAddress()
  if (!email) {
    res.status(503)
    return showReport(req, res)
  }
  const fields = req.method === 'POST' ? req.body : req.query
  // Fitted with the page in, as the form was, then the page is left out if the
  // student unticked it
  const details = await reportDetails(req, cleanPage(fields.page), email)
  if (!fields.include_page) details.page = ''
  res.redirect(
    fittedMailtoLink(email, details, cleanMessage(req.body?.message))
  )
}

export default {
  showReport: expressify(showReport),
  sendReport: expressify(sendReport),
}
