import { expect } from 'chai'
import { renderHook } from '@testing-library/react'
import {
  sizeInMB,
  useConversionMessages,
} from '../../frontend/js/util/conversion-messages'

describe('conversion-messages', function () {
  let settings: Record<string, unknown>

  beforeEach(function () {
    settings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...settings,
      maxUploadSize: 5 * 1024 * 1024,
      conversionPilot: {
        latex: true,
        word: true,
        maxBytes: 10.5 * 1024 * 1024,
        maxPages: 12,
      },
    })
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', settings)
  })

  it('rounds byte counts to tenths of a MiB', function () {
    expect(sizeInMB(0)).to.equal(0)
    expect(sizeInMB(10 * 1024 * 1024)).to.equal(10)
    expect(sizeInMB(1.26 * 1024 * 1024)).to.equal(1.3)
  })

  it('gives a specific message for every server problem code and falls back for unknown codes', function () {
    const { result } = renderHook(() => useConversionMessages())
    const codes = [
      'unsupported-type',
      'too-large',
      'too-many-pages',
      'page-too-large',
      'too-many-pixels',
      'encrypted',
      'malformed',
      'memory',
      'output-too-large',
      'timeout',
      'in-progress',
      'busy',
      'sandbox-unavailable',
      'no-content',
      'not-found',
    ]
    const fallback = result.current.problem('unknown-code')
    const missing = result.current.problem(undefined)
    expect(fallback).to.equal(missing)
    expect(fallback).to.not.match(/^conversion_pilot_error_/)

    const seen = new Set<string>()
    for (const code of codes) {
      const msg = result.current.problem(code)
      expect(msg, code).to.be.a('string').and.not.equal('')
      expect(msg, code).to.not.match(/^conversion_pilot_error_/)
      expect(msg, code).to.not.equal(fallback)
      seen.add(msg)
    }
    expect(seen.size).to.equal(codes.length)
    expect(result.current.problem('too-large')).to.include('10.5')
    expect(result.current.problem('too-many-pages')).to.include('12')
  })

  it('maps upload refusals and network errors while leaving app errors to problem()', function () {
    const { result } = renderHook(() => useConversionMessages())
    expect(
      result.current.uploadRefusal({
        ok: false,
        status: 403,
        refusal: 'upload-blocked-by-network',
      })
    ).to.be.a('string')
    expect(
      result.current.uploadRefusal({
        ok: false,
        status: 413,
        refusal: 'upload-too-large',
      })
    ).to.include('5')
    expect(
      result.current.uploadRefusal({
        ok: false,
        status: 429,
        refusal: 'rate-limit-hit',
      })
    ).to.be.a('string')
    expect(
      result.current.uploadRefusal({
        ok: false,
        status: 401,
        refusal: 'not-logged-in',
      })
    ).to.be.a('string')
    expect(
      result.current.uploadRefusal({ ok: false, status: 0, refusal: null })
    ).to.be.a('string')
    expect(
      result.current.uploadRefusal({
        ok: false,
        status: 422,
        refusal: null,
        error: 'encrypted',
      })
    ).to.equal(null)
  })
})
