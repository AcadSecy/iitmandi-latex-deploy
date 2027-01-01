import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Flag, PencilSimple } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import { isDay, parseWords, type Goal, type GoalState } from '../progress'
import { useShown } from '../use-shown'

export default function GoalPanel({
  goal,
  state,
  total,
  addedToday,
  today,
  editing,
  setEditing,
  onChange,
}: {
  goal: Goal | null
  state: GoalState | null
  total: number
  addedToday: number
  today: string
  editing: boolean
  setEditing: (editing: boolean) => void
  onChange: (goal: Goal | null) => void
}) {
  const { t } = useTranslation()
  const shown = useShown()
  const button = useRef<HTMLButtonElement>(null)
  // The form takes the focus with it when it goes away
  const wasEditing = useRef(editing)
  useEffect(() => {
    if (wasEditing.current && !editing) button.current?.focus()
    wasEditing.current = editing
  }, [editing])

  if (editing) {
    return (
      <GoalForm
        goal={goal}
        today={today}
        onCancel={() => setEditing(false)}
        onChange={goal => {
          onChange(goal)
          setEditing(false)
        }}
      />
    )
  }
  if (!goal || !state) {
    return (
      <>
        <OLButton
          ref={button}
          variant="secondary"
          onClick={() => setEditing(true)}
          leadingIcon={<Flag aria-hidden />}
        >
          {t('section_words_set_goal')}
        </OLButton>
        <p className="section-words-hint">{t('section_words_goal_hint')}</p>
      </>
    )
  }

  const words = { words: shown.number(total), goal: shown.number(goal.words) }
  const date = goal.due ? shown.date(goal.due) : ''
  const lines: string[] = []
  if (!state.done) {
    lines.push(
      t('section_words_goal_left', {
        count: state.left,
        left: shown.number(state.left),
      })
    )
    if (state.days === 0) lines.push(t('section_words_goal_passed', { date }))
    else if (state.days === 1) lines.push(t('section_words_goal_due_today'))
    else if (state.perDay) {
      lines.push(
        t('section_words_goal_per_day', {
          words: shown.number(state.perDay),
          date,
        })
      )
    }
  }
  const early = state.done && goal.due && state.days! > 0
  const todayWords = {
    added: shown.number(Math.max(0, addedToday)),
    words: shown.number(state.perDay ?? 0),
  }

  return (
    <div className="section-words-goal">
      <div className="section-words-goal-line">
        <span>{t('section_words_goal_progress', words)}</span>
        <span>{shown.share(Math.floor(state.share * 100) / 100)}</span>
        <button
          type="button"
          ref={button}
          className="section-words-icon"
          onClick={() => setEditing(true)}
          aria-label={t('section_words_change_goal')}
          title={t('section_words_change_goal')}
        >
          <PencilSimple aria-hidden />
        </button>
      </div>
      <div
        className={`section-words-track ${state.done ? 'is-done' : ''}`}
        role="progressbar"
        aria-label={t('section_words_goal')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(state.share * 100)}
        aria-valuetext={t('section_words_goal_progress', words)}
      >
        <span style={{ width: `${state.share * 100}%` }} />
      </div>
      {state.done ? (
        <p className="section-words-good">
          <CheckCircle weight="fill" aria-hidden />
          {early
            ? t('section_words_goal_done_until', { date })
            : t('section_words_goal_done')}
        </p>
      ) : (
        <p className={state.days === 0 ? 'section-words-late' : undefined}>
          {lines.join(' · ')}
        </p>
      )}
      {state.perDay !== null &&
        (addedToday >= state.perDay ? (
          <p className="section-words-good">
            <CheckCircle weight="fill" aria-hidden />
            {t('section_words_goal_today_done', todayWords)}
          </p>
        ) : (
          <p>{t('section_words_goal_today', todayWords)}</p>
        ))}
    </div>
  )
}

function GoalForm({
  goal,
  today,
  onChange,
  onCancel,
}: {
  goal: Goal | null
  today: string
  onChange: (goal: Goal | null) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [words, setWords] = useState(goal ? String(goal.words) : '')
  const [due, setDue] = useState(goal?.due ?? '')
  const [invalid, setInvalid] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const save = (event: FormEvent) => {
    event.preventDefault()
    const number = parseWords(words)
    if (!number) {
      setInvalid(true)
      input.current?.focus()
      return
    }
    onChange({ words: number, due: isDay(due) ? due : null })
  }

  return (
    <form className="section-words-form" onSubmit={save} noValidate>
      <OLFormGroup controlId={`${id}-words`}>
        <OLFormLabel>{t('section_words_goal_words')}</OLFormLabel>
        <OLFormControl
          ref={input}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={words}
          isInvalid={invalid}
          aria-describedby={invalid ? `${id}-invalid` : undefined}
          onChange={event => {
            setWords(event.target.value)
            setInvalid(false)
          }}
        />
        {invalid && (
          <OLFormFeedback type="invalid">
            <span id={`${id}-invalid`}>{t('section_words_goal_invalid')}</span>
          </OLFormFeedback>
        )}
      </OLFormGroup>
      <OLFormGroup controlId={`${id}-due`}>
        <OLFormLabel>{t('section_words_goal_due')}</OLFormLabel>
        <OLFormControl
          type="date"
          min={today}
          max="9999-12-31"
          value={due}
          onChange={event => setDue(event.target.value)}
        />
      </OLFormGroup>
      <div className="section-words-form-buttons">
        <OLButton type="submit" variant="primary" size="sm">
          {t('save')}
        </OLButton>
        <OLButton variant="secondary" size="sm" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        {goal && (
          <OLButton variant="ghost" size="sm" onClick={() => onChange(null)}>
            {t('section_words_remove')}
          </OLButton>
        )}
      </div>
    </form>
  )
}
