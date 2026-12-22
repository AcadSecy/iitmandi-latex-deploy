// A stand-in for Google sign-in (OpenID Connect) on plain HTTP:
//
//   GET  /o/oauth2/v2/auth   authorization: sends the browser back with a code
//   POST /token              one code for one access token and id token
//   GET  /v1/userinfo        the claims behind an access token
//
// and for the test:
//
//   PUT  /control/next    who signs in next, and what goes wrong (see below)
//   GET  /control/issued  every code and token made, and refused token requests
//   GET  /health
//
// It checks client_id, the client secret (in the body or as Basic),
// redirect_uri and that a code is used once. It writes no log.
import crypto from 'node:crypto'
import http from 'node:http'

const {
  OVERLEAF_OIDC_ISSUER: ISSUER,
  OVERLEAF_OIDC_CLIENT_ID: CLIENT_ID,
  OVERLEAF_OIDC_CLIENT_SECRET: CLIENT_SECRET,
  REDIRECT_URI,
  HOST = '0.0.0.0',
  PORT = '80',
} = process.env
for (const [name, value] of Object.entries({ ISSUER, CLIENT_ID, CLIENT_SECRET, REDIRECT_URI })) {
  if (!value) throw new Error(`${name} is not set`)
}

// As Google names the granted scopes: with https addresses
const GRANTED_SCOPE =
  'email profile openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile'
const RESPONSE_TYPES = ['code', 'code id_token']
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })

// What the next authorizations answer with, until it is set again:
//   claims    the person: sub, email, email_verified, given_name, ...
//   idToken   claims to change in the id token only (iss, aud, nonce, ...)
//   userInfo  claims to change in the userinfo answer only
//   deny      true: the person cancels
//   token     ok | error (HTTP 500) | reset (drops the connection) |
//             hang (never answers) | no-id-token
let next = { claims: {} }

const codes = new Map()
const accessTokens = new Map()
const issued = { codes: [], tokens: [], tokenRefusals: [] }

const random = () => crypto.randomBytes(24).toString('base64url')
const base64url = value => Buffer.from(JSON.stringify(value)).toString('base64url')

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  let body = ''
  for await (const chunk of req) body += chunk
  return body
}

function idToken(claims) {
  const payload = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url(claims)}`
  return `${payload}.${crypto.sign('sha256', Buffer.from(payload), privateKey).toString('base64url')}`
}

function authorize(res, query) {
  const problem = [
    [query.get('client_id') !== CLIENT_ID, 'unknown client_id'],
    [query.get('redirect_uri') !== REDIRECT_URI, 'redirect_uri_mismatch'],
    [!RESPONSE_TYPES.includes(query.get('response_type')), 'unsupported response_type'],
    [query.get('response_type') !== 'code' && !query.get('nonce'), 'id_token without nonce'],
    [!(query.get('scope') || '').split(' ').includes('openid'), 'scope without openid'],
  ].find(([bad]) => bad)
  // As Google does, show the error here instead of sending the browser back
  if (problem) return send(res, 400, { error: problem[1] })

  const answer = new URLSearchParams({ state: query.get('state') || '', iss: ISSUER })
  const hybrid = query.get('response_type') === 'code id_token'
  if (next.deny) {
    answer.set('error', 'access_denied')
  } else {
    // Google's codes start with "4/", which is encoded in a URL. Only the
    // part after it is recorded, so a log search finds it in either form.
    const secret = random()
    codes.set(`4/${secret}`, { ...next, nonce: query.get('nonce'), used: false })
    issued.codes.push(secret)
    answer.set('code', `4/${secret}`)
    answer.set('scope', GRANTED_SCOPE)
    answer.set('authuser', '0')
    answer.set('prompt', 'none')
    if (hybrid) {
      const now = Math.floor(Date.now() / 1000)
      const token = idToken({
        iss: ISSUER,
        aud: CLIENT_ID,
        iat: now,
        exp: now + 3600,
        nonce: query.get('nonce'),
        ...next.claims,
      })
      issued.tokens.push(token)
      answer.set('id_token', token)
    }
  }
  // Google was seen to answer "code" in the query in spite of
  // response_mode=fragment, after its consent screen (23 Dec 2026)
  const separator = hybrid ? '#' : '?'
  res.writeHead(302, { Location: `${REDIRECT_URI}${separator}${answer}` })
  res.end()
}

function clientCredentials(req, form) {
  const [scheme, value] = (req.headers.authorization || '').split(' ')
  if (scheme !== 'Basic' || !value) return [form.get('client_id'), form.get('client_secret')]
  const pair = Buffer.from(value, 'base64').toString()
  const colon = pair.indexOf(':')
  return [pair.slice(0, colon), pair.slice(colon + 1)].map(decodeURIComponent)
}

async function token(req, res) {
  const form = new URLSearchParams(await readBody(req))
  const refuse = (status, error, reason) => {
    issued.tokenRefusals.push(reason)
    send(res, status, { error, error_description: reason })
  }
  const [id, secret] = clientCredentials(req, form)
  if (id !== CLIENT_ID) return refuse(401, 'invalid_client', 'unknown client_id')
  if (secret !== CLIENT_SECRET) return refuse(401, 'invalid_client', 'wrong client_secret')
  if (form.get('grant_type') !== 'authorization_code') {
    return refuse(400, 'unsupported_grant_type', 'wrong grant_type')
  }
  const grant = codes.get(form.get('code'))
  if (!grant) return refuse(400, 'invalid_grant', 'unknown code')
  if (grant.used) return refuse(400, 'invalid_grant', 'code already used')
  if (form.get('redirect_uri') !== REDIRECT_URI) {
    return refuse(400, 'redirect_uri_mismatch', 'wrong redirect_uri')
  }
  grant.used = true

  if (grant.token === 'error') return send(res, 500, { error: 'internal_failure' })
  if (grant.token === 'reset') return req.socket.destroy()
  if (grant.token === 'hang') return

  const now = Math.floor(Date.now() / 1000)
  const access = `ya29.${random()}`
  accessTokens.set(access, { ...grant.claims, ...grant.userInfo })
  issued.tokens.push(access)
  const answer = {
    access_token: access,
    expires_in: 3599,
    scope: GRANTED_SCOPE,
    token_type: 'Bearer',
  }
  if (grant.token !== 'no-id-token') {
    answer.id_token = idToken({
      iss: ISSUER,
      azp: CLIENT_ID,
      aud: CLIENT_ID,
      iat: now,
      exp: now + 3600,
      ...(grant.nonce && { nonce: grant.nonce }),
      ...grant.claims,
      ...grant.idToken,
    })
    issued.tokens.push(answer.id_token)
  }
  send(res, 200, answer)
}

function userInfo(req, res) {
  const claims = accessTokens.get((req.headers.authorization || '').replace(/^Bearer /, ''))
  if (!claims) return send(res, 401, { error: 'invalid_token' })
  send(res, 200, claims)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://provider')
  switch (`${req.method} ${url.pathname}`) {
    case 'GET /o/oauth2/v2/auth':
      return authorize(res, url.searchParams)
    case 'POST /token':
      return token(req, res)
    case 'GET /v1/userinfo':
      return userInfo(req, res)
    case 'PUT /control/next':
      next = { claims: {}, ...JSON.parse(await readBody(req)) }
      return send(res, 200, { ok: true })
    case 'GET /control/issued':
      return send(res, 200, issued)
    case 'GET /health':
      return send(res, 200, { ok: true })
    default:
      return send(res, 404, { error: 'not_found' })
  }
})
server.listen(Number(PORT), HOST)
process.on('SIGTERM', () => process.exit(0))
