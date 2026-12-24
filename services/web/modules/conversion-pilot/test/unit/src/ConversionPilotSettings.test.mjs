import { describe, expect, it } from 'vitest'
import {
  publicSettings,
  readConversionPilotSettings,
} from '../../../app/src/ConversionPilotSettings.mjs'

const MIB = 1024 * 1024

function read(env, options = {}) {
  const warnings = []
  const settings = readConversionPilotSettings(env, {
    warn: message => warnings.push(message),
    ...options,
  })
  return { settings, warnings }
}

describe('readConversionPilotSettings', function () {
  it('is off, with the documented limits, when nothing is set', function () {
    const { settings, warnings } = read({})
    expect(settings).to.deep.equal({
      enabled: false,
      latex: false,
      word: false,
      maxBytes: 20 * MIB,
      maxPages: 50,
      maxPixels: 500_000_000,
      timeoutSeconds: 300,
      maxJobs: 2,
      memoryMb: 1536,
      cpus: 2,
      reviewMinutes: 30,
      maxOutputMb: 256,
    })
    expect(warnings).to.deep.equal([])
  })

  it.each([
    ['true', true],
    [' TRUE ', true],
    ['1', false],
    ['yes', false],
    ['false', false],
    ['', false],
  ])('CONVERSION_PILOT_ENABLED=%j turns it on: %s', function (value, enabled) {
    expect(read({ CONVERSION_PILOT_ENABLED: value }).settings.enabled).to.equal(
      enabled
    )
  })

  it('takes limits within their ranges', function () {
    const { settings, warnings } = read({
      CONVERSION_PILOT_MAX_MB: '5',
      CONVERSION_PILOT_MAX_PAGES: '3',
      CONVERSION_PILOT_TIMEOUT_SECONDS: '60',
      CONVERSION_PILOT_MAX_JOBS: '1',
      CONVERSION_PILOT_REVIEW_MINUTES: '10',
    })
    expect(settings).to.include({
      maxBytes: 5 * MIB,
      maxPages: 3,
      timeoutSeconds: 60,
      maxJobs: 1,
      reviewMinutes: 10,
    })
    expect(warnings).to.deep.equal([])
  })

  it.each([
    ['CONVERSION_PILOT_MAX_PAGES', '0', 'maxPages', 50],
    ['CONVERSION_PILOT_MAX_PAGES', '5000', 'maxPages', 50],
    ['CONVERSION_PILOT_MAX_PAGES', '2.5', 'maxPages', 50],
    ['CONVERSION_PILOT_MAX_PAGES', 'ten', 'maxPages', 50],
    ['CONVERSION_PILOT_TIMEOUT_SECONDS', '5', 'timeoutSeconds', 300],
    ['CONVERSION_PILOT_TIMEOUT_SECONDS', '-1', 'timeoutSeconds', 300],
    ['CONVERSION_PILOT_MAX_MB', '1e3', 'maxBytes', 20 * MIB],
  ])(
    'falls back from %s=%s with a warning',
    function (name, value, key, fallback) {
      const { settings, warnings } = read({ [name]: value })
      expect(settings[key]).to.equal(fallback)
      expect(warnings).to.have.length(1)
      expect(warnings[0]).to.contain(name)
    }
  )

  it('leaves room for the original under the upload limit', function () {
    const { settings, warnings } = read(
      { CONVERSION_PILOT_MAX_MB: '20' },
      { maxUploadSize: 12 * MIB }
    )
    expect(settings.maxBytes).to.equal(11 * MIB)
    expect(warnings[0]).to.contain('MAX_UPLOAD_SIZE')
    // the default gives way without a warning: nobody asked for it
    const quiet = read({}, { maxUploadSize: 12 * MIB })
    expect(quiet.settings.maxBytes).to.equal(11 * MIB)
    expect(quiet.warnings).to.deep.equal([])
  })

  it('turns PDF to Word on by itself, without PDF to LaTeX', function () {
    const { settings } = read({ PDF_TO_WORD_ENABLED: 'true' })
    expect(settings).to.include({ enabled: true, latex: false, word: true })
    expect(read({ PDF_TO_WORD_ENABLED: '1' }).settings.enabled).to.equal(false)
  })

  it('tells the browser only what is offered and the limits', function () {
    const { settings } = read({ CONVERSION_PILOT_ENABLED: 'true' })
    expect(publicSettings(settings)).to.deep.equal({
      latex: true,
      word: false,
      maxBytes: 20 * MIB,
      maxPages: 50,
    })
  })
})
