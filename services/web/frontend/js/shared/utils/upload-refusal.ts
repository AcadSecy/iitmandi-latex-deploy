import getMeta from '@/utils/meta'

// Why an upload was refused, from the status of the response to it.
//
// An upload passes a reverse proxy and the app's nginx before it reaches the
// app, and these answer some requests themselves with an HTML error page:
// 413 when the request body is over their size limit, and 403 when a web
// application firewall matches the body. The Institute's proxy runs
// ModSecurity, whose rule 200004 refuses an upload containing a line that
// starts with "--" and is as long as the form boundary, which compressed
// images, PDFs and fonts can contain by chance. Upload requests ask for JSON
// (see uploadRequestHeaders), and the app answers them with JSON, or with a
// plain-text 403 when the session or its CSRF token is no longer valid. So an
// HTML 403 did not come from the app's session check, and must not send a
// user who is still logged in to the login page.
export type UploadRefusal =
  | 'not-logged-in'
  | 'upload-blocked-by-network'
  | 'upload-too-large'
  | 'rate-limit-hit'

export function getUploadRefusal(
  status: number | undefined,
  request?: Pick<XMLHttpRequest, 'getResponseHeader'> | null
): UploadRefusal | null {
  switch (status) {
    case 401:
      return 'not-logged-in'
    case 403:
      return isHtmlResponse(request)
        ? 'upload-blocked-by-network'
        : 'not-logged-in'
    case 413:
      return 'upload-too-large'
    case 429:
      return 'rate-limit-hit'
    default:
      return null
  }
}

// Uppy attaches the XMLHttpRequest to the error it emits with 'upload-error'
export function getUploadRequest(error: unknown): XMLHttpRequest | null {
  const request = (error as { request?: unknown } | null | undefined)?.request
  return request && typeof request === 'object'
    ? (request as XMLHttpRequest)
    : null
}

function isHtmlResponse(
  request?: Pick<XMLHttpRequest, 'getResponseHeader'> | null
) {
  const contentType = request?.getResponseHeader?.('Content-Type') ?? ''
  return /^\s*text\/html\b/i.test(contentType)
}

// Headers for upload requests. Accept asks the app for JSON, so that none of
// its own refusals of an upload is an HTML page.
export function uploadRequestHeaders() {
  return {
    'X-CSRF-TOKEN': getMeta('ol-csrfToken'),
    Accept: 'application/json',
  }
}

// The largest file the upload dialogs accept, in MB as Uppy counts them
// (1 MB = 1024 × 1024 bytes), for the message shown after a 413
export function maxUploadSizeInMB(maxUploadSize: number | undefined) {
  if (!maxUploadSize) {
    return null
  }
  return Math.round((maxUploadSize / (1024 * 1024)) * 10) / 10
}
