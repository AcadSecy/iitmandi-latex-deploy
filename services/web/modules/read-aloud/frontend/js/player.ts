import type { Sentence } from './speakable'
import { splitForSpeech } from './sentences'

export type PlayerStatus = 'playing' | 'paused' | 'stopped' | 'failed'

export type PlayerState = {
  status: PlayerStatus
  /** The sentence being read, from 0 */
  index: number
  total: number
}

type PlayerOptions = {
  synth: SpeechSynthesis
  /** The sentences as they are now: others may have changed the text */
  refresh: (index: number) => { sentences: Sentence[]; index: number } | null
  /** A voice of this device, or undefined: then nothing is spoken */
  voiceFor: (text: string) => SpeechSynthesisVoice | undefined
  rate: () => number
  onSentence: (sentence: Sentence | null, byHand: boolean) => void
  onState: (state: PlayerState) => void
}

/** About 12 seconds at normal speed; Chrome goes silent after 15 */
const LONGEST_PART = 170
/** Some browsers lose what is spoken right after a cancel */
const AFTER_CANCEL = 60

/**
 * Speaks sentence after sentence, one part at a time. Pausing stops the speech
 * and playing starts the sentence again, because pause() of the browsers fails
 * on phones and after a longer break.
 */
export default class Player {
  state: PlayerState
  private parts: string[] = []
  private timer = 0
  // callbacks of an earlier sentence are ignored
  private turn = 0
  // Chrome forgets an utterance that nobody holds, with its end event
  speaking: SpeechSynthesisUtterance | null = null

  constructor(
    private sentences: Sentence[],
    private readonly options: PlayerOptions
  ) {
    this.state = { status: 'stopped', index: 0, total: sentences.length }
  }

  play() {
    if (this.state.status === 'playing') return
    this.update()
    this.start(Math.max(0, this.state.index), true)
  }

  pause() {
    if (this.state.status !== 'playing') return
    this.silence()
    this.setState({ status: 'paused' })
  }

  stop() {
    this.silence()
    this.options.onSentence(null, false)
    this.setState({ status: 'stopped', index: 0 })
  }

  /** To the next (1) or the previous (-1) sentence; goes on if it was reading */
  move(step: 1 | -1) {
    this.update()
    const { status, total } = this.state
    const index = this.state.index + step
    if (index < 0 || index >= total) return
    if (status === 'playing') {
      this.start(index, true)
      return
    }
    this.options.onSentence(this.sentences[index], true)
    this.setState({ status: 'paused', index })
  }

  /** Starts the sentence again with the new voice or speed */
  restart() {
    if (this.state.status !== 'playing') return
    this.update()
    this.start(Math.max(0, this.state.index), false)
  }

  private start(index: number, byHand: boolean) {
    this.silence()
    const sentence = this.sentences[index]
    if (!sentence) {
      this.stop()
      return
    }
    this.parts = splitForSpeech(
      sentence.text,
      LONGEST_PART * Math.min(1, this.options.rate())
    )
    this.setState({ status: 'playing', index })
    this.options.onSentence(sentence, byHand)
    this.later(() => this.speakPart(), AFTER_CANCEL)
  }

  private speakPart() {
    const { synth, voiceFor, rate } = this.options
    const text = this.parts[0]
    if (text === undefined) {
      this.goOn()
      return
    }
    const voice = voiceFor(this.sentences[this.state.index].text)
    if (!voice || voice.localService !== true) {
      this.fail()
      return
    }
    const turn = ++this.turn
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = rate()
    const finish = () => {
      if (turn !== this.turn) return
      window.clearTimeout(this.timer)
      this.parts.shift()
      this.speakPart()
    }
    utterance.onend = finish
    utterance.onerror = event => {
      if (turn !== this.turn) return
      // another page or program took the voice: wait for the student
      if (event.error === 'interrupted' || event.error === 'canceled') {
        this.pause()
      } else {
        this.fail()
      }
    }
    let started = false
    utterance.onstart = () => {
      started = true
    }
    this.speaking = utterance
    synth.resume()
    synth.speak(utterance)
    // Some voices never say that they have finished, and some phones do not
    // start until the student presses play.
    this.later(
      () => {
        if (started || synth.speaking) finish()
        else this.pause()
      },
      10000 + (text.length * 200) / utterance.rate
    )
  }

  private goOn() {
    this.update()
    const index = this.state.index + 1
    if (index < this.state.total) this.start(index, false)
    else this.stop()
  }

  private update() {
    const fresh = this.options.refresh(this.state.index)
    if (!fresh) return
    this.sentences = fresh.sentences
    this.setState({ index: fresh.index, total: fresh.sentences.length })
  }

  private fail() {
    this.silence()
    this.options.onSentence(null, false)
    this.setState({ status: 'failed' })
  }

  private silence() {
    this.turn++
    window.clearTimeout(this.timer)
    this.speaking = null
    this.options.synth.cancel()
  }

  private later(action: () => void, delay: number) {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(action, delay)
  }

  private setState(change: Partial<PlayerState>) {
    this.state = { ...this.state, ...change }
    this.options.onState(this.state)
  }
}
