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
      maxBytes: 10 * MIB,
      maxPages: 10,
      maxPixels: 100_000_000,
      timeoutSeconds: 120,
      maxJobs: 2,
      memoryMb: 1024,
      reviewMinutes: 30,
      recognizer: null,
      recognizerMemoryMb: 4096,
      python: 'python3',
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
    expect(read({ CONVERSION_PILOT_ENABLED: value }).settings.enabled).to.equal(enabled)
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
    ['CONVERSION_PILOT_MAX_PAGES', '0', 'maxPages', 10],
    ['CONVERSION_PILOT_MAX_PAGES', '500', 'maxPages', 10],
    ['CONVERSION_PILOT_MAX_PAGES', '2.5', 'maxPages', 10],
    ['CONVERSION_PILOT_MAX_PAGES', 'ten', 'maxPages', 10],
    ['CONVERSION_PILOT_TIMEOUT_SECONDS', '5', 'timeoutSeconds', 120],
    ['CONVERSION_PILOT_TIMEOUT_SECONDS', '-1', 'timeoutSeconds', 120],
    ['CONVERSION_PILOT_MAX_MB', '1e3', 'maxBytes', 10 * MIB],
  ])('falls back from %s=%s with a warning', function (name, value, key, fallback) {
    const { settings, warnings } = read({ [name]: value })
    expect(settings[key]).to.equal(fallback)
    expect(warnings).to.have.length(1)
    expect(warnings[0]).to.contain(name)
  })

  it('leaves room for the original under the upload limit', function () {
    const { settings, warnings } = read(
      { CONVERSION_PILOT_MAX_MB: '20' },
      { maxUploadSize: 12 * MIB }
    )
    expect(settings.maxBytes).to.equal(11 * MIB)
    expect(warnings[0]).to.contain('MAX_UPLOAD_SIZE')
    // the default already fits under the Institute's 12 MiB limit
    expect(read({}, { maxUploadSize: 12 * MIB }).settings.maxBytes).to.equal(10 * MIB)
  })

  it('takes a recognizer only as a JSON list of strings', function () {
    expect(
      read({ CONVERSION_PILOT_RECOGNIZER: '["/opt/recognizer/run", "--threads", "2"]' }).settings
        .recognizer
    ).to.deep.equal(['/opt/recognizer/run', '--threads', '2'])
    for (const value of ['/opt/recognizer/run --threads 2', '[]', '["ok", 2]', '{"run": "x"}', '[""]']) {
      const { settings, warnings } = read({ CONVERSION_PILOT_RECOGNIZER: value })
      expect(settings.recognizer).to.equal(null)
      expect(warnings[0]).to.contain('recognition stays unavailable')
    }
  })

  it('tells the browser only the limits and whether recognition is on', function () {
    const { settings } = read({
      CONVERSION_PILOT_ENABLED: 'true',
      CONVERSION_PILOT_RECOGNIZER: '["/opt/recognizer/run"]',
    })
    expect(publicSettings(settings)).to.deep.equal({
      maxBytes: 10 * MIB,
      maxPages: 10,
      recognition: true,
    })
    expect(publicSettings(read({}).settings).recognition).to.equal(false)
  })
})
