import sinon from 'sinon'

/** jsdom has no voices: what the browser would speak is written down here */
export class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null
  lang = ''
  rate = 1
  onstart?: () => void
  onend?: () => void
  onerror?: (event: { error: string }) => void
  constructor(public text: string) {}
}

export const voice = (
  name: string,
  lang: string,
  localService = true,
  isDefault = false
) =>
  ({
    name,
    lang,
    localService,
    default: isDefault,
    voiceURI: name,
  }) as SpeechSynthesisVoice

export const INDIAN = voice('Ravi', 'en-IN')
export const AMERICAN = voice('Zira', 'en-US', true, true)
export const HINDI = voice('Hemant', 'hi-IN')
export const ONLINE = voice('Google UK English', 'en-GB', false)

export class FakeSynth extends EventTarget {
  spoken: FakeUtterance[] = []
  speaking = false
  pending = false
  voices: SpeechSynthesisVoice[] = [ONLINE, AMERICAN, INDIAN, HINDI]
  getVoices = () => this.voices
  resume = sinon.stub()
  cancel = sinon.stub().callsFake(() => {
    this.speaking = false
  })

  speak = (utterance: FakeUtterance) => {
    this.spoken.push(utterance)
    this.speaking = true
    utterance.onstart?.()
  }

  get last() {
    return this.spoken[this.spoken.length - 1]
  }

  get texts() {
    return this.spoken.map(({ text }) => text)
  }

  finish() {
    this.speaking = false
    this.last.onend?.()
  }
}

/** Gives the page this voice box; the result puts the old one back */
export function installSpeech(synth: FakeSynth | undefined) {
  const names = ['speechSynthesis', 'SpeechSynthesisUtterance'] as const
  const scopes = [window, globalThis] as any[]
  const before = scopes.map(scope =>
    names.map(name => Object.getOwnPropertyDescriptor(scope, name))
  )
  const values = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: FakeUtterance,
  }
  for (const scope of scopes) {
    for (const name of names) {
      Object.defineProperty(scope, name, {
        value: values[name],
        configurable: true,
        writable: true,
      })
    }
  }
  return () => {
    scopes.forEach((scope, i) =>
      names.forEach((name, j) => {
        const old = before[i][j]
        if (old) Object.defineProperty(scope, name, old)
        else delete scope[name]
      })
    )
  }
}
