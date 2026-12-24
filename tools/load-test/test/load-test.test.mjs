import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { Session, meta, parseAccounts } from '../lib/session.mjs'
import { decodePacket, encodeEvent, splitFrames } from '../lib/socketio.mjs'
import {
  Recorder,
  markdown,
  percentile,
  summarise,
  timelineCsv,
} from '../lib/stats.mjs'
import { LoginGate, SimulatedUser } from '../lib/user.mjs'

test('events are encoded as socket.io 0.9 packets, with an ack id when a reply is wanted', () => {
  assert.equal(
    encodeEvent('joinDoc', ['d1', { encodeRanges: true }], '3'),
    '5:3+::{"name":"joinDoc","args":["d1",{"encodeRanges":true}]}'
  )
  assert.equal(
    encodeEvent('clientTracking.getConnectedUsers', []),
    '5:::{"name":"clientTracking.getConnectedUsers","args":[]}'
  )
})

test('packets from the server are decoded', () => {
  assert.deepEqual(decodePacket('1::'), { type: 'connect' })
  assert.deepEqual(decodePacket('2::'), { type: 'heartbeat' })
  assert.deepEqual(decodePacket('0::'), { type: 'disconnect' })
  assert.deepEqual(
    decodePacket(
      '5:::{"name":"joinProjectResponse","args":[{"project":{"_id":"p"}}]}'
    ),
    {
      type: 'event',
      name: 'joinProjectResponse',
      args: [{ project: { _id: 'p' } }],
      id: '',
    }
  )
  assert.deepEqual(decodePacket('6:::4+[null,["a:b","c"],7]'), {
    type: 'ack',
    ackId: '4',
    args: [null, ['a:b', 'c'], 7],
  })
  assert.deepEqual(decodePacket('6:::5'), { type: 'ack', ackId: '5', args: [] })
  assert.deepEqual(decodePacket('7:::handshake unauthorized+reconnect'), {
    type: 'error',
    reason: 'handshake unauthorized+reconnect',
  })
  assert.equal(decodePacket('nonsense').type, 'unknown')
})

test('a message carrying several packets is split', () => {
  assert.deepEqual(splitFrames('�3�2::�3�1::'), ['2::', '1::'])
  assert.deepEqual(splitFrames('2::'), ['2::'])
})

test('accounts file: login, then the password, which may contain spaces', () => {
  const accounts = parseAccounts(
    '# test accounts\n\nloadtest01@x.invalid  s3cret pass\nb25255\tpw2\n'
  )
  assert.deepEqual(accounts, [
    { login: 'loadtest01@x.invalid', password: 's3cret pass' },
    { login: 'b25255', password: 'pw2' },
  ])
  assert.throws(
    () => parseAccounts('onlyalogin\n'),
    /onlyalogin" has no password/
  )
})

test('meta tags are read with their entities decoded', () => {
  const html =
    '<meta name="ol-csrfToken" content="abc&amp;d"><meta name="ol-x" data-type="json" content="{&quot;a&quot;:1}">'
  assert.equal(meta(html, 'ol-csrfToken'), 'abc&d')
  assert.equal(meta(html, 'ol-x'), '{"a":1}')
  assert.equal(meta(html, 'ol-missing'), null)
})

test('the session keeps cookies, drops expired ones and sends the CSRF token on POST', async t => {
  const seen = []
  const server = http.createServer((req, res) => {
    seen.push({
      method: req.method,
      url: req.url,
      cookie: req.headers.cookie,
      csrf: req.headers['x-csrf-token'],
    })
    if (req.url === '/login') {
      res.setHeader('Set-Cookie', [
        'sid=abc; Path=/; HttpOnly',
        'gone=1; Path=/',
      ])
      res.writeHead(302, { Location: '/page' }).end()
    } else if (req.url === '/page') {
      res.setHeader(
        'Set-Cookie',
        'gone=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
      )
      res.end('<meta name="ol-csrfToken" content="tok">')
    } else {
      res.setHeader('Content-Type', 'application/json')
      res.end('{"ok":true}')
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const session = new Session(`http://127.0.0.1:${server.address().port}`)
  const page = await session.page('/login')
  assert.equal(page.status, 200)
  assert.equal(session.csrf, 'tok')
  assert.deepEqual([...session.cookies], [['sid', 'abc']])
  const { status, data } = await session.postJSON('/save', { a: 1 })
  assert.equal(status, 200)
  assert.deepEqual(data, { ok: true })
  assert.deepEqual(seen.at(-1), {
    method: 'POST',
    url: '/save',
    cookie: 'sid=abc',
    csrf: 'tok',
  })
})

test('percentiles use the nearest rank', () => {
  assert.equal(percentile([], 50), null)
  assert.equal(percentile([5], 95), 5)
  const values = Array.from({ length: 100 }, (_, i) => i + 1)
  assert.deepEqual(summarise(values.reverse()), {
    n: 100,
    p50: 50,
    p90: 90,
    p95: 95,
    max: 100,
  })
})

test('the report counts, keeps three examples per error and fills the timeline', () => {
  const recorder = new Recorder(Date.now() - 25_000)
  recorder.time('login', 120)
  recorder.edit(40)
  recorder.edit(60)
  recorder.compile('success', 3000)
  recorder.compile('timedout', 9000)
  recorder.gauge('editing', 2)
  recorder.position(4)
  recorder.peak('compileQueueLength', 3)
  for (const n of [1, 2, 3, 4])
    recorder.error('compile request', `failure ${n}`)
  const report = recorder.report({
    url: 'http://x',
    users: 2,
    rampSeconds: 10,
    durationSeconds: 20,
    editEveryMs: 2000,
    charsPerEdit: 6,
    compileEverySeconds: 60,
  })
  assert.equal(report.counts['compile success'], 1)
  assert.equal(report.counts['compile timedout'], 1)
  assert.deepEqual(report.errors['compile request'], {
    count: 4,
    examples: ['failure 1', 'failure 2', 'failure 3'],
  })
  assert.equal(report.peaks.editing, 2)
  assert.equal(report.timeline.length, 3)
  assert.equal(report.timeline[2].edits, 2)
  assert.equal(report.timeline[2].editMsMax, 60)
  assert.equal(report.timeline[2].compileFailures, 1)
  const md = markdown(report)
  assert.match(
    md,
    /\| edit applied \| 2 \| 40 ms \| 60 ms \| 60 ms \| 60 ms \|/
  )
  assert.match(md, /furthest back: position 4/)
  assert.match(md, /3 compiles waiting for a slot at once/)
  assert.match(timelineCsv(report), /^second,editing,waiting,compiling,edits/)
})

test('the login gate lets only so many through in a minute', async () => {
  const gate = new LoginGate(3)
  const started = Date.now()
  await gate.take()
  await gate.take()
  await gate.take()
  assert.ok(Date.now() - started < 100)
  // Pretend those three started almost a minute ago: the fourth waits only
  // until the first is a minute old.
  gate.started = gate.started.map(() => Date.now() - 59_700)
  const before = Date.now()
  await gate.take()
  const waited = Date.now() - before
  assert.ok(waited >= 250 && waited < 1000, `waited ${waited} ms`)
})

// A server with the editor waiting room: the first visit gets position 3,
// the place comes free on the second check.
async function waitingRoomServer(t, { admitAfter }) {
  let checks = 0
  let admitted = false
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/project/p1') {
      res.setHeader('Content-Type', 'text/html')
      res.end(
        admitted
          ? '<meta name="ol-csrfToken" content="t2"><div id="ide-root"></div>'
          : '<meta name="ol-csrfToken" content="t1"><div id="editor-waiting-room-root" data-position="3" data-limit="15"></div>'
      )
    } else if (req.method === 'POST' && req.url === '/editor-places/check') {
      checks++
      if (checks >= admitAfter) admitted = true
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          enabled: true,
          admitted,
          position: admitted ? 0 : 2,
          heartbeatSeconds: 60,
          idleMinutes: 30,
        })
      )
    } else res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return `http://127.0.0.1:${server.address().port}`
}

function userFor(url, recorder, stopAt) {
  const user = new SimulatedUser({
    account: { login: 'loadtest01@x.invalid', password: 'pw' },
    settings: { url, placeCheckMs: 20, waitTimeoutMs: 5_000 },
    recorder,
    gate: new LoginGate(15),
    stopAt,
    signal: new AbortController().signal,
    log: () => {},
  })
  user.projectId = 'p1'
  return user
}

test('a user sent to the waiting room asks for a place until admitted, then opens the editor', async t => {
  const url = await waitingRoomServer(t, { admitAfter: 2 })
  const recorder = new Recorder()
  const user = userFor(url, recorder, Date.now() + 60_000)
  assert.equal(await user.openEditor(), true)
  assert.equal(recorder.counts.get('sent to the waiting room'), 1)
  assert.equal(recorder.peaks.waitingPosition, 3)
  assert.equal(recorder.timings.get('waiting room').length, 1)
  assert.equal(recorder.timings.get('editor page').length, 1)
  assert.equal(recorder.gauges.waiting, 0)
  assert.equal(user.session.csrf, 't2')
  assert.equal(user.placeHeartbeatMs, 60_000)
})

test('a user still in the waiting room when the run ends gives up without an error', async t => {
  const url = await waitingRoomServer(t, { admitAfter: 1000 })
  const recorder = new Recorder()
  const user = userFor(url, recorder, Date.now() + 150)
  assert.equal(await user.openEditor(), false)
  assert.equal(recorder.counts.get('still waiting when the run ended'), 1)
  assert.equal(recorder.timings.has('waiting room'), false)
  assert.equal(recorder.errors.size, 0)
  assert.equal(recorder.gauges.waiting, 0)
})

test('compile omits presence-based query flags that the server treats as true', async t => {
  const requests = []
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ status: 'success', outputFiles: [] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}`
  const recorder = new Recorder()
  const user = userFor(url, recorder, Date.now() + 60_000)
  user.docId = 'd1'
  user.settings.fetchPdf = false
  await user.compile()
  assert.deepEqual(requests, [{ method: 'POST', url: '/project/p1/compile' }])
})
