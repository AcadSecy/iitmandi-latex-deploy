import {
  Fragment,
  KeyboardEvent,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  ArrowSquareOut,
  BookOpenText,
  MagnifyingGlass,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import { debugConsole } from '@/utils/debugging'
import { Block, GUIDE_URL, loadGuide, Run, Section } from '../guide'
import { excerpt, findSections, marks, queryWords } from '../find-sections'
import '../../stylesheets/help-search.scss'

const MAX_RESULTS = 30
const optionId = (id: string) => `help-search-option-${id}`

const addressOf = (id: string) => `${GUIDE_URL}#${encodeURIComponent(id)}`

export default function HelpSearchModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [sections, setSections] = useState<Section[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  // on a phone the section takes the place of the list
  const [reading, setReading] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let current = true
    setFailed(false)
    loadGuide().then(
      sections => current && setSections(sections),
      error => {
        debugConsole.error(error)
        if (current) setFailed(true)
      }
    )
    return () => {
      current = false
    }
  }, [attempt])

  const typed = useDeferredValue(query)
  const words = useMemo(() => queryWords(typed), [typed])
  const isSearch = typed.trim() !== ''
  const results = useMemo(() => {
    if (!sections) return []
    return isSearch
      ? findSections(sections, typed).slice(0, MAX_RESULTS)
      : sections.filter(({ parent }) => !parent)
  }, [isSearch, sections, typed])
  const nothing = isSearch && results.length === 0

  const byId = useMemo(
    () => new Map(sections?.map(section => [section.id, section])),
    [sections]
  )
  // while somebody types, the best result shows
  const shown =
    (chosen !== null && byId.get(chosen)) || (isSearch ? results[0] : undefined)
  const active = results.findIndex(({ id }) => id === shown?.id)

  const choose = (id: string, read = true) => {
    setChosen(id)
    if (read) setReading(true)
    sectionRef.current?.scrollTo?.({ top: 0 })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!shown) return
      choose(shown.id)
      window.setTimeout(() => sectionRef.current?.focus())
      return
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!by || results.length === 0) return
    event.preventDefault()
    const next = results[Math.max(0, Math.min(results.length - 1, active + by))]
    choose(next.id, false)
    document
      .getElementById(optionId(next.id))
      ?.scrollIntoView?.({ block: 'nearest' })
  }

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="help-search-modal"
      dialogClassName="help-search-dialog"
      fullscreen="sm-down"
      scrollable
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('help-search-input') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('help_search')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="help-search" data-reading={reading || undefined}>
        <div className="help-search-field">
          <MagnifyingGlass size={20} aria-hidden />
          <OLFormControl
            id="help-search-input"
            type="search"
            role="combobox"
            autoComplete="off"
            aria-label={t('help_search_field')}
            aria-expanded={results.length > 0}
            aria-controls="help-search-results"
            aria-activedescendant={
              active === -1 ? undefined : optionId(results[active].id)
            }
            placeholder={t('help_search_placeholder')}
            value={query}
            onChange={event => {
              setQuery(event.target.value)
              setChosen(null)
              setReading(false)
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {failed ? (
          <div className="help-search-message" role="status">
            <p>{t('help_search_failed')}</p>
            <div>
              <OLButton
                variant="secondary"
                onClick={() => setAttempt(attempt => attempt + 1)}
              >
                {t('help_search_try_again')}
              </OLButton>
              <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer">
                {t('help_search_open_guide')} <ArrowSquareOut aria-hidden />
              </a>
            </div>
          </div>
        ) : !sections ? (
          <div className="help-search-message" role="status">
            <OLSpinner size="lg" />
            <p>{t('help_search_loading')}</p>
          </div>
        ) : (
          <div className="help-search-main">
            <div className="help-search-side">
              <p className="help-search-count" role="status">
                {nothing
                  ? t('help_search_nothing', { words: typed.trim() })
                  : isSearch
                    ? t('help_search_found', { count: results.length })
                    : t('help_search_topics')}
              </p>
              {nothing ? (
                <div className="help-search-tips">
                  <p>{t('help_search_tips')}</p>
                  <Examples onChoose={setQuery} />
                  <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer">
                    {t('help_search_open_guide')} <ArrowSquareOut aria-hidden />
                  </a>
                </div>
              ) : (
                <ul
                  id="help-search-results"
                  role="listbox"
                  aria-label={t('help_search_results')}
                  data-topics={!isSearch || undefined}
                >
                  {results.map(section => (
                    <li
                      key={section.id}
                      id={optionId(section.id)}
                      role="option"
                      aria-selected={section.id === shown?.id}
                      // the keys work in the field, which keeps the focus
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => choose(section.id)}
                    >
                      {section.parent && <small>{section.parent}</small>}
                      <strong>
                        <Marked text={section.title} words={words} />
                      </strong>
                      {isSearch && (
                        <span>
                          <Marked
                            text={excerpt(section.text, words)}
                            words={words}
                          />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <section
              className="help-search-section"
              ref={sectionRef}
              tabIndex={-1}
              aria-label={shown?.title ?? t('help_search')}
            >
              <div className="help-search-back">
                <OLButton variant="link" onClick={() => setReading(false)}>
                  <ArrowLeft size={18} aria-hidden /> {t('help_search_back')}
                </OLButton>
              </div>
              {shown ? (
                <SectionText
                  section={shown}
                  sections={sections}
                  words={words}
                  onChoose={id => byId.has(id) && choose(id)}
                />
              ) : (
                <div className="help-search-welcome">
                  <BookOpenText size={56} weight="duotone" aria-hidden />
                  <p>{t('help_search_welcome')}</p>
                  {!nothing && <Examples onChoose={setQuery} />}
                </div>
              )}
            </section>
          </div>
        )}
      </OLModalBody>
    </OLModal>
  )
}

/** Searches to try, so that nobody looks at an empty window */
function Examples({ onChoose }: { onChoose: (query: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="help-search-examples">
      {t('help_search_examples')
        .split(',')
        .map(example => example.trim())
        .map(example => (
          <button
            type="button"
            key={example}
            onClick={() => {
              onChoose(example)
              document.getElementById('help-search-input')?.focus()
            }}
          >
            {example}
          </button>
        ))}
    </div>
  )
}

function Marked({ text, words }: { text: string; words: string[] }) {
  return (
    <>
      {marks(text, words).map(({ text, hit }, index) =>
        hit ? (
          <mark key={index}>{text}</mark>
        ) : (
          <Fragment key={index}>{text}</Fragment>
        )
      )}
    </>
  )
}

function SectionText({
  section,
  sections,
  words,
  onChoose,
}: {
  section: Section
  sections: Section[]
  words: string[]
  onChoose: (id: string) => void
}) {
  const { t } = useTranslation()
  const inside = section.parent
    ? []
    : sections.filter(({ parent }) => parent === section.title)
  return (
    <article>
      <header>
        <div>
          {section.parent && <small>{section.parent}</small>}
          <h3>{section.title}</h3>
        </div>
        <a
          href={addressOf(section.id)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('help_search_open_here')} <ArrowSquareOut aria-hidden />
        </a>
      </header>
      <Blocks blocks={section.blocks} words={words} onChoose={onChoose} />
      {inside.length > 0 && (
        <nav aria-label={t('help_search_more')}>
          <h4>{t('help_search_more')}</h4>
          {inside.map(({ id, title }) => (
            <button type="button" key={id} onClick={() => onChoose(id)}>
              {title}
            </button>
          ))}
        </nav>
      )}
    </article>
  )
}

function Blocks({
  blocks,
  words,
  onChoose,
}: {
  blocks: Block[]
  words: string[]
  onChoose: (id: string) => void
}) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.type === 'code') return <pre key={index}>{block.text}</pre>
        if (block.type === 'text') {
          return (
            <p key={index}>
              {block.runs.map((run, index) => (
                <RunText
                  key={index}
                  run={run}
                  words={words}
                  onChoose={onChoose}
                />
              ))}
            </p>
          )
        }
        const List = block.numbered ? 'ol' : 'ul'
        return (
          <List key={index}>
            {block.items.map((item, index) => (
              <li key={index}>
                <Blocks blocks={item} words={words} onChoose={onChoose} />
              </li>
            ))}
          </List>
        )
      })}
    </>
  )
}

function RunText({
  run,
  words,
  onChoose,
}: {
  run: Run
  words: string[]
  onChoose: (id: string) => void
}) {
  let text = <Marked text={run.text} words={words} />
  if (run.code) text = <code>{text}</code>
  if (run.strong) text = <strong>{text}</strong>
  if (run.section) {
    return (
      <button type="button" onClick={() => onChoose(run.section!)}>
        {text}
      </button>
    )
  }
  if (run.href) {
    return (
      <a href={run.href} target="_blank" rel="noopener noreferrer">
        {text}
      </a>
    )
  }
  return text
}
