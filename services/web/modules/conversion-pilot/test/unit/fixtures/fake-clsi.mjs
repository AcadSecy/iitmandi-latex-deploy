// Stands in for CLSI's POST /convert/pdf-to-latex in the unit tests. What it
// answers depends on the mode; see PdfToLatexController.js and convert.py.
import http from 'node:http'
import { crc32, deflateSync } from 'node:zlib'

export function frame(type, data) {
  const header = Buffer.alloc(5)
  header.write(type, 0, 'latin1')
  header.writeUInt32BE(data.length, 1)
  return Buffer.concat([header, Buffer.from(data)])
}

export function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function line(header, data) {
  return Buffer.concat([
    Buffer.from(JSON.stringify(data ? { ...header, bytes: data.length } : header) + '\n'),
    data ?? Buffer.alloc(0),
  ])
}

export const PAGE = {
  page: 1,
  route: 'text',
  size: [595, 842],
  columns: 2,
  blocks: [{ type: 'paragraph', runs: [{ t: 'Synthetic notes: 50% of x_1 & {y}.' }], area: [72, 72, 400, 90] }],
  notes: [{ code: 'columns' }],
}

export const RESULTS = {
  text: { ok: true, kind: 'pdf', body: 10, pages: [PAGE] },
  blank: { ok: true, kind: 'pdf', body: 10, pages: [{ ...PAGE, route: 'blank', blocks: [], notes: [{ code: 'blank-page' }] }] },
  photo: { ok: true, kind: 'image', format: 'jpeg', body: 10, pages: [{ ...PAGE, route: 'ocr', notes: [{ code: 'recognised' }] }] },
}

const result = value => line({ type: 'result' }, Buffer.from(JSON.stringify(value)))
const END = frame('E', JSON.stringify({ outcome: 'exited', exitCode: 0 }))

const ANSWERS = {
  text: () => [
    frame('O', line({ type: 'progress', step: 'reading', done: 0, total: 1 })),
    frame('O', line({ type: 'preview', page: 1, width: 77, height: 110 }, png(77, 110))),
    frame('O', result(RESULTS.text)),
    END,
  ],
  blank: () => [frame('O', result(RESULTS.blank)), END],
  photo: () => [frame('O', result(RESULTS.photo)), END],
  garbage: () => [frame('O', 'Traceback (most recent call last)\n'), END],
  'no-result': () => [frame('O', line({ type: 'progress', step: 'reading', done: 0, total: 1 })), frame('E', '{"outcome":"exited","exitCode":139}')],
  'forged-preview': () => [frame('O', line({ type: 'preview', page: 1, width: 77, height: 110 }, Buffer.from('<script>alert(1)</script>'.repeat(4)))), END],
  'cut-off': () => [frame('O', result(RESULTS.text))],
  'not-frames': () => [Buffer.from('<html>502 Bad Gateway</html>')],
}

/**
 * @param {string | (() => string)} wanted the mode
 * @return {Promise<{ url: string, requests: object[], close: () => Promise<void> }>}
 */
export async function startFakeClsi(wanted) {
  const requests = []
  const server = http.createServer((req, res) => {
    const mode = typeof wanted === 'function' ? wanted() : wanted
    const request = { url: new URL(req.url, 'http://clsi'), headers: req.headers, method: req.method, closed: false }
    requests.push(request)
    res.on('close', () => (request.closed = true))
    const body = []
    req.on('data', chunk => body.push(chunk))
    req.on('end', async () => {
      request.body = Buffer.concat(body)
      if (mode === 'busy' || mode === 'sandbox-unavailable') {
        res.writeHead(503, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ error: mode }))
      }
      if (mode === 'broken') return res.writeHead(500).end('oops')
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      if (mode === 'hang') {
        res.write(frame('O', line({ type: 'progress', step: 'reading', done: 2, total: 7 })))
        return
      }
      const [kind, code] = mode.split(':')
      const answer =
        kind === 'refuse'
          ? [frame('O', result({ ok: false, code, message: 'no' })), frame('E', '{"outcome":"exited","exitCode":2}')]
          : kind === 'outcome'
            ? [frame('E', JSON.stringify({ outcome: code }))]
            : ANSWERS[mode]()
      // In small pieces, as a network may deliver them
      const data = Buffer.concat(answer)
      for (let at = 0; at < data.length; at += 97) res.write(data.subarray(at, at + 97))
      if (mode === 'cut-off') setTimeout(() => res.destroy(), 20)
      else res.end()
    })
    req.on('error', () => {})
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => {
      server.closeAllConnections()
      return new Promise(resolve => server.close(resolve))
    },
  }
}
