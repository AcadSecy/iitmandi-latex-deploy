import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLIconButton from '@/shared/components/ol/ol-icon-button'
import {
  Expression,
  LogicProblem,
  MAX_VARIABLES,
  Notation,
  parseLogic,
  variablesOf,
} from '../logic'
import {
  compare,
  normalForms,
  TableOptions,
  truthTable,
  truthTableLatex,
  valueText,
  Verdict,
  verdictOf,
} from '../truth-table'
import ChoiceChips from './choice-chips'
import MathPreview from './math-preview'
import ResultPanel from './result-panel'
import '../../stylesheets/matrix-tools.scss'

const MAX_EXPRESSIONS = 4
const EXAMPLE = ['p -> q', 'not q -> not p']
const DIGITAL_EXAMPLE = ["AB' + BC + AC"]
const FIRST_INPUT = 'matrix-tools-expression-0'

// what the button types, how it looks, and its name
const SYMBOLS: [string, string, string][] = [
  ['¬', '\\lnot', 'matrix_tools_logic_not'],
  ['∧', '\\land', 'matrix_tools_logic_and'],
  ['∨', '\\lor', 'matrix_tools_logic_or'],
  ['→', '\\to', 'matrix_tools_logic_implies'],
  ['↔', '\\leftrightarrow', 'matrix_tools_logic_iff'],
  ['⊕', '\\oplus', 'matrix_tools_logic_xor'],
  ['( )', '(\\;)', 'matrix_tools_logic_brackets'],
]
const VERDICTS: Record<Verdict, string> = {
  tautology: 'matrix_tools_tautology',
  contradiction: 'matrix_tools_contradiction',
  neither: 'matrix_tools_neither',
}

type Read = { text: string } & ReturnType<typeof parseLogic>

/** Reads logic expressions and shows their truth table and shortest forms */
export default function TruthTableModal({
  hasPreamble,
  selection,
  onInsert,
  onCancel,
}: {
  /** Whether the open file has a preamble that packages can be added to */
  hasPreamble: boolean
  /** What is selected in the editor; an expression there is taken over */
  selection: string
  onInsert: (code: string, packages: string[]) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [texts, setTexts] = useState<string[]>(() => {
    const text = selection.trim()
    return [text.length < 200 && !parseLogic(text).problem ? text : '']
  })
  const [parts, setParts] = useState(true)
  const [values, setValues] = useState<TableOptions['values']>('letters')
  const [notation, setNotation] = useState<Notation>('logic')
  const [rules, setRules] = useState<TableOptions['rules']>('booktabs')
  const [canonical, setCanonical] = useState(false)
  const [simplified, setSimplified] = useState(false)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const lastInput = useRef(0)

  const read = useMemo<Read[]>(
    () => texts.map(text => ({ text, ...parseLogic(text) })),
    [texts]
  )
  const filled = read.filter(({ text }) => text.trim() !== '')
  const expressions = filled.flatMap(({ expression }) => expression ?? [])
  const names = variablesOf(expressions)
  const tooMany = names.length > MAX_VARIABLES
  const isReady =
    expressions.length > 0 && expressions.length === filled.length && !tooMany

  const output = useMemo(() => {
    if (!isReady) return null
    const options = { parts, values, notation, rules }
    const table = truthTable(expressions, options)
    const tabular = truthTableLatex(table, options)
    const forms = normalForms(expressions, notation, { canonical, simplified })
    return {
      table,
      forms,
      code: forms ? `${tabular.code}\n${forms.code}` : tabular.code,
      tooWide: tabular.tooWide,
      packages: [
        ...(rules === 'booktabs' ? ['booktabs'] : []),
        ...(forms ? ['amsmath'] : []),
      ],
    }
    // the expressions follow from the texts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, isReady, parts, values, notation, rules, canonical, simplified])

  const setText = (index: number, text: string) =>
    setTexts(texts.map((old, i) => (i === index ? text : old)))

  const addExpression = () => {
    setTexts([...texts, ''])
    window.setTimeout(() => inputs.current[texts.length]?.focus())
  }
  const removeExpression = (index: number) => {
    setTexts(texts.filter((_, i) => i !== index))
    lastInput.current = 0
    window.setTimeout(() =>
      inputs.current[Math.min(index, texts.length - 2)]?.focus()
    )
  }

  // puts the symbol where the cursor was in the last field
  const type = (symbol: string) => {
    const index = Math.min(lastInput.current, texts.length - 1)
    const input = inputs.current[index]
    const text = texts[index]
    const start = input?.selectionStart ?? text.length
    const end = input?.selectionEnd ?? start
    const isBrackets = symbol === '( )'
    const inserted = isBrackets
      ? `(${text.slice(start, end)})`
      : symbol === '¬'
        ? symbol
        : ` ${symbol} `
    const before = isBrackets ? text.slice(0, start) : text.slice(0, start)
    const joined = (before + inserted + text.slice(end)).replace(/ {2,}/g, ' ')
    setText(index, joined)
    const cursor = isBrackets
      ? start + (start === end ? 1 : inserted.length)
      : (before + inserted).replace(/ {2,}/g, ' ').length
    window.setTimeout(() => {
      input?.focus()
      input?.setSelectionRange(cursor, cursor)
    })
  }

  const problemText = (problem: LogicProblem) => {
    switch (problem.kind) {
      case 'empty':
        return null
      case 'caret':
        return t('matrix_tools_logic_caret')
      case 'brackets_needed':
        return t('matrix_tools_logic_needs_brackets', { text: problem.text })
      case 'unbalanced':
        return t('matrix_tools_logic_unbalanced')
      case 'word':
        return t('matrix_tools_logic_word', { text: problem.text })
      case 'character':
        return t('matrix_tools_logic_character', { text: problem.text })
      case 'side_by_side':
        return t('matrix_tools_logic_side_by_side', { text: problem.text })
      case 'missing':
        return problem.text
          ? t('matrix_tools_logic_missing', { text: problem.text })
          : t('matrix_tools_logic_unfinished')
    }
  }

  const number = (expression: Expression) =>
    read.findIndex(({ expression: other }) => other === expression) + 1
  const differenceText = (difference: Record<string, boolean>) =>
    Object.entries(difference)
      .map(([name, value]) => `${name} = ${valueText(value, values)}`)
      .join(', ')
      .replace(/[{}]/g, '')

  const results =
    output?.table.columns.filter(({ role }) => role === 'result') ?? []

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      id="matrix-tools-truth-table-modal"
      dialogClassName="matrix-tools-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() => document.getElementById(FIRST_INPUT) ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('matrix_tools_truth_table')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <div className="matrix-tools">
          {!hasPreamble && (
            <p className="matrix-tools-quiet">
              {t('matrix_tools_no_preamble', {
                packages: (output?.packages ?? ['booktabs']).join(', ') || '',
              })}
            </p>
          )}
          <div className="matrix-tools-columns">
            <div className="matrix-tools-inputs">
              <div className="matrix-tools-expressions">
                {read.map(({ text, problem }, index) => {
                  const message = problem && problemText(problem)
                  const id = `matrix-tools-expression-${index}`
                  return (
                    <div key={index}>
                      <label htmlFor={id} className="matrix-tools-label">
                        {t('matrix_tools_expression', { number: index + 1 })}
                      </label>
                      <div className="matrix-tools-expression">
                        <OLFormControl
                          id={id}
                          ref={(element: HTMLInputElement | null) => {
                            inputs.current[index] = element
                          }}
                          className="font-monospace"
                          spellCheck={false}
                          autoComplete="off"
                          autoCapitalize="off"
                          placeholder={
                            index === 0 ? 'p and (q or not r)' : undefined
                          }
                          value={text}
                          onFocus={() => {
                            lastInput.current = index
                          }}
                          onChange={event => setText(index, event.target.value)}
                          isInvalid={Boolean(message)}
                          aria-describedby={
                            message
                              ? `${id}-problem`
                              : 'matrix-tools-precedence'
                          }
                        />
                        {texts.length > 1 && (
                          <OLIconButton
                            icon="close"
                            variant="ghost"
                            accessibilityLabel={t(
                              'matrix_tools_remove_expression',
                              { number: index + 1 }
                            )}
                            onClick={() => removeExpression(index)}
                          />
                        )}
                      </div>
                      {message && (
                        <p
                          id={`${id}-problem`}
                          className="matrix-tools-problem"
                          role="status"
                        >
                          {message}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
              <div
                className="matrix-tools-symbols"
                role="group"
                aria-label={t('matrix_tools_symbols')}
              >
                {SYMBOLS.map(([symbol, latex, name]) => (
                  <button
                    key={symbol}
                    type="button"
                    title={t(name)}
                    aria-label={t(name)}
                    // the field keeps its cursor
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => type(symbol)}
                  >
                    <MathPreview latex={latex} />
                  </button>
                ))}
              </div>
              <div className="matrix-tools-buttons">
                <OLButton
                  variant="secondary"
                  size="sm"
                  disabled={texts.length >= MAX_EXPRESSIONS}
                  onClick={addExpression}
                >
                  {t('matrix_tools_add_expression')}
                </OLButton>
                <OLButton
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setTexts(notation === 'digital' ? DIGITAL_EXAMPLE : EXAMPLE)
                  }
                >
                  {t('matrix_tools_example')}
                </OLButton>
              </div>
              {tooMany && (
                <p className="matrix-tools-problem" role="status">
                  {t('matrix_tools_too_many_variables', {
                    count: names.length,
                    most: MAX_VARIABLES,
                  })}
                </p>
              )}
              <p id="matrix-tools-precedence" className="matrix-tools-quiet">
                {t('matrix_tools_precedence')}
              </p>
              <div className="matrix-tools-options">
                <ChoiceChips
                  label={t('matrix_tools_values')}
                  value={values}
                  onChange={setValues}
                  choices={[
                    { value: 'letters', label: 'T, F' },
                    { value: 'digits', label: '1, 0' },
                  ]}
                />
                <ChoiceChips
                  label={t('matrix_tools_notation')}
                  value={notation}
                  onChange={setNotation}
                  choices={[
                    {
                      value: 'logic',
                      label: 'p ∧ ¬q',
                      name: t('matrix_tools_notation_logic'),
                    },
                    {
                      value: 'digital',
                      label: (
                        <span>
                          A<span className="matrix-tools-overline">B</span> + C
                        </span>
                      ),
                      name: t('matrix_tools_notation_digital'),
                    },
                  ]}
                />
                <ChoiceChips
                  label={t('matrix_tools_lines')}
                  value={rules}
                  onChange={setRules}
                  choices={[
                    { value: 'booktabs', label: t('matrix_tools_lines_few') },
                    { value: 'ruled', label: t('matrix_tools_lines_all') },
                  ]}
                />
              </div>
              <div className="matrix-tools-checks">
                <OLFormCheckbox
                  id="matrix-tools-parts"
                  label={t('matrix_tools_parts')}
                  checked={parts}
                  onChange={event => setParts(event.target.checked)}
                />
                <OLFormCheckbox
                  id="matrix-tools-canonical"
                  label={t('matrix_tools_canonical')}
                  checked={canonical}
                  onChange={event => setCanonical(event.target.checked)}
                />
                <OLFormCheckbox
                  id="matrix-tools-simplified"
                  label={t('matrix_tools_simplified')}
                  checked={simplified}
                  onChange={event => setSimplified(event.target.checked)}
                />
              </div>
            </div>
            <ResultPanel
              id="matrix-tools-truth"
              title={t('matrix_tools_result')}
              code={output?.code ?? null}
              notes={
                output && (
                  <>
                    <ul className="matrix-tools-verdicts">
                      {expressions.map((expression, i) => {
                        const verdict = verdictOf(expression)
                        return (
                          <li key={i}>
                            <MathPreview latex={results[i].latex} />{' '}
                            <span
                              className={classNames(
                                'matrix-tools-verdict',
                                `matrix-tools-verdict-${verdict}`
                              )}
                            >
                              {t(VERDICTS[verdict])}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                    {compare(expressions).map(
                      ({ first, second, difference }) => {
                        const pair = {
                          first: number(expressions[first]),
                          second: number(expressions[second]),
                        }
                        return (
                          <p key={`${first},${second}`}>
                            {difference
                              ? t('matrix_tools_not_equivalent', {
                                  ...pair,
                                  values: differenceText(difference),
                                })
                              : t('matrix_tools_equivalent', pair)}
                          </p>
                        )
                      }
                    )}
                    {output.tooWide && <p>{t('matrix_tools_too_wide')}</p>}
                  </>
                )
              }
            >
              {output ? (
                <>
                  <table
                    className={classNames('matrix-tools-table', {
                      'matrix-tools-table-ruled': rules === 'ruled',
                    })}
                  >
                    <thead>
                      <tr>
                        {output.table.columns.map(({ latex, role }, c) => (
                          <th key={c} scope="col" className={role}>
                            <MathPreview latex={latex} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {output.table.rows.map((row, r) => (
                        <tr key={r}>
                          {row.map((value, c) => (
                            <td
                              key={c}
                              className={classNames(
                                output.table.columns[c].role,
                                value ? 'is-true' : 'is-false'
                              )}
                            >
                              {valueText(value, values)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {output.forms && (
                    <MathPreview latex={output.forms.math} display />
                  )}
                </>
              ) : (
                <p className="matrix-tools-quiet">
                  {t('matrix_tools_logic_empty')}
                </p>
              )}
            </ResultPanel>
          </div>
        </div>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!output}
          onClick={() => output && onInsert(output.code, output.packages)}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
