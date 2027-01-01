import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Flag, WarningCircle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  changeLimit,
  isShown,
  limitState,
  parseWords,
  type Limit,
  type Row,
  type SavedLimit,
} from '../progress'
import { useShown } from '../use-shown'

export default function PartsTable({
  rows,
  total,
  limits,
  savedLimits,
  editing,
  setEditing,
  onChange,
  openPlace,
}: {
  rows: Row[]
  total: number
  /** by the index of the row */
  limits: Map<number, SavedLimit>
  savedLimits: SavedLimit[]
  editing: number | null
  setEditing: (index: number | null) => void
  onChange: (limits: SavedLimit[]) => void
  openPlace: (path: string, line: number) => void
}) {
  const { t } = useTranslation()
  const shown = useShown()
  const [onlyMain, setOnlyMain] = useState(false)
  const nested = rows.some(row => row.depth > 0)
  const most = Math.max(
    1,
    ...rows.filter(row => row.inTotal).map(row => row.words)
  )
  const parts = rows.map(row => row.part)

  // The form takes the focus with it when it goes away
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  const before = useRef(editing)
  useEffect(() => {
    if (before.current !== null && editing === null) {
      buttons.current.get(before.current)?.focus()
    }
    before.current = editing
  }, [editing])

  return (
    <section>
      <div className="section-words-parts-top">
        <h3>{t('section_words_parts')}</h3>
        {nested && (
          <div
            className="section-words-choice"
            role="group"
            aria-label={t('section_words_parts')}
          >
            {[false, true].map(main => (
              <button
                key={String(main)}
                type="button"
                aria-pressed={onlyMain === main}
                onClick={() => {
                  setOnlyMain(main)
                  setEditing(null)
                }}
              >
                {main
                  ? t('section_words_main_parts')
                  : t('section_words_all_parts')}
              </button>
            ))}
          </div>
        )}
      </div>
      {parts.every(part => part.type !== 'heading') && (
        <p className="section-words-hint">{t('section_words_no_headings')}</p>
      )}
      <table className="section-words-table">
        <thead>
          <tr>
            <th scope="col">{t('section_words_part')}</th>
            <th scope="col" className="is-number">
              {t('words')}
            </th>
            <th scope="col" className="section-words-share-head">
              {t('section_words_share')}
            </th>
            <th scope="col">
              <span className="visually-hidden">
                {t('section_words_limit')}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            if ((onlyMain && row.depth > 0) || !isShown(row)) return null
            const { part, words, depth, inTotal } = row
            const name = shown.partName(part)
            const limit = limits.get(index)
            const state = limit && limitState(limit, words).state
            return (
              <Fragment key={index}>
                <tr className={depth ? 'is-inner' : undefined}>
                  <th
                    scope="row"
                    style={{ '--section-words-depth': depth } as object}
                  >
                    <button
                      type="button"
                      className="section-words-open"
                      onClick={() => openPlace(part.path, part.line)}
                      title={t('section_words_open', { part: name })}
                    >
                      {name}
                    </button>
                    {limit && (
                      <span className={`section-words-state is-${state}`}>
                        {state === 'kept' ? (
                          <CheckCircle weight="fill" aria-hidden />
                        ) : state === 'over' ? (
                          <WarningCircle weight="fill" aria-hidden />
                        ) : (
                          <Flag aria-hidden />
                        )}
                        {shown.limit(limit)} · {shown.limitResult(limit, words)}
                      </span>
                    )}
                  </th>
                  <td className="is-number">{shown.number(words)}</td>
                  <td className="section-words-share">
                    {inTotal ? (
                      <div>
                        <span className="section-words-bar" aria-hidden>
                          {words > 0 && (
                            <span
                              style={{ width: `${(words / most) * 100}%` }}
                            />
                          )}
                        </span>
                        <span>
                          {total > 0 ? shown.share(words / total) : ''}
                        </span>
                      </div>
                    ) : (
                      <span className="section-words-outside">
                        {t('section_words_not_in_total')}
                      </span>
                    )}
                  </td>
                  <td className="section-words-limit">
                    {part.type !== 'rest' && (
                      <button
                        type="button"
                        className={`section-words-icon ${limit ? 'is-set' : ''}`}
                        ref={element => {
                          if (element) buttons.current.set(index, element)
                          else buttons.current.delete(index)
                        }}
                        aria-expanded={editing === index}
                        aria-label={
                          limit
                            ? t('section_words_change_limit', { part: name })
                            : t('section_words_set_limit', { part: name })
                        }
                        title={
                          limit
                            ? t('section_words_change_limit', { part: name })
                            : t('section_words_set_limit', { part: name })
                        }
                        onClick={() =>
                          setEditing(editing === index ? null : index)
                        }
                      >
                        <Flag weight={limit ? 'fill' : 'regular'} aria-hidden />
                      </button>
                    )}
                  </td>
                </tr>
                {editing === index && (
                  <tr className="section-words-edit">
                    <td colSpan={4}>
                      <LimitForm
                        limit={
                          limit ?? {
                            kind: part.type === 'abstract' ? 'max' : 'min',
                            words: 0,
                          }
                        }
                        onCancel={() => setEditing(null)}
                        onChange={limit => {
                          onChange(
                            changeLimit(parts, savedLimits, index, limit)
                          )
                          setEditing(null)
                        }}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {nested && (
        <p className="section-words-hint">{t('section_words_includes')}</p>
      )}
    </section>
  )
}

function LimitForm({
  limit,
  onChange,
  onCancel,
}: {
  /** with 0 words when it is new */
  limit: Limit
  onChange: (limit: Limit | null) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [kind, setKind] = useState(limit.kind)
  const [words, setWords] = useState(limit.words ? String(limit.words) : '')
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
    onChange({ kind, words: number })
  }

  return (
    <form className="section-words-form" onSubmit={save} noValidate>
      <div>
        <OLFormLabel htmlFor={`${id}-kind`}>
          {t('section_words_limit_kind')}
        </OLFormLabel>
        <OLFormSelect
          id={`${id}-kind`}
          value={kind}
          onChange={event => setKind(event.target.value as Limit['kind'])}
        >
          <option value="max">{t('section_words_at_most')}</option>
          <option value="min">{t('section_words_at_least')}</option>
        </OLFormSelect>
      </div>
      <div>
        <OLFormLabel htmlFor={`${id}-words`}>
          {t('section_words_limit_words')}
        </OLFormLabel>
        <OLFormControl
          id={`${id}-words`}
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
      </div>
      <div className="section-words-form-buttons">
        <OLButton type="submit" variant="primary" size="sm">
          {t('save')}
        </OLButton>
        <OLButton variant="secondary" size="sm" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        {limit.words > 0 && (
          <OLButton variant="ghost" size="sm" onClick={() => onChange(null)}>
            {t('section_words_remove')}
          </OLButton>
        )}
      </div>
    </form>
  )
}
