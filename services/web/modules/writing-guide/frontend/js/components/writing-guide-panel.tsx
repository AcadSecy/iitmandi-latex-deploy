import {
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { Crosshair, MapPin, Warning, X } from '@phosphor-icons/react'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import { afterMath } from '../../../../editor-toolbox/frontend/js/free-place'
import { KINDS, PARTS, PHRASES, type DocumentKind, type PartId } from '../guide'
import { findPart, guessKind } from '../find-part'
import { phraseChange, shownPhrase } from '../insert-phrase'
import { usePanelPlace } from '../use-panel-place'
import '../../stylesheets/writing-guide.scss'

export default function WritingGuidePanel({
  opened,
  view,
  path,
  onClose,
}: {
  /** Counts how often the tool was opened */
  opened: number
  /** The .tex file that is open and may be changed */
  view: EditorView | null
  path: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const panel = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const place = usePanelPlace(panel)
  const [partId, setPartId] = useState<PartId>('introduction')
  const [here, setHere] = useState<PartId | null>(null)
  const [kept, setKept] = usePersistedState<DocumentKind | null>(
    'writing-guide.kind',
    null
  )
  const [guessed, setGuessed] = useState<DocumentKind | null>(null)
  const [tab, setTab] = useState<'guide' | 'phrases'>('guide')
  const [said, setSaid] = useState('')
  const kind = guessed ?? kept ?? 'project'

  const goHere = useCallback(() => {
    if (!view) return
    const text = view.state.doc.toString()
    const found = findPart(text, view.state.selection.main.head, path)
    setHere(found)
    if (found) setPartId(found)
    setGuessed(now => now ?? guessKind(text))
  }, [path, view])

  // The part at the cursor: when it is opened, and in every other file
  useEffect(() => goHere(), [goHere, opened])
  useEffect(() => {
    window.setTimeout(() => title.current?.focus())
  }, [opened])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [partId, tab])

  const insert = (phrase: string) => {
    if (!view?.dom.isConnected || view.state.readOnly) return
    const { state } = view
    const { changes, cursor } = phraseChange(
      state.doc.toString(),
      afterMath(state, state.selection.main.to),
      phrase
    )
    view.dispatch({
      changes,
      selection: { anchor: cursor },
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
      userEvent: 'input.writing-guide',
    })
    setSaid(t('writing_guide_inserted', { phrase: shownPhrase(phrase) }))
    view.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onClose()
  }

  const part = PARTS.find(({ id }) => id === partId)!
  const kindNames: Record<DocumentKind, string> = {
    lab: t('writing_guide_kind_lab'),
    project: t('writing_guide_kind_project'),
    thesis: t('writing_guide_kind_thesis'),
    paper: t('writing_guide_kind_paper'),
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      ref={panel}
      className="writing-guide"
      data-place={place.kind}
      style={place.style}
      aria-label={t('writing_guide_title')}
      onKeyDown={onKeyDown}
    >
      <header className="writing-guide-head">
        <h2 ref={title} tabIndex={-1}>
          {t('writing_guide_title')}
        </h2>
        <OLFormSelect
          size="sm"
          aria-label={t('writing_guide_kind')}
          value={kind}
          onChange={event => {
            setKept(event.target.value as DocumentKind)
            setGuessed(event.target.value as DocumentKind)
          }}
        >
          {KINDS.map(id => (
            <option key={id} value={id}>
              {kindNames[id]}
            </option>
          ))}
        </OLFormSelect>
        <button
          type="button"
          className="writing-guide-tool"
          aria-label={t('writing_guide_go_here')}
          title={t('writing_guide_go_here')}
          disabled={!view}
          onClick={goHere}
        >
          <Crosshair size={20} aria-hidden />
        </button>
        <button
          type="button"
          className="writing-guide-tool"
          aria-label={t('writing_guide_close')}
          title={t('writing_guide_close')}
          onClick={onClose}
        >
          <X size={18} aria-hidden />
        </button>
      </header>

      <nav
        className="writing-guide-parts"
        aria-label={t('writing_guide_parts')}
      >
        {PARTS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-current={id === partId ? 'true' : undefined}
            onClick={() => setPartId(id)}
          >
            {id === here && (
              <MapPin
                size={14}
                weight="fill"
                aria-label={t('writing_guide_here')}
              />
            )}
            {t(name)}
          </button>
        ))}
      </nav>

      <div className="writing-guide-tabs" role="tablist">
        {(['guide', 'phrases'] as const).map(id => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`writing-guide-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="writing-guide-body"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
                return
              }
              const next = id === 'guide' ? 'phrases' : 'guide'
              setTab(next)
              document.getElementById(`writing-guide-tab-${next}`)?.focus()
            }}
          >
            {id === 'guide'
              ? t('writing_guide_tab_guide')
              : t('writing_guide_tab_phrases')}
          </button>
        ))}
      </div>

      <div
        ref={body}
        id="writing-guide-body"
        className="writing-guide-body"
        role="tabpanel"
        aria-labelledby={`writing-guide-tab-${tab}`}
      >
        {tab === 'guide' ? (
          <>
            <p className="writing-guide-what">{t(part.what)}</p>
            <p className="writing-guide-about">
              <strong>{kindNames[kind]}</strong>
              {t(part.about[kind])}
            </p>
            <h3>{t('writing_guide_ask')}</h3>
            <ol className="writing-guide-ask">
              {part.ask.map(key => (
                <li key={key}>{t(key)}</li>
              ))}
            </ol>
            <h3>{t('writing_guide_mistakes')}</h3>
            <ul className="writing-guide-mistakes">
              {part.mistakes.map(key => (
                <li key={key}>
                  <Warning size={18} aria-hidden />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <PhraseBank
            partPhrases={part.phrases}
            canInsert={view !== null}
            onInsert={insert}
          />
        )}
      </div>
      <div className="visually-hidden" role="status">
        {said}
      </div>
    </section>
  )
}

function PhraseBank({
  partPhrases,
  canInsert,
  onInsert,
}: {
  partPhrases: string[]
  canInsert: boolean
  onInsert: (phrase: string) => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const groups = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    const rank = (id: string) => {
      const index = partPhrases.indexOf(id)
      return index === -1 ? partPhrases.length : index
    }
    return PHRASES.map(group => {
      const name = t(group.name)
      return {
        ...group,
        name,
        isForPart: partPhrases.includes(group.id),
        phrases: group.phrases.filter(phrase => {
          const all = `${name} ${phrase}`.toLowerCase()
          return words.every(word => all.includes(word))
        }),
      }
    })
      .filter(group => group.phrases.length > 0)
      .sort((a, b) => rank(a.id) - rank(b.id))
  }, [partPhrases, search, t])
  const firstOther = groups.findIndex(group => !group.isForPart)
  return (
    <>
      <OLFormControl
        type="search"
        size="sm"
        value={search}
        placeholder={t('writing_guide_search')}
        aria-label={t('writing_guide_search')}
        onChange={event => setSearch(event.target.value)}
      />
      <p className="writing-guide-quiet">
        {canInsert
          ? t('writing_guide_phrases_help')
          : t('writing_guide_phrases_no_file')}
      </p>
      {groups.length === 0 && <p>{t('writing_guide_no_phrase')}</p>}
      {groups.map((group, index) => (
        <div key={group.id} className="writing-guide-group">
          {index === 0 && group.isForPart && (
            <p className="writing-guide-label">{t('writing_guide_for_part')}</p>
          )}
          {index === firstOther && index > 0 && (
            <p className="writing-guide-label">
              {t('writing_guide_all_phrases')}
            </p>
          )}
          <h3>{group.name}</h3>
          <ul>
            {group.phrases.map(phrase => (
              <li key={phrase}>
                <button
                  type="button"
                  lang="en"
                  disabled={!canInsert}
                  onClick={() => onInsert(phrase)}
                >
                  {shownPhrase(phrase)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}
