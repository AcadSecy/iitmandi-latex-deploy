import { expect } from 'chai'
import {
  getUploadRefusal,
  getUploadRequest,
  maxUploadSizeInMB,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'

// What XMLHttpRequest.getResponseHeader returns for the responses seen
// through the Institute's proxy
function requestWithContentType(contentType: string | null) {
  return {
    getResponseHeader: (name: string) =>
      name.toLowerCase() === 'content-type' ? contentType : null,
  } as XMLHttpRequest
}

// ModSecurity's refusal, from Apache
const proxyPage = requestWithContentType('text/html; charset=iso-8859-1')
// The app's answer when the session or its CSRF token is no longer valid
const appSessionError = requestWithContentType('text/plain; charset=utf-8')
// The app's answer to a JSON request it refuses
const appJsonError = requestWithContentType('application/json; charset=utf-8')

describe('getUploadRefusal', function () {
  it('explains a 403 with an HTML page as a refusal by the network', function () {
    expect(getUploadRefusal(403, proxyPage)).to.equal(
      'upload-blocked-by-network'
    )
    expect(getUploadRefusal(403, requestWithContentType('TEXT/HTML'))).to.equal(
      'upload-blocked-by-network'
    )
  })

  it("keeps the app's own 403 as an expired session", function () {
    expect(getUploadRefusal(403, appSessionError)).to.equal('not-logged-in')
    expect(getUploadRefusal(403, appJsonError)).to.equal('not-logged-in')
  })

  it('treats a 403 without a readable response as an expired session, as before', function () {
    expect(getUploadRefusal(403)).to.equal('not-logged-in')
    expect(getUploadRefusal(403, null)).to.equal('not-logged-in')
    expect(getUploadRefusal(403, requestWithContentType(null))).to.equal(
      'not-logged-in'
    )
  })

  it('treats a 401 as an expired session', function () {
    expect(getUploadRefusal(401, appSessionError)).to.equal('not-logged-in')
  })

  it('explains a 413 from any layer as a file that is too large', function () {
    expect(getUploadRefusal(413, proxyPage)).to.equal('upload-too-large')
    expect(getUploadRefusal(413)).to.equal('upload-too-large')
  })

  it('keeps the rate limit', function () {
    expect(getUploadRefusal(429, appSessionError)).to.equal('rate-limit-hit')
  })

  it('leaves other answers to the caller', function () {
    expect(getUploadRefusal(422, appJsonError)).to.equal(null)
    expect(getUploadRefusal(500, proxyPage)).to.equal(null)
    expect(getUploadRefusal(undefined)).to.equal(null)
  })
})

describe('getUploadRequest', function () {
  it('finds the XMLHttpRequest Uppy attaches to the error', function () {
    const error = Object.assign(new Error('Upload error'), {
      request: proxyPage,
    })
    expect(getUploadRequest(error)).to.equal(proxyPage)
  })

  it('returns null when there is none', function () {
    expect(getUploadRequest(new Error('Upload error'))).to.equal(null)
    expect(getUploadRequest(undefined)).to.equal(null)
    expect(getUploadRequest(null)).to.equal(null)
  })
})

describe('uploadRequestHeaders', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token-for-test')
  })

  it('sends the CSRF token and asks the app for JSON', function () {
    expect(uploadRequestHeaders()).to.deep.equal({
      'X-CSRF-TOKEN': 'csrf-token-for-test',
      Accept: 'application/json',
    })
  })
})

describe('maxUploadSizeInMB', function () {
  it('counts MB as Uppy does', function () {
    expect(maxUploadSizeInMB(12 * 1024 * 1024)).to.equal(12)
    expect(maxUploadSizeInMB(20 * 1024 * 1024)).to.equal(20)
    expect(maxUploadSizeInMB(13107200)).to.equal(12.5)
  })

  it('returns null without a limit', function () {
    expect(maxUploadSizeInMB(undefined)).to.equal(null)
    expect(maxUploadSizeInMB(0)).to.equal(null)
  })
})
