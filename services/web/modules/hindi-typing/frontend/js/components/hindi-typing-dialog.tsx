import {
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import { debugConsole } from '@/utils/debugging'
import { readKept, withChoice, writeKept } from '../choices-memory'
import { hindiInsertion, Insertion } from '../hindi-insertion'
import { hindiSetupChanges } from '../hindi-setup'
import { plainNukta } from '../letters'
import { checkPrinting, MainFile } from '../printing'
import { choicesFor } from '../transliterate'
import {
  applyEdit,
  choose,
  emptyField,
  Field,
  finishedText,
  keepTyped,
  switchDigits,
  TypedWord,
  wordAt,
} from '../typing-field'
import LetterPicture from './letter-picture'
import PrintCheck from './print-check'
import '../../stylesheets/hindi-typing.scss'

const FORM_ID = 'hindi-typing-form'
const MOST_UNDO = 200

// Kept until the page is left, so that closing the dialog loses nothing
let keptField: Field | null = null
export const forgetField = () => {
  keptField = null
}

export default function HindiTypingDialog({
  initial,
  compiler,
  readFile,
  readProject,
  onInsert,
  onCancel,
}: {
  /** Selected words to start with */
  initial: string
  compiler: string | undefined
  /** The open file as it is now */
  readFile: () => string
  readProject: () => Promise<MainFile | null>
  onInsert: (make: (doc: string, from: number, to: number) => Insertion) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [kept, setKept] = useState(readKept)
  const { chosen, digits, danda } = kept
  const [field, setField] = useState<Field>(() => {
    if (!initial) return keptField ?? emptyField
    return applyEdit(emptyField, initial, initial.length, kept)
  })
  // What a phone's keyboard shows while it still works on a word. The field
  // must not be changed under it, so the word is written when it is done.
  const [composing, setComposing] = useState<{
    text: string
    at: number
  } | null>(null)
  const [typing, setTyping] = useState(false)
  const [selection, setSelection] = useState<[number, number] | null>(null)
  const past = useRef<Field[]>([])
  const future = useRef<Field[]>([])
  const input = useRef<HTMLTextAreaElement>(null)
  const moveCursor = useRef(false)

  useEffect(() => {
    keptField = field
  }, [field])
  useEffect(() => writeKept(kept), [kept])

  // the browser puts the cursor at the end when the text is not the typed one
  useLayoutEffect(() => {
    if (!moveCursor.current || !input.current) return
    moveCursor.current = false
    input.current.setSelectionRange(field.at, field.at)
  }, [field])

  const change = (next: Field, isTyping = false) => {
    const last = past.current.at(-1)
    // one step back for a word, not for a letter
    const sameWord =
      isTyping && last !== undefined && typing && !/\s$/.test(next.text)
    if (!sameWord) past.current = [...past.current, field].slice(-MOST_UNDO)
    future.current = []
    moveCursor.current = true
    setSelection(null)
    setTyping(isTyping)
    setField(next)
  }

  const travel = (from: typeof past, to: typeof past) => {
    const next = from.current.pop()
    if (!next) return
    to.current.push(field)
    moveCursor.current = true
    setTyping(false)
    setField(next)
  }

  const edit = (text: string, at: number) => {
    const next = applyEdit(field, text, at, kept)
    change(next, wordAt(next) !== null && next.at >= field.at)
  }

  const live = useMemo(
    () =>
      composing ? applyEdit(field, composing.text, composing.at, kept) : field,
    [composing, field, kept]
  )
  const word = selection ? null : wordAt(live)
  const spelling = word ? plainNukta(live.text.slice(word.from, word.to)) : ''
  // what was chosen before comes first, and the order stays while choosing
  const chosenNow = useRef(chosen)
  chosenNow.current = chosen
  const typed = word?.typed
  const from = word?.from
  const choices = useMemo(
    () => (typed ? choicesFor(typed, chosenNow.current[typed]) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [typed, from]
  )

  const pick = (target: TypedWord, choice: string, stillTyping = false) => {
    setComposing(null)
    setKept(kept => ({
      ...kept,
      chosen: withChoice(kept.chosen, target.typed, choice),
    }))
    change(choose(live, target, choice), stillTyping)
    input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (command && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault()
      if (key === 'y' || event.shiftKey) travel(future, past)
      else travel(past, future)
    } else if (command && event.key === 'Enter') {
      event.preventDefault()
      if (ready) submit()
    } else if (
      (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
      !command &&
      !event.shiftKey &&
      !event.altKey &&
      typing &&
      word &&
      choices.length > 1
    ) {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : choices.length - 1
      const now = Math.max(0, choices.indexOf(spelling))
      pick(word, choices[(now + step) % choices.length], true)
    }
  }

  const typeKeys = useCallback(
    (keys: string) => {
      const element = input.current
      if (!element) return
      const { selectionStart, selectionEnd, value } = element
      edit(
        value.slice(0, selectionStart) + keys + value.slice(selectionEnd),
        selectionStart + keys.length
      )
      element.focus()
    },
    // edit uses what the last render knew
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [field, kept]
  )

  // ---- printing ----

  const [main, setMain] = useState<MainFile | null>(null)
  const [read, setRead] = useState(false)
  useEffect(() => {
    let current = true
    readProject()
      .catch(error => {
        debugConsole.error(error)
        return null
      })
      .then(found => {
        if (!current) return
        setMain(found)
        setRead(true)
      })
    return () => {
      current = false
    }
  }, [readProject])
  const printing = useMemo(
    () => checkPrinting(readFile(), compiler, main),
    [compiler, main, readFile]
  )
  const [addLines, setAddLines] = useState(true)

  const text = finishedText(live)
  const ready = text.trim() !== ''
  const isHindi = /[\u0900-\u097f]/.test(text)

  const make = useCallback(
    (doc: string, from: number, to: number) => {
      // the file may have changed since the dialog opened
      const { font, setup } = checkPrinting(doc, compiler, main)
      return hindiInsertion(
        doc,
        from,
        to,
        text,
        setup,
        font === 'here' && addLines && isHindi ? hindiSetupChanges(doc) : []
      )
    },
    [addLines, compiler, isHindi, main, text]
  )

  const latex = useMemo(() => {
    if (!ready) return ''
    return hindiInsertion('', 0, 0, text, printing.setup).changes[0].insert
  }, [printing, ready, text])

  const submit = () => {
    onInsert(make)
    keptField = null
  }

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="hindi-typing-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() => input.current ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('hindi_typing_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="hindi-typing" tabIndex={-1}>
        <form
          id={FORM_ID}
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            if (ready) submit()
          }}
        >
          <label htmlFor="hindi-typing-field">{t('hindi_typing_label')}</label>
          <textarea
            id="hindi-typing-field"
            ref={input}
            className="form-control hindi-typing-field"
            lang="hi"
            rows={2}
            value={composing ? composing.text : field.text}
            placeholder="namaste → नमस्ते"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="hindi-typing-help"
            onChange={event => {
              const { value, selectionStart } = event.target
              const native = event.nativeEvent as InputEvent
              if (native.isComposing) {
                setComposing({ text: value, at: selectionStart })
              } else {
                edit(value, selectionStart)
              }
            }}
            onCompositionEnd={event => {
              const { value, selectionStart } = event.currentTarget
              setComposing(null)
              edit(value, selectionStart)
            }}
            onSelect={event => {
              const { selectionStart, selectionEnd } = event.currentTarget
              if (composing || moveCursor.current) return
              setSelection(
                selectionStart === selectionEnd
                  ? null
                  : [selectionStart, selectionEnd]
              )
              if (selectionEnd !== field.at) {
                setTyping(false)
                setField(field => ({ ...field, at: selectionEnd }))
              }
            }}
            onKeyDown={onKeyDown}
          />
        </form>

        <div
          className="hindi-typing-choices"
          role="group"
          aria-label={t('hindi_typing_choices')}
        >
          {word && choices.length > 0 ? (
            <>
              {choices.map(choice => (
                <button
                  key={choice}
                  type="button"
                  lang="hi"
                  aria-pressed={choice === spelling}
                  onPointerDown={event => event.preventDefault()}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => pick(word, choice)}
                >
                  {choice}
                </button>
              ))}
              <button
                type="button"
                className="hindi-typing-keep"
                onPointerDown={event => event.preventDefault()}
                onMouseDown={event => event.preventDefault()}
                onClick={() => {
                  setComposing(null)
                  change(keepTyped(live, word))
                  input.current?.focus()
                }}
              >
                {t('hindi_typing_keep', { word: word.typed })}
              </button>
            </>
          ) : (
            <p>{t('hindi_typing_choices_empty')}</p>
          )}
        </div>
        <p id="hindi-typing-help" className="hindi-typing-quiet">
          {t('hindi_typing_help')}
        </p>

        <div className="hindi-typing-options">
          <OLFormCheckbox
            id="hindi-typing-digits"
            label={t('hindi_typing_digits')}
            checked={digits}
            onChange={event => {
              const on = event.target.checked
              setKept(kept => ({ ...kept, digits: on }))
              change(switchDigits(field, on))
            }}
          />
          <OLFormCheckbox
            id="hindi-typing-danda"
            label={t('hindi_typing_danda')}
            checked={danda}
            onChange={event => {
              const on = event.target.checked
              setKept(kept => ({ ...kept, danda: on }))
            }}
          />
          {Object.keys(chosen).length > 0 && (
            <OLButton
              variant="link"
              size="sm"
              onClick={() =>
                setKept(kept => ({ ...kept, chosen: Object.create(null) }))
              }
            >
              {t('hindi_typing_forget')}
            </OLButton>
          )}
        </div>

        {/* the main file may be another one, so wait for it */}
        {(read || printing.font === 'ready') && (
          <PrintCheck
            printing={printing}
            addLines={addLines}
            onAddLines={setAddLines}
          />
        )}

        <details className="hindi-typing-more" open={window.innerWidth > 767}>
          <summary>{t('hindi_typing_letters')}</summary>
          <p className="hindi-typing-quiet">{t('hindi_typing_letters_help')}</p>
          <LetterPicture onKeys={typeKeys} />
        </details>

        {latex && (
          <details className="hindi-typing-more">
            <summary>{t('latex_to_insert')}</summary>
            <pre data-testid="hindi-typing-code" tabIndex={0}>
              <code>{latex}</code>
            </pre>
          </details>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form={FORM_ID}
          disabled={!ready}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
