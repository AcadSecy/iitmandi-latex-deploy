import XhrPolling from 'socket.io/lib/transports/xhr-polling.js'

const { doWrite, onData } = XhrPolling.prototype

/**
 * The editor posts its packets as base64, so that the Institute's ModSecurity
 * proxy lets them through: `{ "payload": … }`, or a form with one file when
 * they are too large for that. See polling-transport.ts in the web service.
 *
 * A packet of socket.io itself starts with a digit or with U+FFFD, so the two
 * cannot be taken for each other.
 */
export function decodePollingBody(body) {
  let payload
  if (body.startsWith('{')) {
    try {
      payload = JSON.parse(body).payload
    } catch {
      return ''
    }
  } else if (body.startsWith('--')) {
    // The headers of the only part end with an empty line, and base64 has no
    // hyphen, so the next line that starts with two is the end of the file.
    payload = body.match(/\r\n\r\n([A-Za-z0-9+/=]*)\r\n--/)?.[1]
  } else {
    return body
  }
  if (typeof payload !== 'string') return ''
  return Buffer.from(payload, 'base64').toString('utf8')
}

/**
 * The other way, the proxy reads answers of the type text/plain, and refuses
 * those that look like an error message or the source of a program. Documents
 * hold such text too.
 */
function writeAsBytes(data) {
  const { response } = this
  const { writeHead } = response
  response.writeHead = (status, headers) =>
    writeHead.call(response, status, {
      ...headers,
      'Content-Type': 'application/octet-stream; charset=UTF-8',
    })
  doWrite.call(this, data)
}

export function adaptPollingToProxy() {
  XhrPolling.prototype.doWrite = writeAsBytes
  XhrPolling.prototype.onData = function (body) {
    onData.call(this, decodePollingBody(body))
  }
}

/**
 * Ends the connection of a client that was just told why. A polling client
 * fetches the message with its next request, and gets nothing once the
 * connection has ended. The editor would then try again and again.
 */
export function disconnectAfterMessage(client) {
  if (client.transport === 'xhr-polling') {
    setTimeout(() => client.disconnect(), 2000)
  } else {
    client.disconnect()
  }
}
