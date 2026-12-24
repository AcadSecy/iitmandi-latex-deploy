// Settings of the conversion pilot (#91, #143, #144), read from the
// environment. PDF to LaTeX is off unless CONVERSION_PILOT_ENABLED=true, and
// PDF to Word unless PDF_TO_WORD_ENABLED=true; they share the limits. Every
// limit has a default and a range; a value outside the range falls back to the
// default with a warning, so a typo cannot lift a bound.
// doc/testing/conversion-pilot-143-144.md describes each one.

const MIB = 1024 * 1024

// name: [default, min, max]
const NUMBERS = {
  CONVERSION_PILOT_MAX_MB: [20, 1, 50],
  CONVERSION_PILOT_MAX_PAGES: [50, 1, 200],
  CONVERSION_PILOT_MAX_PIXELS: [500_000_000, 1_000_000, 2_000_000_000],
  CONVERSION_PILOT_TIMEOUT_SECONDS: [300, 30, 1800],
  CONVERSION_PILOT_MAX_JOBS: [2, 1, 16],
  CONVERSION_PILOT_MEMORY_MB: [1536, 768, 16384],
  CONVERSION_PILOT_CPUS: [2, 1, 8],
  CONVERSION_PILOT_REVIEW_MINUTES: [30, 5, 1440],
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
    warn(
      `${name}=${raw} is not a whole number from ${min} to ${max}; using ${fallback}`
    )
    return fallback
  }

  let maxBytes = number('CONVERSION_PILOT_MAX_MB') * MIB
  // An accepted draft becomes a project through the ZIP upload, with the
  // original inside it, so the original must leave room under that limit.
  if (options.maxUploadSize && maxBytes > options.maxUploadSize - MIB) {
    maxBytes = Math.max(MIB, options.maxUploadSize - MIB)
    if (env.CONVERSION_PILOT_MAX_MB?.trim()) {
      warn(
        `CONVERSION_PILOT_MAX_MB is lowered to ${(maxBytes / MIB).toFixed(1)} MiB to stay 1 MiB under MAX_UPLOAD_SIZE`
      )
    }
  }

  const isOn = name => env[name]?.trim().toLowerCase() === 'true'
  const latex = isOn('CONVERSION_PILOT_ENABLED')
  const word = isOn('PDF_TO_WORD_ENABLED')
  return {
    enabled: latex || word,
    latex,
    word,
    maxBytes,
    maxPages: number('CONVERSION_PILOT_MAX_PAGES'),
    maxPixels: number('CONVERSION_PILOT_MAX_PIXELS'),
    timeoutSeconds: number('CONVERSION_PILOT_TIMEOUT_SECONDS'),
    maxJobs: number('CONVERSION_PILOT_MAX_JOBS'),
    memoryMb: number('CONVERSION_PILOT_MEMORY_MB'),
    reviewMinutes: number('CONVERSION_PILOT_REVIEW_MINUTES'),
    cpus: number('CONVERSION_PILOT_CPUS'),
    // What the container may print: a preview of each page and the result
    maxOutputMb: 256,
  }
}

/** What the browser needs to offer and describe the conversions before an upload */
export function publicSettings(settings) {
  return {
    latex: settings.latex,
    word: settings.word,
    maxBytes: settings.maxBytes,
    maxPages: settings.maxPages,
  }
}
