import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, TextUnderline, X } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  hasParts,
  Kind,
  MOST_OPTIONS,
  newOption,
  newPart,
  Option,
  Part,
  Question,
  Space,
  SpaceLook,
} from '../paper'
import type { TextProblem } from '../typed-text'
import Field, { NumberField } from './field'

export type ProblemOf = (id: string, field: string) => TextProblem | undefined

export function useKindNames(): Record<Kind, string> {
  const { t } = useTranslation()
  return {
    open: t('question_paper_kind_open'),
    choice: t('question_paper_kind_choice'),
    truefalse: t('question_paper_kind_truefalse'),
    blank: t('question_paper_kind_blank'),
  }
}

const focusSoon = (place: string) => {
  const focus = () => {
    const field = document.querySelector<HTMLElement>(`[data-place="${place}"]`)
    field?.focus()
    return field !== null
  }
  // a new field is there a moment later
  if (!focus()) window.setTimeout(focus)
}

function SpaceFields({
  space,
  onChange,
}: {
  space: Space
  onChange: (space: Space) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="question-paper-space-fields">
      <div className="question-paper-field">
        <label htmlFor={id}>{t('question_paper_space')}</label>
        <OLFormSelect
          id={id}
          value={space.look}
          onChange={event =>
            onChange({ ...space, look: event.target.value as SpaceLook })
          }
        >
          <option value="none">{t('question_paper_space_none')}</option>
          <option value="blank">{t('question_paper_space_blank')}</option>
          <option value="lines">{t('question_paper_space_lines')}</option>
          <option value="box">{t('question_paper_space_box')}</option>
        </OLFormSelect>
      </div>
      {space.look !== 'none' && (
        <NumberField
          label={t('question_paper_space_height')}
          value={space.cm}
          min={1}
          max={22}
          step={0.5}
          unit="cm"
          onChange={cm => onChange({ ...space, cm })}
        />
      )}
    </div>
  )
}

/** The fields of one question */
export default function QuestionForm({
  question,
  problemOf,
  isStrict,
  onChange,
}: {
  question: Question
  problemOf: ProblemOf
  isStrict: boolean
  onChange: (question: Question) => void
}) {
  const { t } = useTranslation()
  const kindNames = useKindNames()
  const kindId = useId()
  const textRef = useRef<HTMLTextAreaElement & HTMLInputElement>(null)
  const { id, kind, options, parts, space } = question
  const isSplit = hasParts(question)
  const set = (change: Partial<Question>) =>
    onChange({ ...question, ...change })
  const setOption = (id: string, change: Partial<Option>) =>
    set({
      options: options.map(option =>
        option.id === id ? { ...option, ...change } : option
      ),
    })
  const setPart = (id: string, change: Partial<Part>) =>
    set({
      parts: parts.map(part =>
        part.id === id ? { ...part, ...change } : part
      ),
    })

  const addOption = () => {
    const option = newOption()
    set({ options: [...options, option] })
    focusSoon(`${option.id}/text`)
  }
  const addPart = () => {
    const part = newPart()
    set({
      // the marks so far go to the first part
      parts: [
        ...parts,
        parts.length === 0 ? { ...part, marks: question.marks } : part,
      ],
    })
    focusSoon(`${part.id}/text`)
  }

  // the cursor goes behind a blank that was just made
  const cursor = useRef<number | null>(null)
  useEffect(() => {
    if (cursor.current === null || !textRef.current) return
    textRef.current.focus()
    textRef.current.setSelectionRange(cursor.current, cursor.current)
    cursor.current = null
  })
  const makeBlank = () => {
    const field = textRef.current
    const from = field?.selectionStart ?? question.text.length
    const to = field?.selectionEnd ?? from
    const answer = question.text.slice(from, to).trim()
    cursor.current = from + 2 + (answer ? answer.length + 2 : 0)
    set({
      text: `${question.text.slice(0, from)}[[${answer}]]${question.text.slice(to)}`,
    })
  }

  return (
    <div className="question-paper-form-fields">
      <div className="question-paper-row">
        <div className="question-paper-field">
          <label htmlFor={kindId}>{t('question_paper_kind')}</label>
          <OLFormSelect
            id={kindId}
            value={kind}
            onChange={event => {
              const kind = event.target.value as Kind
              set({
                kind,
                options:
                  kind === 'choice' && options.length === 0
                    ? [0, 1, 2, 3].map(() => newOption())
                    : options,
              })
            }}
          >
            {(Object.keys(kindNames) as Kind[]).map(kind => (
              <option key={kind} value={kind}>
                {kindNames[kind]}
              </option>
            ))}
          </OLFormSelect>
        </div>
        {!isSplit && (
          <NumberField
            label={t('question_paper_marks')}
            value={question.marks}
            max={200}
            step={0.5}
            onChange={marks => set({ marks })}
          />
        )}
      </div>

      <Field
        label={t('question_paper_question')}
        value={question.text}
        placeholder={
          kind === 'blank'
            ? t('question_paper_blank_example')
            : t('question_paper_question_example')
        }
        rows={2}
        problem={problemOf(id, 'text')}
        isStrict={isStrict}
        place={`${id}/text`}
        inputRef={textRef}
        onChange={text => set({ text })}
      >
        {kind === 'blank' && (
          <OLButton
            variant="ghost"
            size="sm"
            leadingIcon={<TextUnderline aria-hidden />}
            onMouseDown={event => event.preventDefault()}
            onClick={makeBlank}
          >
            {t('question_paper_make_blank')}
          </OLButton>
        )}
      </Field>
      {kind === 'blank' && (
        <p className="question-paper-hint">{t('question_paper_blank_help')}</p>
      )}

      {kind === 'choice' && (
        <fieldset className="question-paper-options">
          <legend>{t('question_paper_options')}</legend>
          <ol>
            {options.map((option, index) => {
              const letter = String.fromCharCode(65 + index)
              return (
                <li key={option.id}>
                  <label className="question-paper-right">
                    <input
                      type="checkbox"
                      checked={option.isRight}
                      aria-label={t('question_paper_is_right', { letter })}
                      onChange={event =>
                        setOption(option.id, { isRight: event.target.checked })
                      }
                    />
                    <span aria-hidden="true">{letter}</span>
                  </label>
                  <Field
                    label={t('question_paper_option', { letter })}
                    isLabelHidden
                    value={option.text}
                    problem={problemOf(option.id, 'text')}
                    isStrict={isStrict}
                    place={`${option.id}/text`}
                    onChange={text => setOption(option.id, { text })}
                    onEnter={() => {
                      const next = options[index + 1]
                      if (next) focusSoon(`${next.id}/text`)
                      else if (options.length < MOST_OPTIONS) addOption()
                    }}
                  />
                  <button
                    type="button"
                    className="question-paper-icon"
                    aria-label={t('question_paper_remove_option', { letter })}
                    disabled={options.length <= 2}
                    onClick={() =>
                      set({
                        options: options.filter(({ id }) => id !== option.id),
                      })
                    }
                  >
                    <X aria-hidden />
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="question-paper-row">
            <OLButton
              variant="ghost"
              size="sm"
              leadingIcon={<Plus aria-hidden />}
              disabled={options.length >= MOST_OPTIONS}
              onClick={addOption}
            >
              {t('question_paper_add_option')}
            </OLButton>
            <label className="question-paper-check">
              <input
                type="checkbox"
                checked={question.inOneRow}
                onChange={event => set({ inOneRow: event.target.checked })}
              />
              {t('question_paper_one_row')}
            </label>
          </div>
        </fieldset>
      )}

      {kind === 'truefalse' && (
        <fieldset className="question-paper-answer">
          <legend>{t('question_paper_right_answer')}</legend>
          {[true, false].map(value => (
            <label key={String(value)} className="question-paper-check">
              <input
                type="radio"
                name={`${id}-answer`}
                checked={question.isTrue === value}
                onChange={() => set({ isTrue: value })}
              />
              {value ? t('question_paper_true') : t('question_paper_false')}
            </label>
          ))}
        </fieldset>
      )}

      {isSplit && (
        <ol className="question-paper-parts">
          {parts.map((part, index) => {
            const letter = String.fromCharCode(97 + index)
            return (
              <li key={part.id}>
                <div className="question-paper-part-head">
                  <strong>{t('question_paper_part', { letter })}</strong>
                  <NumberField
                    label={t('question_paper_marks')}
                    value={part.marks}
                    max={200}
                    step={0.5}
                    onChange={marks => setPart(part.id, { marks })}
                  />
                  <button
                    type="button"
                    className="question-paper-icon"
                    aria-label={t('question_paper_remove_part', { letter })}
                    onClick={() =>
                      set({
                        parts: parts.filter(({ id }) => id !== part.id),
                        marks: parts.length === 1 ? part.marks : question.marks,
                      })
                    }
                  >
                    <X aria-hidden />
                  </button>
                </div>
                <Field
                  label={t('question_paper_part_text', { letter })}
                  isLabelHidden
                  value={part.text}
                  rows={1}
                  problem={problemOf(part.id, 'text')}
                  isStrict={isStrict}
                  place={`${part.id}/text`}
                  onChange={text => setPart(part.id, { text })}
                />
                <SpaceFields
                  space={part.space}
                  onChange={space => setPart(part.id, { space })}
                />
                <Field
                  label={t('question_paper_solution')}
                  value={part.solution}
                  rows={1}
                  problem={problemOf(part.id, 'solution')}
                  isStrict={isStrict}
                  place={`${part.id}/solution`}
                  onChange={solution => setPart(part.id, { solution })}
                />
              </li>
            )
          })}
        </ol>
      )}
      {kind === 'open' && parts.length < 20 && (
        <div>
          <OLButton
            variant="ghost"
            size="sm"
            leadingIcon={<Plus aria-hidden />}
            onClick={addPart}
          >
            {isSplit
              ? t('question_paper_add_part')
              : t('question_paper_split_parts')}
          </OLButton>
        </div>
      )}

      {kind === 'open' && !isSplit && (
        <SpaceFields space={space} onChange={space => set({ space })} />
      )}
      {!isSplit || question.solution ? (
        <Field
          label={t('question_paper_solution')}
          value={question.solution}
          placeholder={t('question_paper_solution_example')}
          rows={2}
          problem={problemOf(id, 'solution')}
          isStrict={isStrict}
          place={`${id}/solution`}
          onChange={solution => set({ solution })}
        />
      ) : null}
    </div>
  )
}
