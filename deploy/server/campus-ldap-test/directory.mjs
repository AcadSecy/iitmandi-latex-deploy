// A synthetic campus directory for run.sh. It answers LDAPS on port 636 with a
// certificate from the test CA, holds only the entries the test puts in it, and
// can be told to fail the way a real directory does. Port 8080 (reachable only
// on the test network) controls it:
//
//   PUT    /mode           {"mode": "up"}            see MODES below
//   PUT    /entries/<uid>  {"password", "attributes"}
//   DELETE /entries/<uid>
//   GET    /stats          binds and searches per certificate
//   POST   /reset          no entries, mode "up", counters at zero
//
// It runs in the app image, whose ldapjs serves the LDAP protocol. It never
// prints a password or a credential.
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import ldap from 'ldapjs'

const BASE = 'dc=iitmandi,dc=ac,dc=in'
const SERVICE_DN = process.env.CAMPUS_BIND_DN
const SERVICE_PASSWORD = process.env.CAMPUS_BIND_PASSWORD
const CERTS = process.env.CAMPUS_CERT_DIR || '/certs'

// up:         LDAPS with a certificate for this host from the test CA
// untrusted:  a self-signed certificate for this host
// wronghost:  a test-CA certificate for another host name
// down:       nothing listens on 636 (connection refused)
// reset:      connections are accepted and closed at once
// hang:       connections are accepted and never answered
// bind-error: the app's search account is refused
const MODES = ['up', 'untrusted', 'wronghost', 'down', 'reset', 'hang', 'bind-error']
const BACKENDS = { up: 10636, 'bind-error': 10636, untrusted: 10637, wronghost: 10638 }
const CERT_FOR_PORT = { 10636: 'trusted', 10637: 'untrusted', 10638: 'wronghost' }

if (!SERVICE_DN || !SERVICE_PASSWORD) {
  console.error('CAMPUS_BIND_DN and CAMPUS_BIND_PASSWORD are required')
  process.exit(1)
}

let mode = 'up'
const entries = new Map()
let stats

function resetStats() {
  stats = {}
  for (const name of Object.values(CERT_FOR_PORT)) {
    stats[name] = { serviceBinds: 0, userBinds: 0, searches: 0 }
  }
}
resetStats()

const normalizeDN = dn => String(dn).replace(/\s*,\s*/g, ',').toLowerCase()
const lowerAll = value =>
  Array.isArray(value) ? value.map(v => String(v).toLowerCase()) : String(value).toLowerCase()

function entryDN(uid) {
  return `uid=${uid},ou=people,${BASE}`
}

function serve(port) {
  const name = CERT_FOR_PORT[port]
  const server = ldap.createServer({
    certificate: fs.readFileSync(`${CERTS}/${name}.pem`, 'utf8'),
    key: fs.readFileSync(`${CERTS}/${name}-key.pem`, 'utf8'),
  })

  server.bind(BASE, (req, res, next) => {
    const dn = normalizeDN(req.dn.toString())
    const password = req.credentials
    if (dn === normalizeDN(SERVICE_DN)) {
      stats[name].serviceBinds++
      if (mode === 'bind-error' || password !== SERVICE_PASSWORD) {
        return next(new ldap.InvalidCredentialsError())
      }
      res.end()
      return next()
    }
    stats[name].userBinds++
    const entry = [...entries.values()].find(e => normalizeDN(e.dn) === dn)
    if (!entry || !password || password !== entry.password) {
      return next(new ldap.InvalidCredentialsError())
    }
    res.end()
    return next()
  })

  server.search(BASE, (req, res, next) => {
    // Only the app's search account may search, as on a real directory
    if (normalizeDN(req.connection.ldap.bindDN) !== normalizeDN(SERVICE_DN)) {
      return next(new ldap.InsufficientAccessRightsError())
    }
    stats[name].searches++
    // Directory attributes such as uid and mail match without regard to case
    const filter = ldap.parseFilter(req.filter.toString().toLowerCase())
    for (const entry of entries.values()) {
      const attributes = {
        objectClass: ['inetOrgPerson'],
        uid: entry.uid,
        ...entry.attributes,
      }
      const comparable = {}
      for (const [key, value] of Object.entries(attributes)) {
        comparable[key.toLowerCase()] = lowerAll(value)
      }
      if (filter.matches(comparable)) {
        res.send({ dn: entry.dn, attributes: structuredClone(attributes) })
      }
    }
    res.end()
    return next()
  })

  server.listen(port, '127.0.0.1', () => {})
}

for (const port of Object.keys(CERT_FOR_PORT)) serve(Number(port))

// The front door on 636 forwards each connection as the current mode says
const held = new Set()
const front = net.createServer(socket => {
  socket.on('error', () => {})
  if (mode === 'reset') return socket.destroy()
  if (mode === 'hang') {
    held.add(socket)
    socket.on('close', () => held.delete(socket))
    return
  }
  const upstream = net.connect(BACKENDS[mode], '127.0.0.1')
  upstream.on('error', () => socket.destroy())
  socket.on('close', () => upstream.destroy())
  upstream.on('close', () => socket.destroy())
  socket.pipe(upstream)
  upstream.pipe(socket)
})

function setMode(next) {
  mode = next
  if (mode === 'down' && front.listening) front.close()
  if (mode !== 'down' && !front.listening) front.listen(636, '0.0.0.0')
  if (mode !== 'hang') {
    for (const socket of held) socket.destroy()
  }
  console.log(`campus directory: mode ${mode}`)
}
setMode('up')

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {})
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

http
  .createServer(async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    try {
      const url = new URL(req.url, 'http://campus-directory')
      const entry = url.pathname.match(/^\/entries\/([a-z0-9._-]+)$/)
      if (req.method === 'GET' && url.pathname === '/health') {
        return reply(200, { mode })
      }
      if (req.method === 'GET' && url.pathname === '/stats') {
        return reply(200, stats)
      }
      if (req.method === 'POST' && url.pathname === '/reset') {
        entries.clear()
        resetStats()
        setMode('up')
        return reply(200, { mode })
      }
      if (req.method === 'PUT' && url.pathname === '/mode') {
        const { mode: next } = await readBody(req)
        if (!MODES.includes(next)) return reply(400, { error: 'unknown mode' })
        setMode(next)
        return reply(200, { mode })
      }
      if (req.method === 'PUT' && entry) {
        const { password, attributes = {} } = await readBody(req)
        const uid = entry[1]
        entries.set(uid, { uid, dn: entryDN(uid), password, attributes })
        return reply(200, { dn: entryDN(uid) })
      }
      if (req.method === 'DELETE' && entry) {
        entries.delete(entry[1])
        return reply(200, {})
      }
      return reply(404, { error: 'not found' })
    } catch (error) {
      return reply(400, { error: error.message })
    }
  })
  .listen(8080, '0.0.0.0', () => console.log('campus directory: ready'))
