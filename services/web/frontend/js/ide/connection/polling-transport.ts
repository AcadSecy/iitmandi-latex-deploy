/**
 * The way to connect when a network blocks WebSocket: socket.io asks for news
 * with one GET after the other, and sends with POST.
 *
 * socket.io posts its packets as text/plain. The Institute's ModSecurity proxy
 * refuses that type, and also refuses many texts that a LaTeX document can
 * hold. So the packets go as base64, in the form that `fetch-json.ts` uses for
 * JSON bodies. The real-time service takes them out again (PollingTransport.js
 * there).
 */
import { encodeBase64Utf8 } from '@/infrastructure/fetch-json'

// The proxy refuses bodies above 128 KiB, but takes files of up to 12 MiB.
export const MAX_JSON_PAYLOAD_LENGTH = 120 * 1024

type PollingTransport = {
  socket: {
    options: { query?: string }
    setBuffer(buffering: boolean): void
  }
  sendXHR: XMLHttpRequest | null
  prepareUrl(): string
  onClose(): void
}

type SocketIo = {
  Transport?: Record<
    string,
    { prototype: { post(this: PollingTransport, data: string): void } }
  >
  util?: { query(base: string | undefined, addition: string): string }
}

export function encodePollingBody(data: string): FormData | string {
  const payload = encodeBase64Utf8(data)
  if (payload.length <= MAX_JSON_PAYLOAD_LENGTH) {
    return JSON.stringify({ payload })
  }
  const form = new FormData()
  form.append('payload', new Blob([payload]), 'payload')
  return form
}

export function encodePollingTransport(io: SocketIo | undefined) {
  const prototype = io?.Transport?.['xhr-polling']?.prototype
  if (!prototype || !io?.util) return
  const { query } = io.util

  // As in socket.io's own XHR transport, except for the body and its type
  prototype.post = function (data) {
    this.socket.setBuffer(true)

    const body = encodePollingBody(data)
    const xhr = new XMLHttpRequest()
    xhr.open(
      'POST',
      this.prepareUrl() + query(this.socket.options.query, `t=${Date.now()}`)
    )
    if (typeof body === 'string') {
      xhr.setRequestHeader('Content-Type', 'application/json')
    }
    xhr.onreadystatechange = () => {
      if (xhr.readyState !== XMLHttpRequest.DONE) return
      xhr.onreadystatechange = null
      if (xhr.status === 200) {
        this.socket.setBuffer(false)
      } else {
        this.onClose()
      }
    }
    this.sendXHR = xhr
    xhr.send(body)
  }
}
