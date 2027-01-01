import {
  KeyboardEvent,
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  ArrowRight,
  Check,
  Equals,
  Lightbulb,
  NotEquals,
  SkipForward,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { debugConsole } from '@/utils/debugging'
import { compareDrawings, Comparison } from '../compare'
import { COMMANDS } from '../content/commands'
import type { Formula } from '../content/formulas'
import { commandNote, formulaName } from '../content/texts'
import { MAX_MARKS } from '../daily'
import {
  insertKey,
  MAX_LENGTH,
  refusedCommand,
  withoutDelimiters,
} from '../tex-input'
import { typesetGoal, typesetWritten } from '../typeset'
import { DrawnMath, MathView } from './math-view'

const KEYS = ['\\', '{', '}', '^', '_', '\\frac', '\\sqrt', '&']
const KEY_NAMES: Record<string, string> = {
  '\\': 'latex_practice_key_backslash',
  '{': 'latex_practice_key_open_brace',
  '}': 'latex_practice_key_close_brace',
  '^': 'latex_practice_key_caret',
  _: 'latex_practice_key_underscore',
  '&': 'latex_practice_key_ampersand',
}

type Checked = {
  preview: Element | null
  /** Of the preview, so that it also counts what is not finished */
  comparison: Comparison | null
  more: boolean
  error: string | null
  unknown: string | null
  refused: string | null
  solved: boolean
}

const NOTHING: Checked = {
  preview: null,
  comparison: null,
  more: false,
  error: null,
  unknown: null,
  refused: null,
  solved: false,
}

type Round = {
  id: string
  value: string
  checked: Checked
  /** 0 nothing, 1 the hint, 2 the answer */
  help: 0 | 1 | 2
  marks: number | null
}

const newRound = (id: string): Round => ({
  id,
  value: '',
  checked: NOTHING,
  help: 0,
  marks: null,
})

async function check(value: string, goalTex: string): Promise<Checked> {
  const tex = withoutDelimiters(value)
  if (!tex) return NOTHING
  const refused = refusedCommand(tex)
  if (refused) return { ...NOTHING, refused }
  const [goal, written] = await Promise.all([
    typesetGoal(goalTex),
    typesetWritten(tex),
  ])
  const { preview, error, unknown } = written
  const drawing = preview?.drawing ?? []
  const comparison = compareDrawings(goal.drawing, drawing)
  return {
    preview: preview?.element ?? null,
    error,
    unknown,
    refused: null,
    comparison,
    more: drawing.length > goal.drawing.length,
    solved: !error && !unknown && comparison.match === 'same',
  }
}

/**
 * One formula to write: how it should look, how the player's version looks,
 * and the box to type in. Reports as soon as both look the same.
 */
export default function FormulaPlay({
  formula,
  withHelp = true,
  onSolved,
  onSkip,
  onNext,
  nextLabel,
  top,
}: {
  formula: Formula
  /** Whether there is a hint and the answer to look at */
  withHelp?: boolean
  /** 3 marks without help, 2 after the hint, 1 after the answer */
  onSolved: (marks: number) => void
  onSkip: () => void
  onNext: () => void
  nextLabel: string
  /** What stands above the formula, such as the progress of the level */
  top?: ReactNode
}) {
  const { t } = useTranslation()
  const [round, setRound] = useState(() => newRound(formula.id))
  // the box stays on the page for the next formula, as a phone would close its
  // keyboard when it went away
  if (round.id !== formula.id) setRound(newRound(formula.id))
  const { value, checked, help, marks } = round
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const cursorRef = useRef<number | null>(null)
  const latestRef = useRef(0)
  const onSolvedRef = useRef(onSolved)
  onSolvedRef.current = onSolved
  const solved = marks !== null

  const update = useCallback(
    (change: Partial<Round>) => setRound(round => ({ ...round, ...change })),
    []
  )

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useLayoutEffect(() => {
    if (cursorRef.current === null) return
    inputRef.current?.setSelectionRange(cursorRef.current, cursorRef.current)
    cursorRef.current = null
  }, [value])

  useEffect(() => {
    const turn = ++latestRef.current
    if (solved) return
    check(value, formula.tex)
      .then(checked => {
        if (turn !== latestRef.current) return
        if (checked.solved) {
          const marks = MAX_MARKS - help
          update({ checked, marks })
          onSolvedRef.current(marks)
        } else update({ checked })
      })
      .catch(debugConsole.error)
    // help only counts when the formula is solved
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, formula, update])
  useEffect(
    () => () => {
      latestRef.current++
    },
    []
  )

  const pressKey = (key: string) => {
    const input = inputRef.current
    if (!input || solved) return
    const next = insertKey(value, input.selectionStart, input.selectionEnd, key)
    cursorRef.current = next.cursor
    update({ value: next.value })
    input.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    if (solved) {
      event.preventDefault()
      onNext()
    } else if (!event.shiftKey && !value.includes('\\begin')) {
      // a new line only helps in a matrix
      event.preventDefault()
    }
  }

  const { comparison, refused, unknown, error } = checked
  const message = solved
    ? t('latex_practice_solved')
    : !value.trim()
      ? t('latex_practice_write_it')
      : refused
        ? t('latex_practice_not_needed', { command: refused })
        : unknown
          ? t('latex_practice_unknown_command', { command: unknown })
          : error
            ? t('latex_practice_not_complete', { message: error })
            : comparison?.match === 'symbols'
              ? t('latex_practice_look_at_places')
              : comparison && comparison.found === comparison.total
                ? checked.more
                  ? t('latex_practice_too_much')
                  : t('latex_practice_look_at_places')
                : comparison
                  ? t('latex_practice_symbols_there', {
                      found: comparison.found,
                      total: comparison.total,
                    })
                  : ''
  const share = solved
    ? 1
    : comparison
      ? Math.min(0.94, comparison.found / comparison.total)
      : null

  return (
    <div
      className={classNames('latex-practice-play', {
        'latex-practice-play-solved': solved,
        'latex-practice-play-helped': help > 0 && !solved,
      })}
    >
      {top}
      <h3 className="latex-practice-name">{formulaName(t, formula)}</h3>
      <div className="latex-practice-panels">
        <div className="latex-practice-panel">
          <div className="latex-practice-panel-label">
            {t('latex_practice_goal')}
          </div>
          <div className="latex-practice-panel-math">
            <MathView tex={formula.tex} />
          </div>
        </div>
        <div className="latex-practice-relation" aria-hidden="true">
          {solved ? (
            <Check weight="bold" size={20} />
          ) : !error && comparison && comparison.found === comparison.total ? (
            <Equals weight="bold" size={20} />
          ) : (
            <NotEquals weight="bold" size={20} />
          )}
        </div>
        <div className="latex-practice-panel latex-practice-panel-own">
          <div className="latex-practice-panel-label">
            {t('latex_practice_yours')}
          </div>
          <div
            className={classNames('latex-practice-panel-math', {
              'latex-practice-unfinished': Boolean(error),
            })}
          >
            <DrawnMath element={checked.preview} />
          </div>
        </div>
      </div>
      <div className="latex-practice-typing">
        <textarea
          ref={inputRef}
          className="form-control latex-practice-input"
          aria-label={t('latex_practice_input_label')}
          placeholder={t('latex_practice_input_placeholder')}
          rows={2}
          maxLength={MAX_LENGTH}
          value={value}
          onChange={event => {
            if (!solved) update({ value: event.target.value })
          }}
          onKeyDown={onKeyDown}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          translate="no"
        />
        <div
          className="latex-practice-meter"
          aria-hidden="true"
          style={{ transform: `scaleX(${share ?? 0})` }}
        />
      </div>
      {!solved && (
        <div
          className="latex-practice-keys"
          role="group"
          aria-label={t('latex_practice_keys')}
        >
          {KEYS.map(key => (
            <button
              key={key}
              type="button"
              className="latex-practice-key"
              aria-label={KEY_NAMES[key] ? t(KEY_NAMES[key]) : key}
              // the box keeps the focus, so the phone keeps its keyboard
              onPointerDown={event => event.preventDefault()}
              onMouseDown={event => event.preventDefault()}
              onClick={() => pressKey(key)}
            >
              {key}
            </button>
          ))}
        </div>
      )}
      {solved ? (
        <div className="latex-practice-result">
          <Check
            weight="bold"
            size={20}
            className="latex-practice-result-icon"
          />
          <div className="latex-practice-result-text">
            <div>
              <span className="visually-hidden">
                {t('latex_practice_usual_spelling')}{' '}
              </span>
              <code>{formula.tex}</code>
            </div>
            <p>{commandNote(t, formula.commands[0])}</p>
          </div>
        </div>
      ) : (
        help > 0 && (
          <div className="latex-practice-hint" role="status">
            {formula.commands.map(name => (
              <div key={name} className="latex-practice-hint-command">
                <code>{COMMANDS[name].usage}</code>
                <span className="latex-practice-hint-example">
                  <MathView tex={COMMANDS[name].example} />
                </span>
                <span className="latex-practice-hint-note">
                  {commandNote(t, name)}
                </span>
              </div>
            ))}
            {help === 2 && (
              <div className="latex-practice-answer">
                {t('latex_practice_answer_type_it')} <code>{formula.tex}</code>
              </div>
            )}
          </div>
        )
      )}
      <div className="latex-practice-actions">
        <div className="latex-practice-message" role="status">
          {message}
        </div>
        {solved ? (
          <OLButton
            variant="primary"
            onClick={onNext}
            onMouseDown={event => event.preventDefault()}
            trailingIcon={<ArrowRight weight="bold" size={16} />}
          >
            {nextLabel}
          </OLButton>
        ) : (
          <>
            {withHelp && help < 2 && (
              <OLButton
                variant="secondary"
                onClick={() => {
                  update({ help: help === 0 ? 1 : 2 })
                  inputRef.current?.focus()
                }}
                onMouseDown={event => event.preventDefault()}
                leadingIcon={<Lightbulb size={18} />}
              >
                {help === 0
                  ? t('latex_practice_hint')
                  : t('latex_practice_show_answer')}
              </OLButton>
            )}
            <OLButton
              variant="ghost"
              onClick={() => {
                onSkip()
                inputRef.current?.focus()
              }}
              onMouseDown={event => event.preventDefault()}
              leadingIcon={<SkipForward size={18} />}
            >
              {t('latex_practice_skip')}
            </OLButton>
          </>
        )}
      </div>
    </div>
  )
}
