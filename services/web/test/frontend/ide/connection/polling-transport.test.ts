import { expect } from 'chai'
import sinon from 'sinon'
import {
  encodePollingBody,
  encodePollingTransport,
  MAX_JSON_PAYLOAD_LENGTH,
} from '@/ide/connection/polling-transport'

const decode = (payload: string) => Buffer.from(payload, 'base64').toString()

describe('polling transport', function () {
  it('sends packets as base64 in JSON', function () {
    const packets = '5:::{"name":"x","args":["${a} पाठ 😀"]}'
    const body = encodePollingBody(packets) as string
    expect(body).not.to.contain('$')
    expect(decode(JSON.parse(body).payload)).to.equal(packets)
  })

  it('sends large packets as a file, which the proxy takes', async function () {
    const packets = 'é'.repeat(MAX_JSON_PAYLOAD_LENGTH)
    const body = encodePollingBody(packets) as FormData
    const file = body.get('payload') as File
    expect(file.size).to.equal(Buffer.from(packets).toString('base64').length)
  })

  describe('in socket.io', function () {
    let server: any
    let transport: any

    beforeEach(function () {
      server = (sinon as any).createFakeServer()
      class XhrPolling {
        socket = {
          options: { query: 'projectId=1' },
          setBuffer: sinon.spy(),
        }

        sendXHR = null
        onClose = sinon.spy()
        prepareUrl() {
          return '/socket.io/1/xhr-polling/id'
        }

        post(_data: string) {}
      }
      encodePollingTransport({
        Transport: { 'xhr-polling': XhrPolling as any },
        util: { query: (base, addition) => `?${base}&${addition}` },
      })
      transport = new XhrPolling()
    })

    afterEach(function () {
      server.restore()
    })

    it('holds further packets back until the server has these', function () {
      transport.post('2::')
      const [request] = server.requests
      expect(request.method).to.equal('POST')
      expect(request.url).to.match(
        /^\/socket\.io\/1\/xhr-polling\/id\?projectId=1&t=\d+$/
      )
      expect(request.requestHeaders['Content-Type']).to.match(
        /^application\/json/
      )
      expect(decode(JSON.parse(request.requestBody).payload)).to.equal('2::')
      expect(transport.sendXHR).to.equal(request)
      expect(transport.socket.setBuffer.args).to.deep.equal([[true]])

      request.respond(200, {}, '1')
      expect(transport.socket.setBuffer.args).to.deep.equal([[true], [false]])
      expect(transport.onClose).not.to.have.been.called
    })

    it('closes the connection when the server refuses the packets', function () {
      transport.post('2::')
      server.requests[0].respond(502, {}, '')
      expect(transport.onClose).to.have.been.calledOnce
      expect(transport.socket.setBuffer.args).to.deep.equal([[true]])
    })
  })

  it('does nothing when socket.io did not load', function () {
    encodePollingTransport(undefined)
    encodePollingTransport({})
  })
})
