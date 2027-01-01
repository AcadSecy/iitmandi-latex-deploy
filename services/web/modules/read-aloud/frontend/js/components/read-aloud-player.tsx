import { ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpeakerSlash,
  Stop,
  X,
} from '@phosphor-icons/react'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import Player, { type PlayerState } from '../player'
import {
  beginReading,
  currentReading,
  endReading,
  sentencesAreFresh,
  showSentence,
} from '../reading-field'
import { rangeAtCursor, speakable } from '../speakable'
import { languageOf, preferredVoice, voiceFor, waitForVoices } from '../voices'
import '../../stylesheets/read-aloud.scss'

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]

type ReadAloudPlayerProps = {
  onClose: () => void
  /** Another file is open: close, but leave the focus where it is */
  onLeave: () => void
}

/** The player below the text. It starts to read as soon as it opens. */
export default function ReadAloudPlayer({
  onClose,
  onLeave,
}: ReadAloudPlayerProps) {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const editorState = useCodeMirrorStateContext()
  const [dom] = useState(() => {
    const element = document.createElement('div')
    element.className = 'read-aloud-panel'
    return element
  })
  const [voices, setVoices] = useState<SpeechSynthesisVoice[] | null>(null)
  const [playing, setPlaying] = useState<PlayerState | null>(null)
  const [nothing, setNothing] = useState(false)
  const [chosen, setChosen] = usePersistedState<string | null>(
    'read-aloud-voice',
    null
  )
  const [speed, setSpeed] = usePersistedState<number>('read-aloud-speed', 1)
  const playerRef = useRef<Player | null>(null)
  const rate = SPEEDS.includes(speed) ? speed : 1

  // what the player asks for at each sentence
  const settings = useRef({ chosen, rate })
  settings.current = { chosen, rate }

  useEffect(() => {
    const synth = window.speechSynthesis as SpeechSynthesis | undefined
    const source = view.state.doc.toString()
    const { from, to, empty } = view.state.selection.main
    const range = empty ? rangeAtCursor(source, from) : { from, to }
    beginReading(view, range ?? { from, to }, dom)
    const { sentences } = range ? speakable(source, range) : { sentences: [] }

    let player: Player | null = null
    let stopWaiting = () => {}
    if (sentences.length === 0) {
      setNothing(true)
    } else if (!synth) {
      setVoices([])
    } else {
      stopWaiting = waitForVoices(synth, found => {
        setVoices(found)
        if (player || found.length === 0) return
        player = new Player(sentences, {
          synth,
          refresh: index => {
            const reading = currentReading(view.state)
            if (!reading?.changed) return null
            const fresh = speakable(view.state.doc.toString(), reading.range)
            sentencesAreFresh(view)
            const { sentences } = fresh
            const end = reading.sentence?.to
            return {
              sentences,
              index:
                end === undefined
                  ? Math.min(index, sentences.length - 1)
                  : sentences.filter(({ from }) => from < end).length - 1,
            }
          },
          voiceFor: text =>
            voiceFor(
              text,
              // asked again each time, never one that is not of this device
              synth.getVoices().filter(({ localService }) => localService),
              settings.current.chosen ??
                preferredVoice(found, null)?.voiceURI ??
                null
            ),
          rate: () => settings.current.rate,
          onSentence: (sentence, byHand) =>
            showSentence(view, sentence, byHand),
          onState: setPlaying,
        })
        playerRef.current = player
        player.play()
      })
    }

    const silence = () => player?.stop()
    window.addEventListener('pagehide', silence)
    return () => {
      window.removeEventListener('pagehide', silence)
      stopWaiting()
      player?.stop()
      playerRef.current = null
      endReading(view)
    }
  }, [dom, view])

  // another file replaces the state of the editor, and the player with it
  const isHere = currentReading(editorState) !== undefined
  const wasHere = useRef(false)
  useEffect(() => {
    if (wasHere.current && !isHere) onLeave()
    wasHere.current ||= isHere
  }, [isHere, onLeave])

  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) firstRender.current = false
    else playerRef.current?.restart()
  }, [chosen, rate])

  // The toolbox or the palette gives the focus back to where it was: take it
  // after that, so that the space bar stops the voice at once. But never from
  // somebody who types again, and not when the browser finds more voices.
  const writing = useRef(false)
  useEffect(() => {
    const isWriting = () => {
      writing.current = true
    }
    const events = ['keydown', 'pointerdown'] as const
    for (const name of events) view.contentDOM.addEventListener(name, isWriting)
    return () => {
      for (const name of events)
        view.contentDOM.removeEventListener(name, isWriting)
    }
  }, [view])
  const isReady = nothing || voices !== null
  useEffect(() => {
    if (!isReady) return
    const timers = [100, 400].map(delay =>
      window.setTimeout(() => {
        if (!writing.current && !dom.contains(document.activeElement)) {
          dom.querySelector<HTMLElement>('[data-first]')?.focus()
        }
      }, delay)
    )
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [dom, isReady])

  const player = playerRef.current
  const isPlaying = playing?.status === 'playing'
  const problem = nothing
    ? t('read_aloud_nothing')
    : voices?.length === 0
      ? null
      : playing?.status === 'failed'
        ? t('read_aloud_failed')
        : null
  const noVoice = voices?.length === 0 && !nothing

  let content: ReactNode
  if (nothing || noVoice) {
    content = (
      <>
        <SpeakerSlash size={24} className="read-aloud-icon" aria-hidden />
        <div className="read-aloud-message" role="status">
          {noVoice ? (
            <>
              <strong>{t('read_aloud_no_voice')}</strong>
              <p>{t('read_aloud_no_voice_why')}</p>
              <p>{t('read_aloud_no_voice_help')}</p>
            </>
          ) : (
            problem
          )}
        </div>
      </>
    )
  } else if (!voices || !playing || !player) {
    content = (
      <>
        <SpeakerHigh size={24} className="read-aloud-icon" aria-hidden />
        <div className="read-aloud-message" role="status">
          {t('read_aloud_loading')}
        </div>
      </>
    )
  } else {
    const current = Math.max(0, playing.index)
    content = (
      <>
        <div className="read-aloud-buttons">
          <PlayerButton
            label={t('read_aloud_previous')}
            disabled={current === 0}
            onClick={() => player.move(-1)}
          >
            <SkipBack size={20} weight="fill" />
          </PlayerButton>
          <PlayerButton
            first
            className="read-aloud-play"
            label={isPlaying ? t('read_aloud_pause') : t('read_aloud_play')}
            onClick={() => (isPlaying ? player.pause() : player.play())}
          >
            {isPlaying ? (
              <Pause size={20} weight="fill" />
            ) : (
              <Play size={20} weight="fill" />
            )}
          </PlayerButton>
          <PlayerButton
            label={t('read_aloud_next')}
            disabled={current >= playing.total - 1}
            onClick={() => player.move(1)}
          >
            <SkipForward size={20} weight="fill" />
          </PlayerButton>
          <PlayerButton
            label={t('read_aloud_stop')}
            disabled={playing.status === 'stopped'}
            onClick={() => player.stop()}
          >
            <Stop size={20} weight="fill" />
          </PlayerButton>
        </div>
        <span className="read-aloud-position">
          {t('read_aloud_position', {
            current: current + 1,
            total: playing.total,
          })}
        </span>
        {problem && (
          <span className="read-aloud-problem" role="status">
            {problem}
          </span>
        )}
        <div className="read-aloud-choices">
          <OLFormSelect
            size="sm"
            className="read-aloud-speed"
            aria-label={t('read_aloud_speed')}
            title={t('read_aloud_speed')}
            value={rate}
            onChange={event => setSpeed(Number(event.target.value))}
          >
            {SPEEDS.map(value => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </OLFormSelect>
          <VoiceSelect voices={voices} chosen={chosen} onChoose={setChosen} />
        </div>
      </>
    )
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  return createPortal(
    /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */
    <section
      className="read-aloud"
      aria-label={t('read_aloud')}
      onKeyDown={handleKeyDown}
    >
      {content}
      <PlayerButton
        className="read-aloud-close"
        first={nothing || noVoice}
        label={t('read_aloud_close')}
        onClick={onClose}
      >
        <X size={20} />
      </PlayerButton>
    </section>,
    dom
  )
}

function PlayerButton({
  label,
  first,
  disabled,
  className = '',
  onClick,
  children,
}: {
  label: string
  /** Gets the focus when the player opens */
  first?: boolean
  disabled?: boolean
  className?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <OLTooltip
      id={`read-aloud-${label}`}
      description={label}
      overlayProps={{ placement: 'top' }}
    >
      {/* a tooltip takes the focus from what it stands on once that is pressed */}
      <span className={`read-aloud-place ${className}`}>
        <button
          type="button"
          className="read-aloud-button"
          aria-label={label}
          // not "disabled", which would lose the focus at the last sentence
          aria-disabled={disabled || undefined}
          data-first={first || undefined}
          onClick={disabled ? undefined : onClick}
        >
          {children}
        </button>
      </span>
    </OLTooltip>
  )
}

function VoiceSelect({
  voices,
  chosen,
  onChoose,
}: {
  voices: SpeechSynthesisVoice[]
  chosen: string | null
  onChoose: (voiceURI: string) => void
}) {
  const { t } = useTranslation()
  const groups = [
    { language: 'en', label: t('read_aloud_english') },
    { language: 'hi', label: t('read_aloud_hindi') },
  ].filter(({ language }) =>
    voices.some(voice => languageOf(voice) === language)
  )
  const option = (voice: SpeechSynthesisVoice) => (
    <option key={voice.voiceURI} value={voice.voiceURI}>
      {voice.name}
    </option>
  )
  return (
    <OLFormSelect
      size="sm"
      className="read-aloud-voice"
      aria-label={t('read_aloud_voice')}
      title={t('read_aloud_voice')}
      value={preferredVoice(voices, chosen)?.voiceURI}
      onChange={event => onChoose(event.target.value)}
    >
      {groups.length === 0
        ? voices.map(option)
        : groups.map(({ language, label }) => (
            <optgroup key={language} label={label}>
              {voices
                .filter(voice => languageOf(voice) === language)
                .map(option)}
            </optgroup>
          ))}
    </OLFormSelect>
  )
}
