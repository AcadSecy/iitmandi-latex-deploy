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

const RISKY_BODY_PATTERN = /\$\{|\$\(/
const BASE64_CHUNK_SIZE = 0x4000

// Encode UTF-8 bytes in chunks so large payloads don't overflow the call stack
// with String.fromCharCode(...bytes) and non-Latin-1 text doesn't throw in btoa.
function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK_SIZE))
    )
  }
  return btoa(chunks.join(''))
}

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
      403: 'Session error. Please check you have cookies enabled. If the problem persists, try clearing your cache and cookies.',
      429: 'Too many attempts. Please wait for a while and try again.',
    }

    return statusCode && statusCodes[statusCode]
      ? statusCodes[statusCode]
      : 'Something went wrong. Please try again.'
  }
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
    if (json !== undefined && RISKY_BODY_PATTERN.test(json)) {
      // The Institute's ModSecurity proxy returns 403 for any request body
      // containing `${...}` or `$(...)` (including JSON `\u0024` escapes).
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
    fetch(path, options).then(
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
