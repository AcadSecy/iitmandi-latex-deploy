import Bowser from 'bowser'
import Settings from '@overleaf/settings'
import Url from 'node:url'
import UrlHelper from '../Features/Helpers/UrlHelper.mjs'
import { z, parseReq } from './Validation.mjs'

const { getSafeRedirectPath, isTokenPath } = UrlHelper

function safeFromPath(value) {
  if (typeof value !== 'string') return undefined
  try {
    const safePath = getSafeRedirectPath(value)
    if (!safePath) return undefined
    const pathname = safePath.split(/[?#]/)[0]
    if (!pathname || pathname === '/' || isTokenPath(pathname)) {
      return undefined
    }
    return pathname
  } catch {
    return undefined
  }
}

// middleware schema is non-strict: it validates only the header this
// middleware consumes, applied globally to every route
const unsupportedBrowserMiddlewareSchema = z.object({
  headers: z.object({
    'user-agent': z.string().optional(),
  }),
})

const renderUnsupportedBrowserPageSchema = z.object({
  query: z.object({
    fromURL: z.string().optional(),
  }),
})

function unsupportedBrowserMiddleware(req, res, next) {
  if (!Settings.unsupportedBrowsers) return next()

  // Prevent redirect loop
  const path = req.path
  if (path === '/unsupported-browser') return next()

  const { headers } = parseReq(req, unsupportedBrowserMiddlewareSchema, {
    logOnly: true,
  })
  const userAgent = headers['user-agent']

  if (!userAgent) return next()

  const parser = Bowser.getParser(userAgent)

  // Allow bots through by only ignoring bots or unrecognised UA strings
  const isBot = parser.isPlatform('bot') || !parser.getBrowserName()
  if (isBot) return next()

  const isUnsupported = parser.satisfies(Settings.unsupportedBrowsers)
  if (isUnsupported) {
    const fromURL = safeFromPath(req.originalUrl)
    return res.redirect(
      Url.format({
        pathname: '/unsupported-browser',
        ...(fromURL ? { query: { fromURL } } : {}),
      })
    )
  }

  next()
}

function renderUnsupportedBrowserPage(req, res) {
  const { query } = parseReq(req, renderUnsupportedBrowserPageSchema, {
    logOnly: true,
  })
  const path = safeFromPath(query.fromURL)
  const fromURL = path ? Settings.siteUrl.replace(/\/$/, '') + path : undefined
  res.render('general/unsupported-browser', { fromURL })
}

export default {
  renderUnsupportedBrowserPage,
  unsupportedBrowserMiddleware,
}
