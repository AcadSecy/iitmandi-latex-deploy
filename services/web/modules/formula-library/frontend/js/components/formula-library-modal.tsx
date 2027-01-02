import {
  FormEvent,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, MagnifyingGlass, Star } from '@phosphor-icons/react'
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
import OLFormText from '@/shared/components/ol/ol-form-text'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { hasPackage } from '../../../../page-setup/frontend/js/preamble'
import { FORMULAS } from '../content'
import { readFavourites, writeFavourites } from '../favourites'
import { Formula, SubjectId, SUBJECTS } from '../formula'
import {
  documentClassOf,
  fitsInLine,
  formulaCode,
  formulaNeeds,
  freeLabel,
  isLabel,
  Look,
} from '../formula-code'
import { searchFormulas } from '../search'
import FormulaCard from './formula-card'
import Math, { TextWithMath } from './math'
import { useSeen } from './use-seen'
import '../../stylesheets/formula-library.scss'

// How many cards the list starts with, and gets when its end is reached
const STEP = 40

const FORM_ID = 'formula-library-form'

type Place = SubjectId | 'all' | 'favourites'

// What was chosen last, until the page is loaded again
const last: { place: Place; look: Look; explain: boolean } = {
  place: 'all',
  look: 'display',
  explain: false,
}

const COUNTS = new Map<SubjectId, number>(
  SUBJECTS.map(({ id }) => [
    id,
    FORMULAS.filter(({ subject }) => subject === id).length,
  ])
)

export type FormulaLibraryModalProps = {
  hasPreamble: boolean
  /** The text of the main file, or null when it is not known */
  main: string | null
  /** The labels that the project has */
  labels: Set<string>
  selection: string
  onInsert: (code: string, needs: PreambleNeeds, look: Look) => void
  onCancel: () => void
}

/** A shelf of common results: find one, see what it means, insert it */
export default function FormulaLibraryModal({
  hasPreamble,
  main,
  labels,
  selection,
  onInsert,
  onCancel,
}: FormulaLibraryModalProps) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState(() => {
    const word = selection.trim()
    return word.length < 40 && !/[\n\\]/.test(word) ? word : ''
  })
  const [place, setPlace] = useState<Place>(typed ? 'all' : last.place)
  const [favourites, setFavourites] = useState(readFavourites)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [look, setLook] = useState<Look>(last.look)
  const [explain, setExplain] = useState(last.explain)
  const [ownLabel, setOwnLabel] = useState<string | null>(null)
  // on a narrow screen the formula covers the list
  const [isOpen, setOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  const query = useDeferredValue(typed)
  const shown = useMemo(() => {
    const starred = favourites.flatMap(
      id => FORMULAS.find(formula => formula.id === id) ?? []
    )
    const from =
      place === 'all'
        ? FORMULAS
        : place === 'favourites'
          ? starred
          : FORMULAS.filter(({ subject }) => subject === place)
    return searchFormulas(from, query)
  }, [favourites, place, query])
  const searching = query.trim() !== ''

  const [limit, setLimit] = useState(STEP)
  useEffect(() => {
    setLimit(STEP)
    listRef.current?.scrollTo?.({ top: 0 })
  }, [place, query])

  const selected = FORMULAS.find(({ id }) => id === selectedId) ?? null

  const select = useCallback((formula: Formula) => {
    setSelectedId(formula.id)
    setOwnLabel(null)
    setOpen(true)
  }, [])

  const toggleFavourite = useCallback((id: string) => {
    // another tab may have changed them
    const now = readFavourites()
    const next = now.includes(id)
      ? now.filter(other => other !== id)
      : [...now, id]
    writeFavourites(next)
    setFavourites(next)
  }, [])

  const documentClass = useMemo(
    () => (main === null ? undefined : documentClassOf(main)),
    [main]
  )

  const partsOf = (formula: Formula) => {
    const use = look === 'inline' && !fitsInLine(formula) ? 'display' : look
    const label = (ownLabel ?? freeLabel(formula.id, labels)).trim()
    const code = formulaCode(formula, { look: use, label, explain })
    const needs =
      use === 'numbered' && documentClass !== 'beamer'
        ? { packages: [{ name: 'amsmath', alternatives: ['mathtools'] }] }
        : formulaNeeds(code, documentClass)
    return { use, label, code, needs }
  }
  const parts = selected && partsOf(selected)
  const labelProblem =
    parts?.use === 'numbered' && parts.label
      ? !isLabel(parts.label)
        ? t('formula_library_label_problem')
        : labels.has(parts.label)
          ? t('formula_library_label_taken')
          : null
      : null

  const insert = (formula: Formula) => {
    const { code, needs, use } = partsOf(formula)
    Object.assign(last, { place, look, explain })
    onInsert(code, needs, use)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (selected && !labelProblem) insert(selected)
  }
  // a double press on a card, which the first press has selected
  const insertRef = useRef(insert)
  insertRef.current = insert
  const insertNow = useCallback((formula: Formula) => {
    insertRef.current(formula)
  }, [])

  const missing =
    !hasPreamble && parts
      ? (parts.needs.packages ?? []).filter(
          ({ name, alternatives = [] }) =>
            main === null || !hasPackage(main, [name, ...alternatives])
        )
      : []

  const places: { id: Place; name: string; count: number }[] = [
    { id: 'all', name: t('formula_library_all'), count: FORMULAS.length },
    {
      id: 'favourites',
      name: t('formula_library_favourites'),
      count: favourites.length,
    },
    ...SUBJECTS.map(({ id, name }) => ({
      id,
      name,
      count: COUNTS.get(id) ?? 0,
    })),
  ]
  const nameOf = (subject: SubjectId) =>
    SUBJECTS.find(({ id }) => id === subject)?.name

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="formula-library-modal"
      dialogClassName="formula-library-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('formula-library-search') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_formula_library')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody
        className="formula-library"
        data-open={isOpen && selected !== null}
        tabIndex={-1}
      >
        <nav
          className="formula-library-places"
          aria-label={t('formula_library_subjects')}
        >
          {places.map(({ id, name, count }) => (
            <button
              key={id}
              type="button"
              aria-current={place === id}
              onClick={() => setPlace(id)}
            >
              <span>
                {id === 'favourites' && (
                  <Star weight="fill" size={14} aria-hidden="true" />
                )}
                {name}
              </span>
              <span className="formula-library-count">{count}</span>
            </button>
          ))}
        </nav>

        <div className="formula-library-main">
          <div className="formula-library-find">
            <div className="formula-library-search">
              <MagnifyingGlass size={18} aria-hidden="true" />
              <OLFormControl
                id="formula-library-search"
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                placeholder={t('formula_library_search_example')}
                aria-label={t('formula_library_search')}
                onChange={event => setTyped(event.target.value)}
                onKeyDown={event => {
                  if (event.key !== 'ArrowDown' && event.key !== 'Enter') return
                  event.preventDefault()
                  document
                    .querySelector<HTMLElement>('.formula-library-choose')
                    ?.focus()
                }}
              />
            </div>
            <select
              className="formula-library-select"
              aria-label={t('formula_library_subjects')}
              value={place}
              onChange={event => setPlace(event.target.value as Place)}
            >
              {places.map(({ id, name, count }) => (
                <option key={id} value={id}>
                  {name} ({count})
                </option>
              ))}
            </select>
          </div>
          <div className="formula-library-list" ref={listRef}>
            <div role="status">
              {searching && shown.length > 0 && (
                <p className="formula-library-found">
                  {t('formula_library_found', { number: shown.length })}
                </p>
              )}
              {shown.length === 0 && (
                <div className="formula-library-nothing">
                  {place === 'favourites' && !searching ? (
                    <>
                      <Star size={32} aria-hidden="true" />
                      <p>{t('formula_library_no_favourites')}</p>
                    </>
                  ) : (
                    <>
                      <MagnifyingGlass size={32} aria-hidden="true" />
                      <p>{t('formula_library_nothing')}</p>
                      {place !== 'all' && (
                        <OLButton
                          variant="secondary"
                          onClick={() => setPlace('all')}
                        >
                          {t('formula_library_search_all')}
                        </OLButton>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            {groupsOf(shown.slice(0, limit), place === 'all' && !searching).map(
              ({ subject, formulas }) => (
                <section key={subject ?? 'found'}>
                  {subject && <h3>{nameOf(subject)}</h3>}
                  <ul>
                    {formulas.map(formula => (
                      <FormulaCard
                        key={formula.id}
                        formula={formula}
                        selected={formula.id === selectedId}
                        isFavourite={favourites.includes(formula.id)}
                        onSelect={select}
                        onInsert={insertNow}
                        onFavourite={toggleFavourite}
                      />
                    ))}
                  </ul>
                </section>
              )
            )}
            {shown.length > limit && (
              <More
                key={`${place} ${query} ${limit}`}
                onSeen={() => setLimit(limit + STEP)}
              />
            )}
          </div>
        </div>

        <form
          id={FORM_ID}
          className="formula-library-detail"
          onSubmit={submit}
          noValidate
        >
          {selected && parts ? (
            <>
              <OLButton
                variant="ghost"
                size="sm"
                className="formula-library-back"
                onClick={() => {
                  setOpen(false)
                  window.setTimeout(() =>
                    document
                      .querySelector<HTMLElement>(
                        `[data-formula="${selected.id}"]`
                      )
                      ?.focus()
                  )
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />{' '}
                {t('formula_library_back')}
              </OLButton>
              <p className="formula-library-subject">
                {nameOf(selected.subject)}
              </p>
              <h3>{selected.name}</h3>
              <div className="formula-library-paper">
                <Math tex={selected.tex} display />
              </div>
              <p>
                {t('formula_library_where')}{' '}
                <TextWithMath text={selected.where} />
              </p>
              {selected.holds && (
                <p className="formula-library-holds">
                  {t('formula_library_holds')}{' '}
                  <TextWithMath text={selected.holds} />
                </p>
              )}
              <OLToggleButtonGroup
                type="radio"
                name="formula-library-look"
                value={parts.use}
                onChange={(look: Look) => setLook(look)}
                aria-label={t('formula_library_look')}
              >
                <OLToggleButton
                  variant="secondary"
                  id="formula-library-inline"
                  value="inline"
                  disabled={!fitsInLine(selected)}
                >
                  {t('formula_library_inline')}
                </OLToggleButton>
                <OLToggleButton
                  variant="secondary"
                  id="formula-library-display"
                  value="display"
                >
                  {t('formula_library_display')}
                </OLToggleButton>
                <OLToggleButton
                  variant="secondary"
                  id="formula-library-numbered"
                  value="numbered"
                >
                  {t('formula_library_numbered')}
                </OLToggleButton>
              </OLToggleButtonGroup>
              {parts.use === 'numbered' && (
                <OLFormGroup controlId="formula-library-label">
                  <OLFormLabel>{t('formula_library_label')}</OLFormLabel>
                  <OLFormControl
                    autoComplete="off"
                    spellCheck={false}
                    value={ownLabel ?? parts.label}
                    isInvalid={labelProblem !== null}
                    onChange={event => setOwnLabel(event.target.value)}
                  />
                  {labelProblem ? (
                    <OLFormFeedback type="invalid" className="d-block">
                      {labelProblem}
                    </OLFormFeedback>
                  ) : (
                    parts.label && (
                      <OLFormText>
                        {t('formula_library_label_help')}{' '}
                        <code>{`\\eqref{${parts.label}}`}</code>
                      </OLFormText>
                    )
                  )}
                </OLFormGroup>
              )}
              <OLFormCheckbox
                id="formula-library-explain"
                label={t('formula_library_explain')}
                checked={explain}
                onChange={event => setExplain(event.target.checked)}
              />
              {missing.length > 0 && (
                <p className="formula-library-note">
                  {t('formula_library_main_needs')}{' '}
                  {missing.map(({ name }) => (
                    <code key={name}>{`\\usepackage{${name}}`}</code>
                  ))}
                </p>
              )}
              <details className="formula-library-latex">
                <summary>{t('latex_to_insert')}</summary>
                <pre data-testid="formula-library-code">
                  <code>{parts.code}</code>
                </pre>
              </details>
            </>
          ) : (
            <div className="formula-library-pick">
              <span aria-hidden="true">
                <Math tex="e^{i\pi} + 1 = 0" display />
              </span>
              <p>{t('formula_library_pick')}</p>
            </div>
          )}
        </form>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form={FORM_ID}
          disabled={!selected || labelProblem !== null}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

/** The end of the list so far */
function More({ onSeen }: { onSeen: () => void }) {
  const { isSeen, ref } = useSeen()
  const onSeenRef = useRef(onSeen)
  onSeenRef.current = onSeen
  useEffect(() => {
    if (isSeen) onSeenRef.current()
  }, [isSeen])
  return <div ref={ref} className="formula-library-more" />
}

/** The formulas under the names of their subjects, or all in one group */
function groupsOf(formulas: Formula[], bySubject: boolean) {
  if (!bySubject) {
    return formulas.length > 0 ? [{ subject: null, formulas }] : []
  }
  return SUBJECTS.map(({ id }) => ({
    subject: id as SubjectId | null,
    formulas: formulas.filter(({ subject }) => subject === id),
  })).filter(({ formulas }) => formulas.length > 0)
}
