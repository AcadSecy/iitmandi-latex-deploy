import { ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import Notification from '@/shared/components/notification'
import { hasPackage } from '../../../../page-setup/frontend/js/preamble'
import CodeLines from '../../../../table-fit/frontend/js/components/code-lines'
import { compareLines } from '../../../../table-fit/frontend/js/latex-tokens'
import { readPageSize } from '../../../../table-fit/frontend/js/page-size'
import { LOADED_BY } from '../apply'
import { bracketEdits } from '../brackets'
import type { Formula } from '../find-formulas'
import { MOST_FORMULAS } from '../find-formulas'
import {
  Analysis,
  analyse,
  Layout,
  LAYOUTS,
  layoutsFor,
  lineFor,
  Reason,
  Style,
  stylesFor,
  widthNow,
} from '../layouts'
import { Unreadable, UnreadableFormula } from '../math-tokens'
import type { SlipKind } from '../slips'
import {
  bestLayout,
  Choices,
  correct,
  firstChoices,
  Found,
  inlineSigns,
  isLabel,
  lookAt,
  Result,
  smallEdits,
  tidy,
} from '../tidy'
import { useWidths } from '../use-widths'
import FormulaPaper from './formula-paper'
import '../../../../table-fit/frontend/stylesheets/table-fit.scss'
import '../../stylesheets/equation-tools.scss'

const centimetres = (points: number) =>
  (Math.round((points / 28.4528) * 10) / 10).toString()

export type EquationToolsModalProps = {
  number: number
  formulas: Formula[]
  wholeFile: boolean
  doc: string
  /** The commands that the project defines */
  definitions: string
  /** The text of the main file, or null when it is not known */
  main: string | null
  /** Whether the formula is in the main file, which gets the packages */
  hasPreamble: boolean
  /** Whether a formula was changed by somebody else, so nothing was written */
  failed: boolean
  onAgain: () => void
  onWholeFile: () => void
  onApply: (results: { formula: Formula; result: Result }[]) => void
  onCancel: () => void
}

/** Shows a formula before and after, and what can be made better about it */
export default function EquationToolsModal(props: EquationToolsModalProps) {
  const { t } = useTranslation()
  const { formulas, number, wholeFile, onWholeFile, onCancel } = props
  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="equation-tools-modal"
      dialogClassName="equation-tools-dialog"
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#equation-tools-modal .modal-body :is(button, input):not(:disabled)'
        ) ?? undefined
      }
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_equation_tools')}</OLModalTitle>
      </OLModalHeader>
      {formulas.length > 0 ? (
        <Formulas key={number} {...props} />
      ) : (
        <>
          <OLModalBody className="equation-tools-body" tabIndex={-1}>
            <p role="status">
              {wholeFile
                ? t('equation_tools_none_in_file')
                : t('equation_tools_none')}
            </p>
            {!wholeFile && (
              <OLButton variant="secondary" onClick={onWholeFile}>
                {t('equation_tools_whole_file')}
              </OLButton>
            )}
          </OLModalBody>
          <OLModalFooter>
            <OLButton variant="secondary" onClick={onCancel}>
              {t('close')}
            </OLButton>
          </OLModalFooter>
        </>
      )}
    </OLModal>
  )
}

type Item = {
  formula: Formula
  found: Found | null
  analysis: Analysis | null
  problem: Unreadable | null
}

type Ready = Item & {
  choices: Choices | null
  result: Result | null
  isChanged: boolean
}

function Formulas({
  formulas,
  wholeFile,
  doc,
  definitions,
  main,
  hasPreamble,
  failed,
  onAgain,
  onWholeFile,
  onApply,
  onCancel,
}: EquationToolsModalProps) {
  const { t } = useTranslation()
  const [at, setAt] = useState(0)
  const [chosen, setChosen] = useState<Record<number, Partial<Choices>>>({})
  const page = useMemo(() => readPageSize(main), [main])
  const line = page.twoColumns ? page.columnWidth : page.textWidth
  const size = page.fontSize
  const inline = useMemo(() => inlineSigns(doc), [doc])

  const read = useMemo(
    () =>
      formulas.map(formula => {
        try {
          return { formula, found: lookAt(formula), problem: null }
        } catch (error) {
          if (!(error instanceof UnreadableFormula)) throw error
          return { formula, found: null, problem: error.reason }
        }
      }),
    [formulas]
  )
  const slips = JSON.stringify(
    formulas.map((_, index) => chosen[index]?.slips ?? null)
  )
  const items = useMemo<Item[]>(() => {
    const own: (number[] | null)[] = JSON.parse(slips)
    return read.map((item, index) => {
      if (!item.found) return { ...item, analysis: null }
      const { found } = item
      const sure = found.slips.flatMap(({ sure }, i) => (sure ? [i] : []))
      const body = correct(found, own[index] ?? sure)
      return { ...item, analysis: analyse(item.formula, body, { line, size }) }
    })
  }, [line, read, size, slips])
  const analyses = useMemo(() => items.map(({ analysis }) => analysis), [items])
  const { widthOf, isReady } = useWidths(analyses, definitions, size)

  const ready = useMemo<Ready[]>(
    () =>
      items.map((item, index) => {
        const { found, analysis, formula } = item
        if (!found || !analysis) {
          return { ...item, choices: null, result: null, isChanged: false }
        }
        const choices: Choices = {
          ...firstChoices(found, analysis),
          layout: bestLayout(analysis, widthOf),
          ...chosen[index],
        }
        const layout = layoutsFor(analysis, widthOf).find(
          ({ id }) => id === choices.layout
        )
        if (layout?.reason) choices.layout = 'keep'
        if (choices.layout !== 'keep' && choices.style === 'inline') {
          choices.style = 'display'
        }
        const result = tidy(found, analysis, choices, widthOf, inline)
        return {
          ...item,
          choices,
          result,
          isChanged: result !== null && result.text !== formula.text,
        }
      }),
    [chosen, inline, items, widthOf]
  )

  const item = ready[Math.min(at, ready.length - 1)]
  const choose = (change: Partial<Choices>) =>
    setChosen(all => ({ ...all, [at]: { ...all[at], ...change } }))
  const labels = useMemo(
    () =>
      new Set(
        [...doc.matchAll(/\\label\s*\{([^{}]*)\}/g)].map(match =>
          match[1].trim()
        )
      ),
    [doc]
  )
  const labelProblem = (item: Ready) => {
    const label = item.choices?.style === 'numbered' ? item.choices.label : ''
    if (!label) return null
    if (!isLabel(label)) return t('equation_tools_label_signs')
    return labels.has(label) ? t('equation_tools_label_used') : null
  }
  const changed = ready.filter(({ isChanged }) => isChanged)
  const packages = [
    ...new Set(changed.flatMap(({ result }) => result!.packages)),
  ].filter(
    name =>
      main === null || !hasPackage(main, [name, ...(LOADED_BY[name] ?? [])])
  )

  return (
    <>
      <OLModalBody className="equation-tools-body" tabIndex={-1}>
        {failed && (
          <div role="alert" className="mb-3">
            <Notification
              type="warning"
              content={t('equation_tools_changed')}
              action={
                <OLButton variant="secondary" size="sm" onClick={onAgain}>
                  {t('equation_tools_again')}
                </OLButton>
              }
            />
          </div>
        )}
        {wholeFile && (
          <p>
            {formulas.length >= MOST_FORMULAS
              ? t('equation_tools_file_first', { number: formulas.length })
              : t('equation_tools_file_found', { number: formulas.length })}
          </p>
        )}
        {ready.length > 1 && (
          <nav
            className="equation-tools-pager"
            aria-label={t('equation_tools_formulas')}
          >
            <OLButton
              variant="secondary"
              size="sm"
              disabled={at === 0}
              onClick={() => setAt(at - 1)}
            >
              {t('equation_tools_previous')}
            </OLButton>
            <span role="status">
              {t('equation_tools_of', {
                number: at + 1,
                all: ready.length,
                line: item.formula.line,
              })}
            </span>
            <OLButton
              variant="secondary"
              size="sm"
              disabled={at === ready.length - 1}
              onClick={() => setAt(at + 1)}
            >
              {t('equation_tools_next')}
            </OLButton>
          </nav>
        )}
        {item.problem ? (
          <ProblemText problem={item.problem} formula={item.formula} />
        ) : (
          <OneFormula
            key={at}
            item={item}
            line={line}
            size={size}
            definitions={definitions}
            widthOf={widthOf}
            isReady={isReady}
            isAssumed={main === null}
            inline={inline}
            labelProblem={labelProblem(item)}
            onChoose={choose}
          />
        )}
        {packages.length > 0 && (
          <p className="equation-tools-quiet">
            {hasPreamble
              ? t('table_fit_adds_packages')
              : t('table_fit_main_needs')}{' '}
            {packages.map(name => (
              <code key={name}>{`\\usepackage{${name}}`}</code>
            ))}
          </p>
        )}
      </OLModalBody>
      <OLModalFooter>
        {!wholeFile && (
          <OLButton
            variant="ghost"
            className="equation-tools-file"
            onClick={onWholeFile}
          >
            {t('equation_tools_whole_file')}
          </OLButton>
        )}
        <OLButton variant="secondary" onClick={onCancel}>
          {changed.length === 0 ? t('close') : t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={
            failed ||
            changed.length === 0 ||
            !isReady ||
            changed.some(item => labelProblem(item) !== null)
          }
          onClick={() =>
            onApply(
              changed.map(({ formula, result }) => ({
                formula,
                result: result!,
              }))
            )
          }
        >
          {changed.length > 1
            ? t('equation_tools_apply_all', { number: changed.length })
            : t('equation_tools_apply')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}

function ProblemText({
  problem,
  formula,
}: {
  problem: Unreadable
  formula: Formula
}) {
  const { t } = useTranslation()
  const text = {
    braces: t('equation_tools_problem_braces'),
    left_right: t('equation_tools_problem_left_right'),
    environment: t('equation_tools_problem_environment'),
    dollar: t('equation_tools_problem_dollar'),
    verbatim: t('equation_tools_problem_verbatim'),
  }[problem]
  return (
    <>
      <div role="status">
        <Notification type="info" content={text} />
      </div>
      <pre className="equation-tools-source">{formula.text}</pre>
    </>
  )
}

function useReasonText() {
  const { t } = useTranslation()
  return (reason: Reason) =>
    ({
      fits: t('equation_tools_reason_fits'),
      one_step: t('equation_tools_reason_one_step'),
      no_place: t('equation_tools_reason_no_place'),
      long_start: t('equation_tools_reason_long_start'),
      rows: t('equation_tools_reason_rows'),
      argument: t('equation_tools_reason_argument'),
      label: t('equation_tools_reason_label'),
      numbers: t('equation_tools_reason_numbers'),
      unknown_width: t('equation_tools_reason_unknown_width'),
    })[reason]
}

function OneFormula({
  item,
  line,
  size,
  definitions,
  widthOf,
  isReady,
  isAssumed,
  inline,
  labelProblem,
  onChoose,
}: {
  item: Ready
  line: number
  size: number
  definitions: string
  widthOf: (latex: string) => number | undefined
  isReady: boolean
  isAssumed: boolean
  inline: [string, string]
  labelProblem: string | null
  onChoose: (change: Partial<Choices>) => void
}) {
  const { t } = useTranslation()
  const reasonText = useReasonText()
  const { formula, result, isChanged } = item
  const found = item.found!
  const analysis = item.analysis!
  const choices = item.choices!
  const width = widthNow(analysis, widthOf)
  const layouts = layoutsFor(analysis, widthOf)
  const styles = stylesFor(analysis)
  const brackets = useMemo(
    () => bracketEdits(analysis.body, formula.place).length / 2,
    [analysis.body, formula.place]
  )
  const code = useMemo(
    () =>
      result &&
      compareLines(formula.text, smallEdits(formula.text, result.text)),
    [formula.text, result]
  )
  const slipCount = found.slips.length + (found.outer ? 1 : 0) + (brackets && 1)
  const room = lineFor(analysis, analysis.style)
  const isWide =
    width !== undefined && analysis.style !== 'inline' && width > room + 1

  const slipText: Record<SlipKind, string> = {
    function: t('equation_tools_slip_function'),
    word: t('equation_tools_slip_word'),
    relation: t('equation_tools_slip_relation'),
    arrow: t('equation_tools_slip_arrow'),
    times: t('equation_tools_slip_times'),
    cross: t('equation_tools_slip_cross'),
    dots: t('equation_tools_slip_dots'),
    norm: t('equation_tools_slip_norm'),
    differential: t('equation_tools_slip_differential'),
    blank: t('equation_tools_slip_blank'),
  }
  const layoutNames: Record<Layout, string> = {
    keep: t('equation_tools_keep'),
    steps: t('equation_tools_steps'),
    split: t('equation_tools_split'),
    multline: t('equation_tools_multline'),
  }
  const layoutTexts: Record<Layout, string> = {
    keep: t('equation_tools_keep_text'),
    steps: t('equation_tools_steps_text'),
    split: t('equation_tools_split_text'),
    multline: t('equation_tools_multline_text'),
  }
  const styleNames: Record<Style, string> = {
    inline: t('equation_tools_inline'),
    display: t('equation_tools_display'),
    numbered: t('equation_tools_numbered'),
  }
  const thumbnails = useMemo(
    () =>
      LAYOUTS.filter(id => id !== 'keep').map(id => ({
        id,
        shown: tidy(
          found,
          analysis,
          {
            ...choices,
            layout: id,
            style: choices.style === 'inline' ? 'display' : choices.style,
          },
          widthOf,
          inline
        ),
      })),
    [analysis, choices, found, inline, widthOf]
  )
  const hasLabel = analysis.marks.some(mark => mark.startsWith('\\label'))
  const canLayOut = layouts.some(
    ({ id, reason }) => id !== 'keep' && reason === null
  )

  return (
    <div className="equation-tools-columns">
      <section className="equation-tools-result">
        <figure>
          <figcaption>{t('equation_tools_now')}</figcaption>
          <FormulaPaper
            shown={{ ...formula, inner: formula.body }}
            definitions={definitions}
            line={line}
            size={size}
          />
        </figure>
        {width !== undefined && analysis.style !== 'inline' && (
          <p className="equation-tools-width" data-wide={isWide}>
            {isWide
              ? t('equation_tools_too_wide', {
                  width: centimetres(width),
                  line: centimetres(room),
                })
              : t('equation_tools_wide_enough', {
                  width: centimetres(width),
                  line: centimetres(room),
                })}
            {analysis.style === 'numbered' &&
              ` ${t('equation_tools_beside_number')}`}
            {isAssumed && ` ${t('table_fit_assumed')}`}
          </p>
        )}
        {isChanged && result ? (
          <>
            <figure data-testid="equation-tools-after">
              <figcaption>{t('equation_tools_afterwards')}</figcaption>
              <FormulaPaper
                shown={result}
                definitions={definitions}
                line={line}
                size={size}
              />
            </figure>
            {code && (
              <>
                <CodeLines
                  title={t('table_fit_before')}
                  lines={code.before}
                  kind="before"
                />
                <CodeLines
                  title={t('table_fit_after')}
                  lines={code.after}
                  kind="after"
                />
              </>
            )}
          </>
        ) : (
          isReady && (
            <div role="status">
              <Notification
                type={result ? 'success' : 'info'}
                content={
                  !result
                    ? t('equation_tools_cannot')
                    : slipCount === 0
                      ? t('equation_tools_fine')
                      : t('equation_tools_nothing_chosen')
                }
              />
            </div>
          )
        )}
      </section>
      <div className="equation-tools-choices">
        <fieldset>
          <legend>{t('equation_tools_slips')}</legend>
          {slipCount === 0 && (
            <p className="equation-tools-quiet">
              {t('equation_tools_no_slips')}
            </p>
          )}
          {found.outer && (
            <SlipRow
              id="equation-tools-outer"
              checked={choices.outer}
              before={
                found.outer === 'dollars' ? '$$ $$' : formula.environment!
              }
              after={
                found.outer === 'dollars'
                  ? '\\[ \\]'
                  : formula.environment!.replace('eqnarray', 'align')
              }
              text={
                found.outer === 'dollars'
                  ? t('equation_tools_slip_dollars')
                  : t('equation_tools_slip_eqnarray')
              }
              onChange={outer => onChoose({ outer })}
            />
          )}
          {found.slips.map((slip, index) => (
            <SlipRow
              key={index}
              id={`equation-tools-slip-${index}`}
              checked={choices.slips.includes(index)}
              before={slip.before || t('equation_tools_blank_line')}
              after={slip.after}
              // said once for slips of the same kind
              text={
                found.slips.findIndex(({ kind }) => kind === slip.kind) ===
                index
                  ? slipText[slip.kind]
                  : ''
              }
              more={!slip.sure && t('equation_tools_unsure')}
              onChange={isOn =>
                onChoose({
                  slips: isOn
                    ? [...choices.slips, index].sort((a, b) => a - b)
                    : choices.slips.filter(other => other !== index),
                })
              }
            />
          ))}
          {brackets > 0 && (
            <SlipRow
              id="equation-tools-brackets"
              checked={choices.brackets}
              before="( )"
              after="\left( \right)"
              text={t('equation_tools_brackets')}
              onChange={brackets => onChoose({ brackets })}
            />
          )}
        </fieldset>
        <fieldset>
          <legend>{t('equation_tools_layout')}</legend>
          {layouts
            .filter(({ id }) => id === 'keep' || canLayOut)
            .map(({ id, reason }) => {
              const picture = thumbnails.find(way => way.id === id)?.shown
              return (
                <label
                  key={id}
                  className="equation-tools-way"
                  data-selected={choices.layout === id}
                  data-usable={reason === null}
                >
                  <input
                    type="radio"
                    name="equation-tools-layout"
                    checked={choices.layout === id}
                    disabled={reason !== null}
                    onChange={() =>
                      onChoose({
                        layout: id,
                        ...(id !== 'keep' &&
                          choices.style === 'inline' && { style: 'display' }),
                      })
                    }
                  />
                  <span>
                    <span className="equation-tools-name">
                      {layoutNames[id]}
                    </span>
                    <span className="equation-tools-quiet">
                      {reason ? reasonText(reason) : layoutTexts[id]}
                    </span>
                    {reason === null && picture && (
                      <FormulaPaper
                        small
                        shown={picture}
                        definitions={definitions}
                        line={line}
                        size={size}
                      />
                    )}
                  </span>
                </label>
              )
            })}
          {!canLayOut && (
            <p className="equation-tools-quiet">
              {reasonText(
                layouts.find(({ id }) => id === (isWide ? 'split' : 'steps'))!
                  .reason!
              )}
            </p>
          )}
        </fieldset>
        <fieldset>
          <legend>{t('equation_tools_place')}</legend>
          <div className="equation-tools-places">
            {styles.map(({ id, reason }) => (
              <label
                key={id}
                data-selected={choices.style === id}
                data-usable={reason === null}
              >
                <input
                  type="radio"
                  name="equation-tools-style"
                  checked={choices.style === id}
                  disabled={reason !== null}
                  onChange={() =>
                    onChoose({
                      style: id,
                      ...(id === 'inline' && { layout: 'keep' }),
                    })
                  }
                />
                {styleNames[id]}
              </label>
            ))}
          </div>
          {[...new Set(styles.map(({ reason }) => reason))].map(
            reason =>
              reason && (
                <p key={reason} className="equation-tools-quiet">
                  {reasonText(reason)}
                </p>
              )
          )}
          {choices.style === 'numbered' &&
            analysis.kind === 'single' &&
            !hasLabel && (
              <div className="equation-tools-label">
                <label htmlFor="equation-tools-label">
                  {t('equation_tools_label')}
                </label>
                <OLFormControl
                  id="equation-tools-label"
                  value={choices.label}
                  placeholder="eq:energy"
                  aria-invalid={labelProblem !== null}
                  aria-describedby="equation-tools-label-help"
                  onChange={event =>
                    onChoose({ label: event.target.value.trim() })
                  }
                />
                <p
                  id="equation-tools-label-help"
                  className={
                    labelProblem
                      ? 'equation-tools-wrong'
                      : 'equation-tools-quiet'
                  }
                  role={labelProblem ? 'alert' : undefined}
                >
                  {labelProblem ?? t('equation_tools_label_help')}
                </p>
              </div>
            )}
        </fieldset>
      </div>
    </div>
  )
}

function SlipRow({
  id,
  checked,
  before,
  after,
  text,
  more,
  onChange,
}: {
  id: string
  checked: boolean
  before: string
  after: string
  text: string
  more?: ReactNode
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="equation-tools-slip">
      <OLFormCheckbox
        id={id}
        checked={checked}
        onChange={event => onChange(event.target.checked)}
        label={
          <>
            <span className="equation-tools-swap">
              <code>{before}</code>
              {after && (
                <>
                  <span aria-hidden="true">→</span>
                  <code>{after}</code>
                </>
              )}
            </span>
            {(text || more) && (
              <span className="equation-tools-quiet">
                {text}
                {more && <> {more}</>}
              </span>
            )}
          </>
        }
      />
    </div>
  )
}
