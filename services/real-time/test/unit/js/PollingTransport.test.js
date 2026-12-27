import http from 'node:http'
import socketIO from 'socket.io'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  adaptPollingToProxy,
  decodePollingBody,
  disconnectAfterMessage,
} from '../../../app/js/PollingTransport.js'

const base64 = text => Buffer.from(text).toString('base64')

async function encodeForm(payload) {
  const form = new FormData()
  form.append('payload', new Blob([payload]), 'payload')
  return await new Response(form).text()
}

describe('PollingTransport', function () {
  describe('decodePollingBody', function () {
    const packets = '5:::{"name":"applyOtUpdate","args":["${x} पाठ 😀"]}'

    it('takes the packets out of JSON', function () {
      const body = JSON.stringify({ payload: base64(packets) })
      expect(decodePollingBody(body)).to.equal(packets)
    })

    it('takes large packets out of a form', async function () {
      const large = packets + 'é'.repeat(200000)
      expect(decodePollingBody(await encodeForm(base64(large)))).to.equal(large)
    })

    it('leaves what socket.io itself sends as it is', function () {
      expect(decodePollingBody('2::')).to.equal('2::')
      expect(decodePollingBody('\ufffd3\ufffd2::')).to.equal('\ufffd3\ufffd2::')
    })

    it('gives nothing for a body that is not ours', function () {
      for (const body of [
        '{',
        '{}',
        '{"payload":1}',
        '--',
        '--x\r\n\r\n?',
        '',
      ]) {
        expect(decodePollingBody(body), body).to.equal('')
      }
    })
  })

  describe('a connection that polls', function () {
    beforeEach(async function (ctx) {
      ctx.server = http.createServer()
      const io = socketIO.listen(ctx.server, {
        logger: { error() {}, warn() {}, info() {}, debug() {}, log() {} },
      })
      io.set('transports', ['websocket', 'xhr-polling'])
      adaptPollingToProxy()
      io.sockets.on('connection', client => {
        client.on('repeat', (text, callback) => callback(text))
        if (ctx.refuse) {
          client.emit('connectionRejected', { message: 'invalid session' })
          disconnectAfterMessage(client)
        }
      })
      await new Promise(resolve => ctx.server.listen(0, '127.0.0.1', resolve))
      ctx.url = `http://127.0.0.1:${ctx.server.address().port}/socket.io/1/`
    })

    afterEach(function (ctx) {
      ctx.server.closeAllConnections()
      ctx.server.close()
    })

    it('answers packets sent as base64', async function (ctx) {
      const handshake = await (await fetch(ctx.url)).text()
      const [id, , , transports] = handshake.split(':')
      expect(transports).to.equal('websocket,xhr-polling')

      const url = `${ctx.url}xhr-polling/${id}`
      const first = await fetch(url)
      expect(await first.text()).to.equal('1::')
      expect(first.headers.get('content-type')).to.equal(
        'application/octet-stream; charset=UTF-8'
      )

      const news = fetch(url).then(res => res.text())
      const packet =
        '5:1+::' + JSON.stringify({ name: 'repeat', args: ['पाठ'] })
      const sent = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload: base64(packet) }),
      })
      expect(sent.status).to.equal(200)
      expect(await news).to.equal('6:::1+["पाठ"]')
    })

    it('says why it refuses a connection', async function (ctx) {
      ctx.refuse = true
      const [id] = (await (await fetch(ctx.url)).text()).split(':')
      const url = `${ctx.url}xhr-polling/${id}`
      expect(await (await fetch(url)).text()).to.equal('1::')
      expect(await (await fetch(url)).text()).to.contain('invalid session')
    })
  })
})
