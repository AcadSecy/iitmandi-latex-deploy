// Settings of the conversion pilot (#91, #143, #144), read from the
// environment. The pilot is off unless CONVERSION_PILOT_ENABLED=true. Every
// limit has a default and a range; a value outside the range falls back to the
// default with a warning, so a typo cannot lift a bound.
// doc/testing/conversion-pilot-143-144.md describes each one.

const MIB = 1024 * 1024

// name: [default, min, max]
const NUMBERS = {
  CONVERSION_PILOT_MAX_MB: [10, 1, 50],
  CONVERSION_PILOT_MAX_PAGES: [10, 1, 50],
  CONVERSION_PILOT_MAX_PIXELS: [100_000_000, 1_000_000, 500_000_000],
  CONVERSION_PILOT_TIMEOUT_SECONDS: [120, 10, 1800],
  CONVERSION_PILOT_MAX_JOBS: [2, 1, 16],
  CONVERSION_PILOT_MEMORY_MB: [1024, 256, 16384],
  CONVERSION_PILOT_REVIEW_MINUTES: [30, 5, 1440],
  CONVERSION_PILOT_RECOGNIZER_MEMORY_MB: [4096, 256, 65536],
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ maxUploadSize?: number, warn?: (message: string) => void }} [options]
 */
export function readConversionPilotSettings(env, options = {}) {
  const warn = options.warn || (() => {})
  const number = name => {
    const [fallback, min, max] = NUMBERS[name]
    const raw = env[name]?.trim()
    if (!raw) return fallback
    const value = Number(raw)
    if (Number.isInteger(value) && value >= min && value <= max) return value
    warn(`${name}=${raw} is not a whole number from ${min} to ${max}; using ${fallback}`)
    return fallback
  }

  let maxBytes = number('CONVERSION_PILOT_MAX_MB') * MIB
  // An accepted draft becomes a project through the ZIP upload, with the
  // original inside it, so the original must leave room under that limit.
  if (options.maxUploadSize && maxBytes > options.maxUploadSize - MIB) {
    maxBytes = Math.max(MIB, options.maxUploadSize - MIB)
    warn(
      `CONVERSION_PILOT_MAX_MB is lowered to ${(maxBytes / MIB).toFixed(1)} MiB to stay 1 MiB under MAX_UPLOAD_SIZE`
    )
  }

  let recognizer = null
  const command = env.CONVERSION_PILOT_RECOGNIZER?.trim()
  if (command) {
    try {
      const argv = JSON.parse(command)
      if (
        Array.isArray(argv) &&
        argv.length > 0 &&
        argv.every(part => typeof part === 'string' && part.length > 0)
      ) {
        recognizer = argv
      }
    } catch {}
    if (!recognizer) {
      warn(
        'CONVERSION_PILOT_RECOGNIZER must be a JSON list of strings, such as ["/opt/recognizer/run", "--threads", "2"]; recognition stays unavailable'
      )
    }
  }

  return {
    enabled: env.CONVERSION_PILOT_ENABLED?.trim().toLowerCase() === 'true',
    maxBytes,
    maxPages: number('CONVERSION_PILOT_MAX_PAGES'),
    maxPixels: number('CONVERSION_PILOT_MAX_PIXELS'),
    timeoutSeconds: number('CONVERSION_PILOT_TIMEOUT_SECONDS'),
    maxJobs: number('CONVERSION_PILOT_MAX_JOBS'),
    memoryMb: number('CONVERSION_PILOT_MEMORY_MB'),
    reviewMinutes: number('CONVERSION_PILOT_REVIEW_MINUTES'),
    recognizer,
    recognizerMemoryMb: number('CONVERSION_PILOT_RECOGNIZER_MEMORY_MB'),
    python: env.CONVERSION_PILOT_PYTHON?.trim() || 'python3',
  }
}

/** What the browser needs to describe the pilot before an upload */
export function publicSettings(settings) {
  return {
    maxBytes: settings.maxBytes,
    maxPages: settings.maxPages,
    recognition: Boolean(settings.recognizer),
  }
}
