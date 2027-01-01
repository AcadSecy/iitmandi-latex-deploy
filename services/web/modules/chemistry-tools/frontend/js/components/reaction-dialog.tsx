import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, WarningCircle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import {
  Choice,
  CodeView,
  ScienceDialog,
} from '../../../../units-tools/frontend/js/components/dialog-parts'
import FormulaView from '../../../../units-tools/frontend/js/components/formula-view'
import type { Code } from '../../../../units-tools/frontend/js/place-code'
import type { PlaceStart } from '../../../../units-tools/frontend/js/use-place-tool'
import { freeLabel } from '../../../../line-fit/frontend/js/figure-code'
import { Balance, balance, countSides } from '../balance'
import { findHints } from '../hints'
import {
  Arrow,
  ArrowKind,
  isSubstance,
  Problem,
  readArrow,
  readReaction,
  typedReaction,
  withArrow,
  withCoefficients,
} from '../reaction'
import { Place, reactionCode, reactionLatex } from '../reaction-latex'
import MassTable from './mass-table'
import '../../stylesheets/chemistry-tools.scss'

const EXAMPLES = [
  ['chemistry_example_rust', 'Fe + O2 -> Fe2O3'],
  ['chemistry_example_redox', 'MnO4- + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O'],
  [
    'chemistry_example_ammonia',
    'N2(g) + H2(g) <=>[Fe][450 °C, 200 atm] NH3(g)',
  ],
]

const ARROWS: { value: ArrowKind; name: string; label: string }[] = [
  { value: '->', name: '→', label: 'chemistry_arrow_forward' },
  { value: '<=>', name: '⇌', label: 'chemistry_arrow_both' },
  { value: '<->', name: '↔', label: 'chemistry_arrow_resonance' },
]

/** Characters that LaTeX takes in a label */
const labelName = (text: string) =>
  text.replace(/[^\p{L}\d:.+/ -]/gu, '').trim()

// With the cursor at the end, once the new text is there
const focusText = () =>
  window.setTimeout(() => {
    const field = document.querySelector<HTMLInputElement>('#reaction-text')
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  })

export default function ReactionDialog({
  start,
  onInsert,
  onCancel,
}: {
  start: PlaceStart
  onInsert: (code: Code) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState(() =>
    start.selection.length < 1000
      ? start.selection.replace(/\s+/g, ' ').trim()
      : ''
  )
  const [chosenPlace, setPlace] = useState<Place | null>(
    start.selection ? 'inline' : null
  )
  const [chosenLabel, setLabel] = useState<string | null>(null)
  const [answer, setAnswer] = useState<Balance | null>(null)
  const freeName = useMemo(() => freeLabel(start.text, 'eq:reaction'), [start])

  const change = (text: string) => {
    setAnswer(null)
    setTyped(text)
  }
  const changeArrow = (next: Partial<Arrow>) => {
    const text = withArrow(typed, next)
    if (text === typed && next.kind && arrow === null) {
      change(`${typed.trim()} ${next.kind} `)
      focusText()
    } else change(text)
  }

  const shown = useDeferredValue(typed)
  const reading = useMemo(() => readReaction(shown), [shown])
  const reaction = 'reaction' in reading ? reading.reaction : null
  // while a side is being typed the arrow is there already
  const arrow = useMemo(() => readArrow(typed), [typed])
  const rows = useMemo(() => reaction && countSides(reaction), [reaction])
  const isBalanced = rows?.every(row => row.isBalanced) ?? false
  const hints = useMemo(
    () => (reaction && !isBalanced ? findHints(reaction) : []),
    [isBalanced, reaction]
  )
  const unclear = reaction?.sides
    .flat()
    .filter(isSubstance)
    .flatMap(({ unclear }) => unclear ?? [])

  const place: Place = start.inMath
    ? 'inline'
    : (chosenPlace ??
      (reaction && reaction.arrows.length === 0 ? 'inline' : 'numbered'))
  const label = labelName(chosenLabel ?? freeName)
  const code = reaction && reactionCode(reaction, place, label)

  const problemText = (problem: Problem) => {
    switch (problem.kind) {
      case 'empty':
        return t('chemistry_start')
      case 'gap':
        return t('chemistry_problem_gap')
      case 'electron':
        return t('chemistry_problem_electron')
      case 'lower':
        return problem.formula.startsWith(problem.symbol)
          ? t('chemistry_problem_capital', problem)
          : t('chemistry_problem_lower', problem)
      case 'unknown':
        return t('chemistry_problem_unknown', problem)
      case 'brackets':
        return t('chemistry_problem_brackets', problem)
      case 'number':
        return t('chemistry_problem_number', problem)
      case 'charge':
        return t('chemistry_problem_charge', problem)
      case 'sign':
        return t('chemistry_problem_sign', problem)
    }
  }
  const answerText = (answer: Balance) => {
    switch (answer.kind) {
      case 'found':
        return null
      case 'one_side':
        return t('chemistry_answer_one_side', {
          elements: answer.elements.join(', '),
        })
      case 'charge':
        return t('chemistry_answer_charge')
      case 'none':
        return t('chemistry_answer_none')
      case 'many':
        return t('chemistry_answer_many', { ways: answer.ways })
      case 'wrong_side':
        return t('chemistry_answer_wrong_side', {
          formulas: answer.formulas.join(', '),
        })
      case 'unused':
        return t('chemistry_answer_unused', {
          formulas: answer.formulas.join(', '),
        })
      case 'not_one_arrow':
        return t('chemistry_answer_arrows')
    }
  }

  const doBalance = () => {
    if (!reaction) return
    const result = balance(reaction)
    setAnswer(result)
    if (result.kind === 'found') {
      setTyped(typedReaction(withCoefficients(reaction, result.coefficients)))
      // the button goes away, and the focus with it
      focusText()
    }
  }

  const suggestion = (text: string, name: string) => (
    <button
      key={text}
      type="button"
      className="science-chip"
      onClick={() => {
        change(text)
        focusText()
      }}
    >
      {name}
    </button>
  )
  const isEmpty = shown.trim() === ''

  const input = (
    <>
      {!start.hasPreamble && (
        <p className="science-quiet">{t('chemistry_no_preamble')}</p>
      )}
      <OLFormGroup controlId="reaction-text" className="science-main-field">
        <OLFormLabel>{t('chemistry_reaction')}</OLFormLabel>
        <OLFormControl
          value={typed}
          onChange={event => change(event.target.value)}
          placeholder="Fe + O2 -> Fe2O3"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-describedby="reaction-help"
        />
      </OLFormGroup>
      <div className="science-notes" role="status">
        {'problem' in reading && !isEmpty && (
          <>
            <p className="science-problem">{problemText(reading.problem)}</p>
            {reading.suggestions.length > 0 && (
              <div className="science-chips">
                <span>{t('chemistry_did_you_mean')}</span>
                {reading.suggestions.map(({ text, formula }) =>
                  suggestion(text, formula)
                )}
              </div>
            )}
          </>
        )}
        {hints.map(({ kind, formula, better, text }) => (
          <div key={text} className="science-chips science-note">
            <span>
              {kind === 'charge'
                ? t('chemistry_hint_charge', { formula })
                : t('chemistry_hint_capitals', { formula })}
            </span>
            {suggestion(text, better)}
          </div>
        ))}
        {unclear?.slice(0, 2).map(({ read, other }) => (
          <p key={read} className="science-quiet">
            {t('chemistry_unclear', { read, other })}
          </p>
        ))}
      </div>
      <div className="science-chips">
        <span className="science-quiet">{t('chemistry_examples')}</span>
        {EXAMPLES.map(([name, text]) => suggestion(text, t(name)))}
      </div>
      <Choice
        legend={t('chemistry_arrow')}
        value={arrow?.kind ?? null}
        options={ARROWS.map(option => ({
          ...option,
          label: t(option.label),
        }))}
        onChange={kind => changeArrow({ kind })}
      />
      <div className="science-fields">
        <OLFormGroup controlId="reaction-above">
          <OLFormLabel>{t('chemistry_above')}</OLFormLabel>
          <OLFormControl
            value={arrow?.above ?? ''}
            disabled={!arrow}
            onChange={event => changeArrow({ above: event.target.value })}
            placeholder="Δ"
          />
        </OLFormGroup>
        <OLFormGroup controlId="reaction-below">
          <OLFormLabel>{t('chemistry_below')}</OLFormLabel>
          <OLFormControl
            value={arrow?.below ?? ''}
            disabled={!arrow}
            onChange={event => changeArrow({ below: event.target.value })}
            placeholder="450 °C, Pt"
          />
        </OLFormGroup>
      </div>
      {start.inMath ? (
        <p className="science-quiet">{t('units_goes_in_formula')}</p>
      ) : (
        <Choice
          legend={t('units_place')}
          value={place}
          options={[
            { value: 'inline', name: t('units_place_inline') },
            { value: 'display', name: t('units_place_display') },
            { value: 'numbered', name: t('units_place_numbered') },
          ]}
          onChange={setPlace}
        />
      )}
      {place === 'numbered' && (
        <OLFormGroup controlId="reaction-label">
          <OLFormLabel>{t('chemistry_label')}</OLFormLabel>
          <OLFormControl
            value={chosenLabel ?? freeName}
            onChange={event => setLabel(event.target.value)}
          />
        </OLFormGroup>
      )}
      <details>
        <summary>{t('chemistry_how_to_type')}</summary>
        <ul id="reaction-help" className="science-quiet">
          <li>{t('chemistry_help_charge')}</li>
          <li>{t('chemistry_help_water')}</li>
          <li>{t('chemistry_help_state')}</li>
          <li>{t('chemistry_help_arrow')}</li>
        </ul>
      </details>
    </>
  )

  const failure = answer && answerText(answer)
  const output = (
    <>
      <div className="science-paper">
        {reaction ? (
          <FormulaView
            className="science-formula"
            latex={reactionLatex(reaction)}
            label={shown}
          />
        ) : (
          <p className="science-empty">
            {t(isEmpty ? 'chemistry_start' : 'chemistry_wait')}
          </p>
        )}
      </div>
      {reaction && rows && (
        <>
          <div className="reaction-verdict">
            {isBalanced ? (
              <p className="reaction-good" role="status">
                <CheckCircle size={22} weight="fill" aria-hidden />
                {t('chemistry_balanced')}
              </p>
            ) : (
              <p className="reaction-open" role="status">
                <WarningCircle size={22} weight="fill" aria-hidden />
                {t('chemistry_not_balanced')}
              </p>
            )}
            {!isBalanced && (
              <OLButton variant="secondary" size="sm" onClick={doBalance}>
                {t('chemistry_balance')}
              </OLButton>
            )}
          </div>
          <div className="science-notes" role="alert">
            {failure && <p className="science-note">{failure}</p>}
          </div>
          <ul
            className="reaction-counts"
            aria-label={t('chemistry_counts')}
            data-testid="reaction-counts"
          >
            {rows.map(({ element, left, right, isBalanced }) => {
              const number = (value: typeof left) =>
                value.d === 1n
                  ? String(value.n).replace('-', '−')
                  : `${value.n}/${value.d}`.replace('-', '−')
              return (
                <li
                  key={element ?? ''}
                  className={isBalanced ? undefined : 'reaction-off'}
                >
                  <strong>
                    {element ?? t('chemistry_charge')}
                    <span className="reaction-sign" aria-hidden>
                      {isBalanced ? '=' : '≠'}
                    </span>
                  </strong>
                  <span>
                    {t('chemistry_left_right', {
                      left: number(left),
                      right: number(right),
                    })}
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {reaction && !rows && reaction.arrows.length > 1 && (
        <p className="science-quiet">{t('chemistry_answer_arrows')}</p>
      )}
      {reaction && <MassTable reaction={reaction} isBalanced={isBalanced} />}
      {code && <CodeView code={code} testId="reaction-code" />}
    </>
  )

  return (
    <ScienceDialog
      id="reaction"
      title={t('toolbox_reaction')}
      firstField="reaction-text"
      input={input}
      output={output}
      canInsert={code !== null && shown === typed}
      onInsert={() =>
        code &&
        onInsert({
          text: code,
          packages: [{ name: 'mhchem', options: 'version=4' }],
          isInline: place === 'inline',
        })
      }
      onCancel={onCancel}
    />
  )
}
