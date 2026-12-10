// One simulated person's browser: their cookies, the CSRF token the pages
// give out, and the JSON requests the editor makes.

const REDIRECTS = new Set([301, 302, 303, 307, 308])

export class Session {
  constructor(baseUrl, { timeoutMs = 60_000 } = {}) {
    this.base = new URL(baseUrl)
    this.cookies = new Map()
    this.csrf = null
    this.timeoutMs = timeoutMs
  }

  cookieHeader() {
    return [...this.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join('; ')
  }

  storeCookies(response) {
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0]
      const eq = pair.indexOf('=')
      if (eq <= 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      const expired =
        value === '' ||
        /;\s*max-age=0/i.test(line) ||
        /;\s*expires=Thu, 01 Jan 1970/i.test(line)
      if (expired) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
  }

  async request(path, { method = 'GET', json, timeoutMs } = {}) {
    const headers = { Accept: 'application/json, text/html;q=0.9' }
    if (this.cookies.size) headers.Cookie = this.cookieHeader()
    if (method !== 'GET' && this.csrf) headers['X-Csrf-Token'] = this.csrf
    let body
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(json)
    }
    const response = await fetch(new URL(path, this.base), {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs ?? this.timeoutMs),
    })
    this.storeCookies(response)
    return response
  }

  // GET, following redirects by hand so that cookies set on the way are kept.
  async get(path, options) {
    let response = await this.request(path, options)
    for (let hops = 0; REDIRECTS.has(response.status) && hops < 5; hops++) {
      await response.arrayBuffer()
      response = await this.request(response.headers.get('location'), options)
    }
    return response
  }

  // An HTML page; keeps the CSRF token it carries for later POSTs.
  async page(path) {
    const response = await this.get(path)
    const html = await response.text()
    const token = meta(html, 'ol-csrfToken')
    if (token) this.csrf = token
    return { status: response.status, html }
  }

  async postJSON(path, json = {}, options = {}) {
    const response = await this.request(path, {
      method: 'POST',
      json,
      ...options,
    })
    const text = await response.text()
    let data = text
    try {
      data = JSON.parse(text)
    } catch {}
    return { status: response.status, data, headers: response.headers }
  }
}

export function meta(html, name) {
  const tag = html.match(new RegExp(`<meta[^>]*name="${name}"[^>]*>`))
  const content = tag?.[0].match(/content="([^"]*)"/)
  return content ? decodeEntities(content[1]) : null
}

export function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

// Accounts file: one account per line, the login, then whitespace, then the
// password (which may itself contain spaces). Blank lines and # comments are
// skipped.
export function parseAccounts(text) {
  const accounts = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const match = line.match(/^(\S+)\s+(.+)$/)
    if (!match)
      throw new Error(`accounts file: "${line.split(/\s/)[0]}" has no password`)
    accounts.push({ login: match[1], password: match[2] })
  }
  return accounts
}
