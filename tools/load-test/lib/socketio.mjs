// The editor's real-time connection: the socket.io 0.9 protocol that
// services/real-time speaks, over a plain WebSocket. A packet is
// "type:id:endpoint:data"; events are type 5 and their replies (acks) type 6.

import { EventEmitter } from 'node:events'

export function encodeEvent(name, args, ackId) {
  return `5:${ackId ? `${ackId}+` : ''}::${JSON.stringify({ name, args })}`
}

export function decodePacket(raw) {
  const match = raw.match(/^(\d):([^:]*):([^:]*):?([\s\S]*)$/)
  if (!match) return { type: 'unknown', raw }
  const [, code, id, , data] = match
  switch (code) {
    case '0':
      return { type: 'disconnect' }
    case '1':
      return { type: 'connect' }
    case '2':
      return { type: 'heartbeat' }
    case '5': {
      const { name, args = [] } = JSON.parse(data)
      return { type: 'event', name, args, id }
    }
    case '6': {
      const plus = data.indexOf('+')
      if (plus === -1) return { type: 'ack', ackId: data, args: [] }
      return {
        type: 'ack',
        ackId: data.slice(0, plus),
        args: JSON.parse(data.slice(plus + 1)),
      }
    }
    case '7':
      return { type: 'error', reason: data }
    case '8':
      return { type: 'noop' }
    default:
      return { type: 'other', code, data }
  }
}

// Several packets in one message are framed as �<length>�<packet>.
export function splitFrames(message) {
  if (!message.startsWith('�')) return [message]
  const packets = []
  let at = 0
  while (at < message.length) {
    const end = message.indexOf('�', at + 1)
    const length = Number(message.slice(at + 1, end))
    packets.push(message.slice(end + 1, end + 1 + length))
    at = end + 1 + length
  }
  return packets
}

export class RealtimeConnection extends EventEmitter {
  // Handshake over HTTP (with the session cookie, which identifies the user),
  // then open the WebSocket and wait until real-time has joined the project.
  static async open(session, projectId, { timeoutMs = 30_000 } = {}) {
    const query = `projectId=${projectId}`
    const response = await session.request(
      `/socket.io/1/?t=${Date.now()}&${query}`,
      { timeoutMs }
    )
    const text = await response.text()
    if (response.status !== 200) {
      throw new Error(
        `socket.io handshake answered ${response.status}: ${text.slice(0, 120)}`
      )
    }
    const [sid, , , transports = ''] = text.split(':')
    if (!transports.split(',').includes('websocket')) {
      throw new Error(
        `socket.io handshake offers no websocket: ${text.slice(0, 120)}`
      )
    }
    const url = new URL(`/socket.io/1/websocket/${sid}?${query}`, session.base)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url, {
      headers: { Cookie: session.cookieHeader() },
    })
    const connection = new RealtimeConnection(socket)
    connection.project = await connection.joined(timeoutMs)
    return connection
  }

  constructor(socket) {
    super()
    this.socket = socket
    this.nextAck = 1
    this.pending = new Map()
    this.closed = false
    socket.addEventListener('message', event => {
      for (const packet of splitFrames(String(event.data))) this.receive(packet)
    })
    socket.addEventListener('close', event =>
      this.finish(`closed (${event.code})`)
    )
    socket.addEventListener('error', () => this.finish('websocket error'))
  }

  receive(raw) {
    let packet
    try {
      packet = decodePacket(raw)
    } catch (error) {
      this.emit('protocolError', error)
      return
    }
    if (packet.type === 'heartbeat') this.send('2::')
    else if (packet.type === 'ack') {
      const waiting = this.pending.get(packet.ackId)
      if (waiting) {
        this.pending.delete(packet.ackId)
        clearTimeout(waiting.timer)
        waiting.resolve(packet.args)
      }
    } else if (packet.type === 'event') this.emit(packet.name, ...packet.args)
    else if (packet.type === 'disconnect') this.finish('server disconnected')
    else if (packet.type === 'error')
      this.finish(`server error: ${packet.reason}`)
  }

  joined(timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('no joinProjectResponse in time'))
        this.close()
      }, timeoutMs)
      const settle = fn => value => {
        clearTimeout(timer)
        this.off('joinProjectResponse', onJoined)
        this.off('connectionRejected', onRejected)
        this.off('end', onEnd)
        fn(value)
      }
      const onJoined = settle(body => resolve(body.project))
      const onRejected = settle(error => {
        reject(
          new Error(
            `connection rejected: ${error?.message ?? JSON.stringify(error)}`
          )
        )
        this.close()
      })
      const onEnd = settle(reason =>
        reject(new Error(`connection ${reason} before joining`))
      )
      this.on('joinProjectResponse', onJoined)
      this.on('connectionRejected', onRejected)
      this.on('end', onEnd)
    })
  }

  send(packet) {
    if (!this.closed && this.socket.readyState === WebSocket.OPEN)
      this.socket.send(packet)
  }

  // Emit an event and resolve with the arguments of the server's reply.
  call(name, args, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error(`${name}: connection closed`))
      const id = String(this.nextAck++)
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${name}: no reply in ${timeoutMs} ms`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.send(encodeEvent(name, args, id))
    })
  }

  finish(reason) {
    if (this.closed) return
    this.closed = true
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer)
      reject(new Error(`connection ${reason}`))
    }
    this.pending.clear()
    this.emit('end', reason)
  }

  close() {
    this.send('0::')
    this.finish('closed by the load test')
    try {
      this.socket.close()
    } catch {}
  }
}
