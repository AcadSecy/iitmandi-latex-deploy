import Settings from '@overleaf/settings'
import { URL } from 'node:url'

const PROTO = new URL(Settings.siteUrl).protocol

function getCanonicalURL(req, url) {
  const origin = `${PROTO}//${req.headers.host}`
  url = new URL(url || req.originalUrl, origin)
  if (url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '')
  }
  url.search = ''
  url.hash = ''
  return url.href
}

function getSafeRedirectPath(value) {
  const baseURL = Settings.siteUrl // base URL is required to construct URL from path
  const url = new URL(value, baseURL)
  let safePath = `${url.pathname}${url.search}${url.hash}`.replace(/^\/+/, '/')
  if (safePath === '/') {
    safePath = undefined
  }
  return safePath
}

function getSafeAdminDomainRedirect(path) {
  return Settings.adminUrl + (getSafeRedirectPath(path) || '/')
}

// Share and invite routes carry bearer tokens in the pathname itself. Keep in
// sync with modules/support/frontend/js/components/report-problem-modal.tsx.
const TOKEN_PATHS = [
  /^\/read\/.+/i,
  /^\/[0-9]+[a-z]{6,}(?:\/|$)/i,
  /^\/project\/[^/]+\/invite\/token(?:\/|$)/i,
  /^\/subscription\/invites\/[^/]+/i,
]

function resolvePath(path) {
  const normalized = path.replace(/[\\/]+/g, '/')
  try {
    return new URL(normalized, 'https://example.invalid').pathname
  } catch {
    return normalized
  }
}

function isTokenPath(path) {
  if (typeof path !== 'string') return false
  const normalized = path.replace(/[\\/]+/g, '/')
  let decoded = normalized
  try {
    decoded = decodeURIComponent(normalized).replace(/[\\/]+/g, '/')
  } catch {
    // keep the normalized raw path when percent-encoding is malformed
  }
  const candidates = [
    normalized,
    resolvePath(normalized),
    decoded,
    resolvePath(decoded),
  ]
  return candidates.some(candidate =>
    TOKEN_PATHS.some(re => re.test(candidate))
  )
}

export default {
  getCanonicalURL,
  getSafeRedirectPath,
  getSafeAdminDomainRedirect,
  isTokenPath,
  wrapUrlWithProxy(url) {
    // TODO: Consider what to do for Community and Enterprise edition?
    if (!Settings.apis.linkedUrlProxy.url) {
      throw new Error('no linked url proxy configured')
    }
    return `${Settings.apis.linkedUrlProxy.url}?url=${encodeURIComponent(url)}`
  },

  prependHttpIfNeeded(url) {
    if (!url.match('://')) {
      url = `http://${url}`
    }
    return url
  },
}
