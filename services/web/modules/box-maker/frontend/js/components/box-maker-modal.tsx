import { FormEvent, useMemo, useState } from 'react'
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
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import {
  captionCode,
  captionProblem,
} from '../../../../figure-grid/frontend/js/grid-code'
import {
  BoxInput,
  counterToShare,
  existingFor,
  freeLabel,
  losesFloat,
  Numbering,
  Plan,
  planBox,
  usualNumbering,
  WrapProblem,
} from '../box-code'
import { BoxKind, COLOUR_BOXES, KindId, kindOf, STATEMENTS } from '../kinds'
import type { ProjectBoxes } from '../project-boxes'
import BoxPreview, { KindPicture } from './box-preview'
import '../../stylesheets/box-maker.scss'

const FORM_ID = 'box-maker-form'

// What was chosen last, until the page is loaded again
let lastKind: KindId = 'theorem'

export type BoxMakerModalProps = {
  project: ProjectBoxes
  /** The files of the project are still being read */
  isReading: boolean
  hasPreamble: boolean
  /** The selected text, which the box goes around */
  selection: string
  problem: WrapProblem | null
  needsFrame: boolean
  labels: Set<string>
  /** Returns false when the selected text has changed */
  onInsert: (input: BoxInput) => boolean
  onCancel: () => void
}

/** A shelf of theorems and coloured boxes */
export default function BoxMakerModal({
  project,
  isReading,
  hasPreamble,
  selection,
  problem: placeProblem,
  needsFrame,
  labels,
  onInsert,
  onCancel,
}: BoxMakerModalProps) {
  const { t } = useTranslation()
  const [kindId, setKindId] = useState<KindId>(lastKind)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<Numbering | null>(null)
  const [hasLabel, setHasLabel] = useState(false)
  const [hasFailed, setFailed] = useState(false)

  const kind = kindOf(kindId)
  const problem =
    placeProblem ??
    (losesFloat(kind, selection, project) ? ('float' as const) : null)
  const wraps = selection !== '' && problem === null
  const existing = existingFor(kind, project)
  const shared = counterToShare(project)
  const usual = usualNumbering(project)
  const numbering =
    chosen === null || (chosen === 'shared' && !shared) ? usual : chosen
  const canNumber =
    kind.family === 'statement' &&
    kind.style !== 'proof' &&
    !existing &&
    !project.beamer

  const label = useMemo(
    () => freeLabel(kind, title, labels),
    [kind, labels, title]
  )
  const titleProblem = captionProblem(title)
  const textProblem = !wraps && captionProblem(text)
  const input: BoxInput = {
    kind,
    title,
    body: wraps
      ? selection
      : text
          .split(/\n\s*\n/)
          .map(captionCode)
          .join('\n\n'),
    numbering,
    label: hasLabel ? label : '',
    needsFrame,
  }
  const plan: Plan | null =
    titleProblem || textProblem ? null : planBox(input, project)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!plan || isReading) return
    lastKind = kindId
    if (!onInsert(input)) setFailed(true)
  }

  const within = project.hasChapters ? 'chapter' : 'section'
  const numberings: { value: Numbering; name: string }[] = [
    ...(shared
      ? [
          {
            value: 'shared' as const,
            name: t('box_number_shared', { name: shared.word || shared.name }),
          },
        ]
      : []),
    {
      value: 'section',
      name: t(
        within === 'chapter' ? 'box_number_chapter' : 'box_number_section',
        { word: kind.word }
      ),
    },
    { value: 'own', name: t('box_number_own', { word: kind.word }) },
    { value: 'none', name: t('box_number_none') },
  ]
  const isWithin = existing
    ? existing.isWithin
    : numbering === 'shared'
      ? shared?.isWithin
      : numbering === 'section'
  const number = !plan?.hasNumber ? '' : isWithin ? '1.1' : '1'
  const preamble = plan
    ? [
        ...plan.packages.map(name => `\\usepackage{${name}}`),
        ...plan.definitions,
      ].join('\n')
    : ''

  const shelf = (name: string, kinds: BoxKind[]) => (
    <fieldset className="box-maker-shelf">
      <legend>{name}</legend>
      <div>
        {kinds.map(item => (
          <label key={item.id} data-selected={item.id === kindId}>
            <input
              type="radio"
              name="box-maker-kind"
              value={item.id}
              checked={item.id === kindId}
              onChange={() => setKindId(item.id)}
            />
            <KindPicture kind={item} beamer={project.beamer} />
            <span>{item.word}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="box-maker-modal"
      dialogClassName="box-maker-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#box-maker-modal input[type=radio]:checked'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_box_maker')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1} className="box-maker-body">
        <form id={FORM_ID} className="box-maker" onSubmit={submit} noValidate>
          <div className="box-maker-shelves">
            {shelf(t('box_statements'), STATEMENTS)}
            {shelf(t('box_coloured'), COLOUR_BOXES)}
          </div>

          <div className="box-maker-side">
            <div role="alert">
              {hasFailed && (
                <p className="box-maker-note" data-problem>
                  {t('box_changed')}
                </p>
              )}
              {problem && (
                <p className="box-maker-note" data-problem>
                  {t(
                    problem === 'preamble'
                      ? 'box_problem_preamble'
                      : problem === 'heading'
                        ? 'box_problem_heading'
                        : problem === 'cut'
                          ? 'box_problem_cut'
                          : problem === 'float'
                            ? 'box_problem_float'
                            : 'box_problem_place'
                  )}{' '}
                  {t('box_problem_empty')}
                </p>
              )}
            </div>
            <section className="box-maker-paper" aria-label={t('box_preview')}>
              <BoxPreview
                kind={kind}
                word={
                  existing?.word && kind.family === 'statement'
                    ? existing.word
                    : kind.word
                }
                title={
                  titleProblem || !(plan?.takesTitle ?? true)
                    ? ''
                    : captionCode(title)
                }
                body={textProblem ? '' : input.body}
                number={number}
                beamer={project.beamer}
                placeholder={t('box_placeholder')}
              />
            </section>

            {(plan?.takesTitle ?? true) && (
              <OLFormGroup controlId="box-maker-title">
                <OLFormLabel>
                  {t(
                    kind.family === 'colour'
                      ? 'box_title'
                      : kind.id === 'proof'
                        ? 'box_title_proof'
                        : 'box_title_statement'
                  )}
                </OLFormLabel>
                <OLFormControl
                  autoComplete="off"
                  value={title}
                  placeholder={
                    kind.family === 'colour'
                      ? kind.word
                      : t(
                          kind.id === 'proof'
                            ? 'box_title_proof_example'
                            : 'box_title_example'
                        )
                  }
                  isInvalid={titleProblem}
                  onChange={event => setTitle(event.target.value)}
                />
                {titleProblem && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('box_math_problem')}
                  </OLFormFeedback>
                )}
              </OLFormGroup>
            )}
            {wraps ? (
              <p className="box-maker-quiet">{t('box_around_selection')}</p>
            ) : (
              <OLFormGroup controlId="box-maker-text">
                <OLFormLabel>{t('box_text')}</OLFormLabel>
                <OLFormControl
                  as="textarea"
                  rows={3}
                  value={text}
                  placeholder={t('box_text_example')}
                  isInvalid={textProblem}
                  onChange={event => setText(event.target.value)}
                />
                {textProblem && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('box_math_problem')}
                  </OLFormFeedback>
                )}
              </OLFormGroup>
            )}
            {canNumber && (
              <OLFormGroup controlId="box-maker-number">
                <OLFormLabel>{t('box_number')}</OLFormLabel>
                <select
                  id="box-maker-number"
                  className="box-maker-select"
                  value={numbering}
                  onChange={event => setChosen(event.target.value as Numbering)}
                >
                  {numberings.map(({ value, name }) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </OLFormGroup>
            )}
            {plan?.hasNumber && (
              <div>
                <OLFormCheckbox
                  id="box-maker-label"
                  label={t('box_label')}
                  checked={hasLabel}
                  onChange={event => setHasLabel(event.target.checked)}
                />
                {hasLabel && (
                  <p className="box-maker-quiet">
                    {t('box_label_help')} <code>{`\\ref{${label}}`}</code>
                  </p>
                )}
              </div>
            )}
            {existing && !project.beamer && (
              <p className="box-maker-quiet" role="status">
                {t('box_reused', { name: existing.name })}
              </p>
            )}
            {needsFrame && (
              <p className="box-maker-quiet">{t('box_new_slide')}</p>
            )}
            {!hasPreamble && preamble && (
              <div className="box-maker-note">
                <p>{t('box_main_needs')}</p>
                <pre data-testid="box-maker-preamble">
                  <code>{preamble}</code>
                </pre>
                <CopyToClipboard
                  content={preamble}
                  tooltipId="box-maker-copy"
                  kind="text"
                />
              </div>
            )}
            {plan && (
              <details className="box-maker-latex">
                <summary>{t('latex_to_insert')}</summary>
                {hasPreamble && preamble && (
                  <>
                    <p>{t('box_goes_above')}</p>
                    <pre>
                      <code>{preamble}</code>
                    </pre>
                    <p>{t('box_goes_here')}</p>
                  </>
                )}
                <pre data-testid="box-maker-code">
                  <code>{plan.code}</code>
                </pre>
              </details>
            )}
          </div>
        </form>
      </OLModalBody>
      <OLModalFooter>
        {isReading && (
          <span className="box-maker-quiet me-auto" role="status">
            {t('box_reading')}
          </span>
        )}
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form={FORM_ID}
          disabled={!plan || isReading}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
