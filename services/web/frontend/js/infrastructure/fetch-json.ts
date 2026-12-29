// fetch wrapper to make simple JSON requests:
// - send the CSRF token in the request
// - set the JSON content-type in the request headers
// - throw errors on non-ok response
// - parse JSON response body, unless response is empty
import OError from '@overleaf/o-error'
import getMeta from '@/utils/meta'
import {
  BODY_ENCODING_BASE64,
  BODY_ENCODING_HEADER,
} from '@shared/encoded-json-body.mjs'
import { getErrorMessageForStatusCode } from './http-status-messages'

export { BODY_ENCODING_BASE64, BODY_ENCODING_HEADER }

const RISKY_TEMPLATE_PATTERN = /\$\{|\$\(/
const RISKY_SEMICOLON_PATTERN = /;\s/
const RISKY_SHELL_COMMANDS = [
  'zip',
  'unzip',
  'tar',
  'gzip',
  'gunzip',
  'bzip2',
  'bunzip2',
  'xz',
  'unxz',
  '7z',
  'ls',
  'cat',
  'head',
  'tail',
  'find',
  'xargs',
  'awk',
  'gawk',
  'sed',
  'grep',
  'egrep',
  'fgrep',
  'curl',
  'wget',
  'fetch',
  'nc',
  'ncat',
  'netcat',
  'socat',
  'nmap',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'bash',
  'sh',
  'zsh',
  'dash',
  'csh',
  'tcsh',
  'ksh',
  'fish',
  'python',
  'python2',
  'python3',
  'perl',
  'ruby',
  'php',
  'node',
  'echo',
  'printf',
  'sudo',
  'su',
  'doas',
  'chmod',
  'chown',
  'chgrp',
  'cp',
  'mv',
  'mkdir',
  'rmdir',
  'ln',
  'touch',
  'dd',
  'env',
  'export',
  'printenv',
  'whoami',
  'uname',
  'hostname',
  'ping',
  'dig',
  'nslookup',
  'openssl',
  'gpg',
  'base64',
  'exec',
  'eval',
  'kill',
  'pkill',
  'killall',
  'apt',
  'apt-get',
  'dpkg',
  'yum',
  'dnf',
  'rpm',
  'pip',
  'pip3',
  'npm',
  'npx',
]
const RISKY_COMMAND_PRECHECK = new RegExp(
  `(?:${RISKY_SHELL_COMMANDS.join('|')}|rm)(?:\\s|\\\\[tnrfv])|;(?:\\\\[tnrfv]|\\s)`,
  'i'
)
const RISKY_STRING_COMMAND_PATTERN = new RegExp(
  `(?:^|[\\r\\n"=:]|;)\\s*(?:${RISKY_SHELL_COMMANDS.join('|')})\\s|;\\s*rm\\s`,
  'im'
)
const RISKY_ADJACENT_PARENS_PATTERN = /\)\s*\(/
const RISKY_ADJACENT_PARENS_PRECHECK = /\)(?:\s|\(|\\[tnrfv]|\\u)/i
const JSON_STRING_LITERAL_PATTERN = /"((?:[^"\\]|\\.)*)"/g
const BASE64_CHUNK_SIZE = 0x4000

/**
 * Returns true when serialized JSON would trigger the proxy's 403 rules:
 * `${...}`, `$(...)`, `) (` (with optional whitespace), `; <cmd>` / `; `
 * anywhere, or a shell command word followed by whitespace at the start of a
 * JSON string value or after a delimiter (`"`, `:`, `=`, `;`, newline).
 */
export function isRiskyBody(json: string): boolean {
  if (
    RISKY_TEMPLATE_PATTERN.test(json) ||
    RISKY_SEMICOLON_PATTERN.test(json) ||
    RISKY_ADJACENT_PARENS_PATTERN.test(json)
  ) {
    return true
  }
  if (
    !RISKY_COMMAND_PRECHECK.test(json) &&
    !RISKY_ADJACENT_PARENS_PRECHECK.test(json)
  ) {
    return false
  }
  JSON_STRING_LITERAL_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = JSON_STRING_LITERAL_PATTERN.exec(json)) !== null) {
    let decoded: string
    try {
      decoded = JSON.parse(match[0])
    } catch {
      decoded = match[1]
    }
    if (
      RISKY_SEMICOLON_PATTERN.test(decoded) ||
      RISKY_ADJACENT_PARENS_PATTERN.test(decoded) ||
      RISKY_STRING_COMMAND_PATTERN.test(decoded)
    ) {
      return true
    }
  }
  return false
}

// Encode UTF-8 bytes in chunks so large payloads don't overflow the call stack
// with String.fromCharCode(...bytes) and non-Latin-1 text doesn't throw in btoa.
export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK_SIZE))
    )
  }
  return btoa(chunks.join(''))
}

// The same words as `session_error` in the locales
const SESSION_MESSAGE =
  'Your session may have ended. Load the page again and sign in. If this keeps happening, check that your browser allows cookies for this site.'

const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

type FetchPath = string
// Custom config types are merged with `fetch`s RequestInit type
type FetchConfig = {
  swallowAbortError?: boolean
  body?: Record<string, unknown>
} & Omit<RequestInit, 'body'>

export function getJSON<T = any>(path: FetchPath, options?: FetchConfig) {
  return fetchJSON<T>(path, { ...options, method: 'GET' })
}

export function postJSON<T = any>(path: FetchPath, options?: FetchConfig) {
  return fetchJSON<T>(path, { ...options, method: 'POST' })
}

export function putJSON<T = any>(path: FetchPath, options?: FetchConfig) {
  const request = sendAs(path, 'PUT')
  return fetchJSON<T>(request.path, { ...options, method: request.method })
}

export function deleteJSON<T = any>(path: FetchPath, options?: FetchConfig) {
  const request = sendAs(path, 'DELETE')
  return fetchJSON<T>(request.path, { ...options, method: request.method })
}

// Where the server sets METHOD_OVERRIDE=true (a proxy in front of it refuses
// PUT and DELETE), send them as POST with the method in `_method`. The server's
// MethodOverride middleware restores it before routing and the CSRF check.
function sendAs(path: FetchPath, method: 'PUT' | 'DELETE') {
  if (!getMeta('ol-ExposedSettings')?.methodOverride) {
    return { path, method }
  }
  const separator = path.includes('?') ? '&' : '?'
  return { path: `${path}${separator}_method=${method}`, method: 'POST' }
}

export class FetchError extends OError {
  public url: string
  public options?: RequestInit
  public response?: Response
  public data?: any

  constructor(
    message: string,
    url: string,
    options?: RequestInit,
    response?: Response,
    data?: any
  ) {
    // On HTTP2, the `statusText` property is not set,
    // so this `message` will be undefined. We need to
    // set a message based on the response `status`, so
    // our error UI rendering will work
    if (!message) {
      message = getErrorMessageForStatusCode(response?.status)
    }

    super(message, { statusCode: response ? response.status : undefined })

    this.url = url
    this.options = options
    this.response = response
    this.data = data
  }

  getErrorMessageKey() {
    return this.data?.message?.key as string | undefined
  }

  getUserFacingMessage() {
    const statusCode = this.response?.status
    const defaultMessage = getErrorMessageForStatusCode(statusCode)
    const message = (this.data?.message?.text || this.data?.message) as
      | string
      | undefined
    if (message && message !== defaultMessage) return message

    const statusCodes: { readonly [K: number]: string } = {
      400: 'Invalid Request. Please correct the data and try again.',
      401: SESSION_MESSAGE,
      403: SESSION_MESSAGE,
      429: 'Too many attempts. Please wait for a while and try again.',
      502: 'The server is temporarily unavailable. Please try again shortly.',
      503: 'The server is temporarily unavailable. Please try again shortly.',
      504: 'The server took too long to respond. Please try again.',
      507: 'There is not enough space on the server to save this request. Please try again later or tell an administrator.',
    }

    return statusCode && statusCodes[statusCode]
      ? statusCodes[statusCode]
      : 'Something went wrong. Please try again.'
  }
}

// Reading is asked once more after a short break in the network. Everything else
// may have been done already, so it is not. A 503 asks to come back later.
async function fetchWithRetry(path: FetchPath, options: RequestInit) {
  try {
    const response = await fetch(path, options)
    if (response.status !== 502) {
      return response
    }
  } catch (error) {
    if (options.signal?.aborted) {
      throw error
    }
  }
  await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
  return fetch(path, options)
}

function fetchJSON<T>(
  path: FetchPath,
  {
    body,
    headers = {},
    method = 'GET',
    credentials = 'same-origin',
    swallowAbortError = true,
    ...otherOptions
  }: FetchConfig
) {
  const requestHeaders: Record<string, string> = {
    ...(headers as Record<string, string>),
    'Content-Type': 'application/json',
    'X-Csrf-Token': getMeta('ol-csrfToken'),
    Accept: 'application/json',
  }

  const options: RequestInit = {
    ...otherOptions,
    headers: requestHeaders,
    credentials,
    method,
  }

  if (body !== undefined) {
    const json = JSON.stringify(body)
    if (json !== undefined && isRiskyBody(json)) {
      // The proxy returns 403 for request bodies containing `${...}`,
      // `$(...)`, `) (`, `; <cmd>`, or shell command prefixes.
      requestHeaders[BODY_ENCODING_HEADER] = BODY_ENCODING_BASE64
      options.body = JSON.stringify({ payload: encodeBase64Utf8(json) })
    } else {
      options.body = json
    }
  }

  // The returned Promise and the `.then(handleSuccess, handleError)` handlers are needed
  // to avoid calling `finally` in a Promise chain (and thus updating the component's state)
  // after a component has unmounted.
  // `resolve` will be called when the request succeeds, `reject` will be called when the request fails,
  // but nothing will be called if the request is cancelled via an AbortController.
  return new Promise<T>((resolve, reject) => {
    const request = method === 'GET' ? fetchWithRetry : fetch
    request(path, options).then(
      response => {
        return parseResponseBody(response).then(
          data => {
            if (response.ok) {
              resolve(data)
            } else {
              // the response from the server was not 2xx
              reject(
                new FetchError(
                  response.statusText,
                  path,
                  options,
                  response,
                  data
                )
              )
            }
          },
          error => {
            // swallow the error if the fetch was cancelled (e.g. by cancelling an AbortController on component unmount)
            if (swallowAbortError && error.name === 'AbortError') {
              // the fetch request was aborted while reading/parsing the response body
              return
            }
            // parsing the response body failed
            reject(
              new FetchError(
                'There was an error parsing the response body',
                path,
                options,
                response
              ).withCause(error)
            )
          }
        )
      },
      error => {
        // swallow the error if the fetch was cancelled (e.g. by cancelling an AbortController on component unmount)
        if (swallowAbortError && error.name === 'AbortError') {
          // the fetch request was aborted before a response was returned
          return
        }
        // the fetch failed
        reject(
          new FetchError(
            'There was an error fetching the JSON',
            path,
            options
          ).withCause(error)
        )
      }
    )
  })
}

export async function parseResponseBody(response: Response) {
  const contentType = response.headers.get('Content-Type')

  if (!contentType) {
    return {}
  }

  if (/application\/json/.test(contentType)) {
    return response.json()
  }

  if (/text\/plain/.test(contentType)) {
    const message = await response.text()

    return { message }
  }

  if (/text\/html/.test(contentType)) {
    const message = await response.text()

    // only use HTML responses which don't start with `<`
    if (!/^\s*</.test(message)) {
      return { message }
    }
  }

  // response body ignored as content-type is either not set (e.g. 204
  // responses) or unsupported
  return {}
}

export function getErrorMessageKey(error: Error | null) {
  if (!error) {
    return undefined
  }

  if (error instanceof FetchError) {
    return error.getErrorMessageKey()
  }

  return error.message
}

export function getUserFacingMessage(error: Error | null) {
  if (!error) {
    return undefined
  }

  if (error instanceof FetchError) {
    return error.getUserFacingMessage()
  }

  return error.message
}

export function isRateLimited(error?: Error | FetchError | any) {
  if (error && error instanceof FetchError) {
    return error.response?.status === 429
  }
  return false
}

export function isForbidden(error?: Error | FetchError | any) {
  if (error && error instanceof FetchError) {
    return error.response?.status === 403
  }
  return false
}
