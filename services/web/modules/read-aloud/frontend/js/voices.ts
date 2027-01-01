/** English first and then Hindi, which most texts here are in */
export const LANGUAGES = ['en', 'hi'] as const

const HINDI_LETTERS = /[\u0900-\u097f]/g

export const languageOf = (voice: SpeechSynthesisVoice) =>
  voice.lang.slice(0, 2).toLowerCase()

/**
 * The voices that speak on this device. All others send the text to the maker
 * of the browser, so they are never offered and never used. English and Hindi
 * ones if there are any, or else all.
 */
export function localVoices(voices: SpeechSynthesisVoice[]) {
  const local = voices.filter(voice => voice.localService === true)
  const known = LANGUAGES.flatMap(language =>
    local.filter(voice => languageOf(voice) === language)
  )
  return known.length > 0 ? known : local
}

/** The chosen voice, or else the one that fits best, such as English (India) */
export function preferredVoice(
  voices: SpeechSynthesisVoice[],
  chosen: string | null
): SpeechSynthesisVoice | undefined {
  return (
    voices.find(voice => voice.voiceURI === chosen) ??
    voices.find(voice => /^en[-_]IN/i.test(voice.lang)) ??
    voices.find(voice => languageOf(voice) === 'en' && voice.default) ??
    voices[0]
  )
}

/** A Hindi sentence needs a Hindi voice: an English one leaves it out */
export function voiceFor(
  text: string,
  voices: SpeechSynthesisVoice[],
  chosen: string | null
) {
  const voice = preferredVoice(voices, chosen)
  const hindi = (text.match(HINDI_LETTERS) ?? []).length
  if (voice && languageOf(voice) !== 'hi' && hindi > text.length / 3) {
    return voices.find(other => languageOf(other) === 'hi') ?? voice
  }
  return voice
}

/** Browsers load their voices late, so wait for them a moment */
export function waitForVoices(
  synth: SpeechSynthesis,
  onVoices: (voices: SpeechSynthesisVoice[]) => void,
  patience = 2500
) {
  const report = () => onVoices(localVoices(synth.getVoices()))
  const timer = window.setTimeout(report, patience)
  const check = () => {
    if (localVoices(synth.getVoices()).length > 0) {
      window.clearTimeout(timer)
      report()
    }
  }
  synth.addEventListener?.('voiceschanged', check)
  check()
  return () => {
    window.clearTimeout(timer)
    synth.removeEventListener?.('voiceschanged', check)
  }
}
