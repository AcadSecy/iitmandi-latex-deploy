import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  allowsSymbols,
  calculate,
  Finding,
  MAX_POWER,
  MAX_SIZE,
  needsSecondMatrix,
  Operation,
  OPERATIONS,
  Problem,
} from '../calculate'
import { readLatexMatrices } from '../matrix-input'
import { Brackets, BRACKETS } from '../matrix-latex'
import ChoiceChips from './choice-chips'
import MathPreview from './math-preview'
import MatrixGrid, {
  emptySheet,
  Sheet,
  sheetOf,
  shownCells,
} from './matrix-grid'
import ResultPanel from './result-panel'
import '../../stylesheets/matrix-tools.scss'

export type InsertedMatrix = {
  code: string
  /** The part of `source` that it takes the place of */
  replaces?: { from: number; to: number }
  /** Whether it may stay inside math */
  inMath: boolean
}

const OPERATION_LABELS: Record<Operation, string> = {
  insert: 'matrix_tools_op_insert',
  transpose: 'matrix_tools_op_transpose',
  determinant: 'matrix_tools_op_determinant',
  inverse: 'matrix_tools_op_inverse',
  rank: 'matrix_tools_op_rank',
  echelon: 'matrix_tools_op_echelon',
  reduced: 'matrix_tools_op_reduced',
  solve: 'matrix_tools_op_solve',
  sum: 'matrix_tools_op_sum',
  product: 'matrix_tools_op_product',
  power: 'matrix_tools_op_power',
  eigenvalues: 'matrix_tools_op_eigenvalues',
  lu: 'matrix_tools_op_lu',
}
const OPERATION_HELP: Record<Operation, string> = {
  insert: 'matrix_tools_about_insert',
  transpose: 'matrix_tools_about_transpose',
  determinant: 'matrix_tools_about_determinant',
  inverse: 'matrix_tools_about_inverse',
  rank: 'matrix_tools_about_rank',
  echelon: 'matrix_tools_about_echelon',
  reduced: 'matrix_tools_about_reduced',
  solve: 'matrix_tools_about_solve',
  sum: 'matrix_tools_about_sum',
  product: 'matrix_tools_about_product',
  power: 'matrix_tools_about_power',
  eigenvalues: 'matrix_tools_about_eigenvalues',
  lu: 'matrix_tools_about_lu',
}
const FINDING_LABELS: Record<Finding, string> = {
  singular: 'matrix_tools_found_singular',
  no_solution: 'matrix_tools_found_no_solution',
  one_solution: 'matrix_tools_found_one_solution',
  many_solutions: 'matrix_tools_found_many_solutions',
  already_echelon: 'matrix_tools_found_already_echelon',
  row_swaps: 'matrix_tools_found_row_swaps',
  eigen_rest: 'matrix_tools_found_eigen_rest',
  eigen_vectors_rational: 'matrix_tools_found_eigen_vectors',
  decimals: 'matrix_tools_found_decimals',
}
const BRACKET_LABELS: Record<Brackets, [string, string]> = {
  parentheses: ['( )', 'matrix_tools_brackets_parentheses'],
  square: ['[ ]', 'matrix_tools_brackets_square'],
  bars: ['| |', 'matrix_tools_brackets_bars'],
  double_bars: ['‖ ‖', 'matrix_tools_brackets_double_bars'],
  braces: ['{ }', 'matrix_tools_brackets_braces'],
  none: ['', 'matrix_tools_brackets_none'],
}

const EXAMPLE_A = [
  ['2', '1', '1'],
  ['4', '-6', '0'],
  ['-2', '7', '2'],
]
const EXAMPLE_B = [
  ['1', '0', '2'],
  ['0', '1', '-1'],
  ['3', '1/2', '0'],
]
const EXAMPLE_SIDE = ['5', '-2', '9']
const noSide = () => new Array<string>(MAX_SIZE).fill('')

const FIRST_CELL = 'matrix-tools-first-cell'

/** A grid for a matrix, what to work out with it, and the LaTeX of that */
export default function MatrixModal({
  hasPreamble,
  source,
  inMath,
  onInsert,
  onCancel,
}: {
  /** Whether the open file has a preamble that amsmath can be added to */
  hasPreamble: boolean
  /** LaTeX with a matrix that was selected, or that the cursor is in */
  source: string | null
  /** Whether the cursor is in math */
  inMath: boolean
  onInsert: (inserted: InsertedMatrix) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [loaded] = useState(() => (source ? readLatexMatrices(source) : []))
  const [operation, setOperation] = useState<Operation>('insert')
  const [a, setA] = useState<Sheet>(() =>
    loaded[0] ? sheetOf(loaded[0].cells) : emptySheet(3, 3)
  )
  const [b, setB] = useState<Sheet>(() =>
    loaded[1] ? sheetOf(loaded[1].cells) : emptySheet(3, 3)
  )
  const [side, setSide] = useState<string[]>(noSide)
  const [brackets, setBrackets] = useState<Brackets>(
    loaded[0]?.brackets ?? 'parentheses'
  )
  const [bar, setBar] = useState(loaded[0]?.bar ?? 0)
  const [power, setPower] = useState(2)
  const [withSteps, setWithSteps] = useState(true)
  const [wasCut, setWasCut] = useState(loaded.some(({ cut }) => cut))
  const [isReadable, setIsReadable] = useState(true)

  const isInsert = operation === 'insert'
  const second = needsSecondMatrix(operation)
  // the size of B follows from the size of A
  const shownB: Sheet = {
    ...b,
    rows: operation === 'product' ? a.columns : a.rows,
    columns: operation === 'product' ? b.columns : a.columns,
  }
  const shownBar = isInsert && bar > 0 && bar < a.columns ? bar : undefined
  const shownBrackets: Brackets =
    isInsert || brackets === 'square' ? brackets : 'parentheses'
  const replaces =
    isInsert && loaded[0]?.exact
      ? { from: loaded[0].from, to: loaded[0].to }
      : undefined
  // next to a matrix that stays, the new one goes after the formula
  const bare = Boolean(replaces) || (inMath && isInsert && loaded.length === 0)

  const cellsA = JSON.stringify(shownCells(a))
  const cellsB = JSON.stringify(shownCells(shownB))
  const cellsSide = JSON.stringify(side.slice(0, a.rows))
  const result = useMemo(
    () =>
      calculate({
        operation,
        a: JSON.parse(cellsA),
        b: JSON.parse(cellsB),
        side: JSON.parse(cellsSide),
        brackets: shownBrackets,
        bar: shownBar,
        power,
        steps: withSteps,
        bare,
      }),
    [
      operation,
      cellsA,
      cellsB,
      cellsSide,
      shownBrackets,
      shownBar,
      power,
      withSteps,
      bare,
    ]
  )
  const problem = result.problem
  const code = result.problem ? null : result.display.code

  const invalidCell = (matrix: 'A' | 'B') => {
    if (!problem || !('matrix' in problem)) return undefined
    if (problem.matrix === 'b' && matrix === 'A') {
      return { row: problem.row, column: -1 }
    }
    return problem.matrix === matrix ? problem : undefined
  }

  const problemText = (problem: Problem) => {
    switch (problem.kind) {
      case 'empty':
        return t('matrix_tools_empty')
      case 'square':
        return t('matrix_tools_not_square', {
          rows: a.rows,
          columns: a.columns,
        })
      case 'sum':
      case 'product':
        return t('matrix_tools_sizes')
    }
    const { row, column, matrix: name, text } = problem
    // terms that became too long, not one entry
    if (row < 0) return t('matrix_tools_too_long')
    const place =
      name === 'b'
        ? t('matrix_tools_side_cell', { row: row + 1 })
        : t('matrix_tools_cell', { name, row: row + 1, column: column + 1 })
    switch (problem.kind) {
      case 'entry':
        return t('matrix_tools_bad_entry', { place, text })
      case 'number':
        return t('matrix_tools_not_number', { place, text })
      case 'ambiguous':
        return t('matrix_tools_ambiguous', { place, text })
      case 'unsupported':
        return t('matrix_tools_unsupported', { place, text })
    }
  }

  const fill = (cell: (r: number, c: number) => string) =>
    setA({
      ...a,
      cells: a.cells.map((row, r) => row.map((_, c) => cell(r, c))),
    })
  const fillExample = () => {
    setA(sheetOf(EXAMPLE_A))
    setB(sheetOf(EXAMPLE_B))
    setSide([...EXAMPLE_SIDE, ...noSide()].slice(0, MAX_SIZE))
    setBar(0)
  }
  const clear = () => {
    setA(emptySheet(a.rows, a.columns))
    setB(emptySheet(b.rows, b.columns))
    setSide(noSide())
  }

  const insert = () => {
    if (code) onInsert({ code, replaces, inMath: bare })
  }

  const notes = result.problem
    ? []
    : [
        ...result.findings.map(finding => t(FINDING_LABELS[finding])),
        ...(result.display.tooWide ? [t('matrix_tools_too_wide')] : []),
        ...(isReadable ? [] : [t('matrix_tools_unreadable')]),
      ]
  const bracketChoices = (isInsert ? BRACKETS : BRACKETS.slice(0, 2)).map(
    value => {
      const [symbol, name] = BRACKET_LABELS[value]
      return { value, label: symbol || t(name), name: t(name) }
    }
  )

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      id="matrix-tools-modal"
      dialogClassName="matrix-tools-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() => document.getElementById(FIRST_CELL) ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('matrix_tools_matrix')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <div className="matrix-tools">
          {!hasPreamble && (
            <p className="matrix-tools-quiet">
              {t('matrix_tools_no_preamble', { packages: 'amsmath' })}
            </p>
          )}
          <ChoiceChips
            label={t('matrix_tools_what')}
            hideLabel
            value={operation}
            onChange={setOperation}
            choices={OPERATIONS.map(value => ({
              value,
              label: t(OPERATION_LABELS[value]),
            }))}
          />
          <div className="matrix-tools-columns">
            <div className="matrix-tools-inputs">
              {loaded.length > 0 && (
                <p className="matrix-tools-quiet">
                  {replaces
                    ? t('matrix_tools_loaded_replace')
                    : t('matrix_tools_loaded')}
                </p>
              )}
              <MatrixGrid
                name="A"
                sheet={a}
                onChange={setA}
                side={operation === 'solve' ? side.slice(0, a.rows) : undefined}
                onSideChange={next =>
                  setSide([...next, ...side.slice(next.length)])
                }
                brackets={shownBrackets}
                bar={shownBar}
                placeholder={isInsert || operation === 'transpose' ? '' : '0'}
                invalid={invalidCell('A')}
                firstCellId={FIRST_CELL}
                onPasted={(table, latex) => {
                  setWasCut(table.cut)
                  if (!latex) return
                  setBrackets(latex.brackets)
                  setBar(latex.bar ?? 0)
                }}
              />
              {second && (
                <MatrixGrid
                  name="B"
                  sheet={shownB}
                  onChange={setB}
                  brackets={shownBrackets}
                  placeholder="0"
                  invalid={invalidCell('B')}
                  fixedRows
                  fixedColumns={operation === 'sum'}
                  onPasted={table => setWasCut(table.cut)}
                />
              )}
              {wasCut && (
                <p className="matrix-tools-warning" role="alert">
                  {t('matrix_tools_cut', { size: MAX_SIZE })}
                </p>
              )}
              <div className="matrix-tools-buttons">
                <OLButton variant="secondary" size="sm" onClick={fillExample}>
                  {t('matrix_tools_example')}
                </OLButton>
                <OLButton
                  variant="secondary"
                  size="sm"
                  onClick={() => fill((r, c) => (r === c ? '1' : '0'))}
                >
                  {t('matrix_tools_identity')}
                </OLButton>
                {allowsSymbols(operation) && (
                  <OLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => fill((r, c) => `a_{${r + 1}${c + 1}}`)}
                  >
                    {t('matrix_tools_letters')}
                  </OLButton>
                )}
                <OLButton variant="secondary" size="sm" onClick={clear}>
                  {t('matrix_tools_clear')}
                </OLButton>
              </div>
              <p className="matrix-tools-quiet">{t('matrix_tools_help')}</p>
              <div className="matrix-tools-options">
                <ChoiceChips
                  label={t('matrix_tools_brackets')}
                  value={shownBrackets}
                  onChange={setBrackets}
                  choices={bracketChoices}
                />
                {isInsert && a.columns > 1 && (
                  <OLFormGroup controlId="matrix-tools-bar">
                    <OLFormLabel>{t('matrix_tools_bar')}</OLFormLabel>
                    <OLFormSelect
                      value={shownBar ?? 0}
                      onChange={event => setBar(Number(event.target.value))}
                    >
                      <option value={0}>{t('matrix_tools_bar_none')}</option>
                      {Array.from({ length: a.columns - 1 }, (_, c) => (
                        <option key={c} value={c + 1}>
                          {t('matrix_tools_bar_after', { column: c + 1 })}
                        </option>
                      ))}
                    </OLFormSelect>
                  </OLFormGroup>
                )}
                {operation === 'power' && (
                  <OLFormGroup controlId="matrix-tools-power">
                    <OLFormLabel>{t('matrix_tools_exponent')}</OLFormLabel>
                    <OLFormSelect
                      value={power}
                      onChange={event => setPower(Number(event.target.value))}
                    >
                      {Array.from({ length: MAX_POWER + 1 }, (_, k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </OLFormSelect>
                  </OLFormGroup>
                )}
                {!isInsert && (
                  <ChoiceChips
                    label={t('matrix_tools_insert_what')}
                    value={withSteps ? 'steps' : 'result'}
                    onChange={value => setWithSteps(value === 'steps')}
                    choices={[
                      { value: 'steps', label: t('matrix_tools_with_steps') },
                      { value: 'result', label: t('matrix_tools_only_result') },
                    ]}
                  />
                )}
              </div>
            </div>
            <ResultPanel
              id="matrix-tools"
              title={t(OPERATION_LABELS[operation])}
              description={t(OPERATION_HELP[operation])}
              code={code}
              notes={notes.map(note => (
                <p key={note}>{note}</p>
              ))}
            >
              {result.problem ? (
                <p
                  className={
                    result.problem.kind === 'empty'
                      ? 'matrix-tools-quiet'
                      : 'matrix-tools-problem'
                  }
                  role="status"
                >
                  {problemText(result.problem)}
                </p>
              ) : (
                <MathPreview
                  latex={result.display.math}
                  display
                  onChecked={setIsReadable}
                />
              )}
            </ResultPanel>
          </div>
        </div>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton variant="primary" disabled={!code} onClick={insert}>
          {replaces ? t('matrix_tools_replace') : t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
