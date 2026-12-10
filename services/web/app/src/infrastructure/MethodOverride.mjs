// The Institute proxy in front of the public address answers PUT and DELETE
// with its own 403 page, so they never reach the app. With METHOD_OVERRIDE=true
// the browser sends them as POST with the method in the `_method` query
// parameter (putJSON and deleteJSON in frontend/js/infrastructure/fetch-json.ts),
// and this restores the method before the routers run.
//
// Only POST is rewritten, and only to PUT or DELETE. The CSRF check, the
// login and every permission check then see the restored method, so a request
// gets through exactly when the same PUT or DELETE would.

const METHODS = new Set(['PUT', 'DELETE'])

function withoutMethodParameter(url) {
  const start = url.indexOf('?')
  if (start === -1) {
    return url
  }
  const kept = url
    .slice(start + 1)
    .split('&')
    .filter(pair => pair !== '_method' && !pair.startsWith('_method='))
    .join('&')
  return url.slice(0, start) + (kept ? '?' + kept : '')
}

export default function methodOverride(req, res, next) {
  const requested = req.query?._method
  if (req.method !== 'POST' || typeof requested !== 'string') {
    return next()
  }
  const method = requested.toUpperCase()
  if (!METHODS.has(method)) {
    return next()
  }
  req.originalMethod = req.method
  req.method = method
  // Handlers and request validation see the query without `_method`
  delete req.query._method
  req.url = withoutMethodParameter(req.url)
  next()
}

export { withoutMethodParameter }
