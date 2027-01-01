import {
  KeyboardEvent,
  PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import Notification from '@/shared/components/notification'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { debugConsole } from '@/utils/debugging'
import {
  pauser,
  readProjectFiles,
} from '../../../../project-map/frontend/js/project-files'
import { namesIn } from '../../../../paste-image/frontend/js/utils/upload-pasted-image'
import { addSlides, draftName, folderAt, freeSlidesName } from '../add-slides'
import {
  change,
  choose,
  chosenSlides,
  citedPapers,
  Deck,
  isFull,
  LENGTHS,
  makeDeck,
  Minutes,
  move,
  Slide,
} from '../deck'
import { readReport, Report } from '../report'
import { DeckOptions, Shape, slidesFile, Theme, THEMES } from '../write-slides'
import { editableText } from '../editable-text'
import SlideEditor from './slide-editor'
import SlidePicture, { SlideLook } from './slide-picture'
import '../../stylesheets/slides-maker.scss'

type State =
  | { status: 'loading' | 'failed' | 'no-main' | 'is-deck' }
  | { status: 'ready'; report: Report }
  | { status: 'done'; name: string; path: string }

const SHAPES: { value: Shape; label: string }[] = [
  { value: '169', label: '16:9' },
  { value: '43', label: '4:3' },
]
// Names of themes, the same in every language
const THEME_NAMES: Record<Exclude<Theme, 'simple'>, string> = {
  madrid: 'Madrid',
  frankfurt: 'Frankfurt',
  metropolis: 'Metropolis',
}

/** About how long the slides take, with a little over a minute for each */
function minutesFor(slides: Slide[]) {
  const content = slides.filter(
    ({ kind }) => !['title', 'outline', 'references', 'end'].includes(kind)
  )
  return Math.max(1, Math.round(content.length * 1.15))
}

export default function SlidesMakerModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { projectSnapshot, project, projectId, name } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const { pathInFolder, previewByPath } = useFileTreePathContext()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [deck, setDeck] = useState<Deck | null>(null)
  const [minutes, setMinutes] = useState<Minutes>(10)
  const [theme, setTheme] = useState<Theme>('simple')
  const [shape, setShape] = useState<Shape>('169')
  const [selected, setSelected] = useState<string | null>(null)
  const [onlyChosen, setOnlyChosen] = useState(false)
  // on a phone, one slide or all of them
  const [showsOne, setShowsOne] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const draft = useRef(draftName())

  // Read once, with the project as it is when the dialog opens
  const inputs = useRef({ projectSnapshot, project, name, pathInFolder })
  useEffect(() => {
    const { projectSnapshot, project, name, pathInFolder } = inputs.current
    const controller = new AbortController()
    setState({ status: 'loading' })
    const read = async () => {
      const sources = await readProjectFiles(projectSnapshot)
      const root = project?.rootDocId ? pathInFolder(project.rootDocId) : null
      const paths = [
        ...projectSnapshot.getDocPaths(),
        ...projectSnapshot.getBinaryFilePathsWithHash().map(({ path }) => path),
      ]
      return await readReport(
        sources,
        root,
        paths,
        name,
        pauser(),
        controller.signal
      )
    }
    read().then(
      report => {
        if (controller.signal.aborted) return
        if (!report) setState({ status: 'no-main' })
        else if (/\\documentclass[^{]*\{beamer\}/.test(report.preamble)) {
          setState({ status: 'is-deck' })
        } else {
          const deck = makeDeck(report)
          setDeck(deck)
          setSelected(deck.slides[0].id)
          setState({ status: 'ready', report })
        }
      },
      error => {
        if (controller.signal.aborted) return
        debugConsole.error(error)
        setState({ status: 'failed' })
      }
    )
    return () => controller.abort()
  }, [attempt])

  const report = state.status === 'ready' ? state.report : null
  const fileName = useMemo(
    () =>
      report
        ? freeSlidesName(
            namesIn(folderAt(fileTreeData, report.folder) ?? undefined)
          )
        : '',
    [fileTreeData, report]
  )
  const chosen = useMemo(() => (deck ? chosenSlides(deck) : []), [deck])

  const pictureOf = useCallback(
    (file: string) => {
      const found = previewByPath(file)
      return found && /^(?:png|jpe?g|gif|webp|svg)$/i.test(found.extension)
        ? found.url
        : null
    },
    [previewByPath]
  )
  const sections = useMemo(() => {
    const groups = new Set(
      chosen.flatMap(({ group }) => (group === -1 ? [] : [group]))
    )
    return [...groups].map(group => deck!.groups[group])
  }, [chosen, deck])
  const references = useMemo(() => {
    if (!deck || !report) return []
    return citedPapers(deck).map(key => {
      const { authors, year, title, entry } = report.papers.get(key)!
      return (
        entry ?? [authors, year && `(${year})`, title].filter(Boolean).join(' ')
      )
    })
  }, [deck, report])
  const details = deck?.details
  const look = useMemo(
    (): SlideLook | null =>
      report && details
        ? {
            theme,
            shape,
            macros: report.macros,
            details,
            sections,
            references,
            pictureOf,
          }
        : null,
    [details, pictureOf, references, report, sections, shape, theme]
  )

  const make = async () => {
    if (!report || !deck || busy) return
    setBusy(true)
    setProblem(null)
    const options: DeckOptions = {
      theme,
      shape,
      compiler: project?.compiler,
    }
    try {
      const code = slidesFile(deck, report, options)
      const name = await addSlides(
        projectId,
        fileTreeData,
        report.folder,
        code,
        draft.current
      )
      setState({ status: 'done', name, path: report.folder + name })
    } catch (error) {
      debugConsole.error(error)
      setProblem(t('slides_maker_not_added'))
    } finally {
      setBusy(false)
    }
  }

  const slide = deck?.slides.find(({ id }) => id === selected)
  const isReady = state.status === 'ready' && deck !== null && look !== null
  const nothing = isReady && deck.slides.length <= 4

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="slides-maker-modal"
      dialogClassName={
        isReady ? 'slides-maker-dialog' : 'slides-maker-dialog-small'
      }
      fullscreen="md-down"
      scrollable
      backdrop={isReady ? 'static' : true}
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('slides_maker')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="slides-maker" data-one={showsOne || undefined}>
        {isReady ? (
          <>
            <div className="slides-maker-bar">
              <div className="slides-maker-choice">
                <span id="slides-maker-length">{t('slides_maker_length')}</span>
                <OLToggleButtonGroup
                  type="radio"
                  name="slides-maker-length"
                  value={minutes}
                  onChange={(minutes: Minutes) => {
                    setMinutes(minutes)
                    setDeck(deck => deck && choose(deck, minutes))
                  }}
                  aria-labelledby="slides-maker-length"
                >
                  {LENGTHS.map(length => (
                    <OLToggleButton
                      key={length}
                      variant="secondary"
                      id={`slides-maker-length-${length}`}
                      value={length}
                    >
                      {t('slides_maker_minutes', { minutes: length })}
                    </OLToggleButton>
                  ))}
                </OLToggleButtonGroup>
              </div>
              <div className="slides-maker-choice">
                <span id="slides-maker-shape">{t('slides_maker_shape')}</span>
                <OLToggleButtonGroup
                  type="radio"
                  name="slides-maker-shape"
                  value={shape}
                  onChange={setShape}
                  aria-labelledby="slides-maker-shape"
                >
                  {SHAPES.map(({ value, label }) => (
                    <OLToggleButton
                      key={value}
                      variant="secondary"
                      id={`slides-maker-shape-${value}`}
                      value={value}
                    >
                      {label}
                    </OLToggleButton>
                  ))}
                </OLToggleButtonGroup>
              </div>
              <div className="slides-maker-choice">
                <label htmlFor="slides-maker-theme">
                  {t('slides_maker_theme')}
                </label>
                <OLFormSelect
                  id="slides-maker-theme"
                  value={theme}
                  onChange={event => setTheme(event.target.value as Theme)}
                >
                  {THEMES.map(theme => (
                    <option key={theme} value={theme}>
                      {theme === 'simple'
                        ? t('slides_maker_simple')
                        : THEME_NAMES[theme]}
                    </option>
                  ))}
                </OLFormSelect>
              </div>
              <label className="slides-maker-only">
                <input
                  type="checkbox"
                  checked={onlyChosen}
                  onChange={() => setOnlyChosen(!onlyChosen)}
                />
                {t('slides_maker_only_chosen')}
              </label>
            </div>
            {nothing && (
              <Notification
                type="info"
                content={t('slides_maker_little')}
                className="slides-maker-note"
              />
            )}
            {problem && (
              <Notification
                type="error"
                content={problem}
                className="slides-maker-note"
              />
            )}
            <div className="slides-maker-main">
              <SlideGrid
                deck={deck}
                look={look}
                selected={selected}
                onlyChosen={onlyChosen}
                hasReferences={references.length > 0}
                leftOut={<LeftOut report={state.report} />}
                onSelect={id => {
                  setSelected(id)
                  setShowsOne(true)
                }}
                onChange={setDeck}
              />
              {slide && (
                <SlideEditor
                  deck={deck}
                  slide={slide}
                  look={look}
                  onChange={update => setDeck(deck => deck && update(deck))}
                  onBack={() => setShowsOne(false)}
                />
              )}
            </div>
          </>
        ) : state.status === 'done' ? (
          <Done path={state.path} />
        ) : state.status === 'loading' ? (
          <div className="slides-maker-message" role="status">
            <OLSpinner size="lg" />
            <p>{t('slides_maker_reading')}</p>
          </div>
        ) : (
          <div className="slides-maker-message" role="status">
            <p>
              {state.status === 'no-main'
                ? t('slides_maker_no_main')
                : state.status === 'is-deck'
                  ? t('slides_maker_is_deck')
                  : t('slides_maker_failed')}
            </p>
            {state.status === 'failed' && (
              <OLButton
                variant="secondary"
                onClick={() => setAttempt(attempt => attempt + 1)}
              >
                {t('slides_maker_try_again')}
              </OLButton>
            )}
          </div>
        )}
      </OLModalBody>
      <OLModalFooter>
        {state.status === 'done' ? (
          <DoneButtons path={state.path} onClose={onClose} />
        ) : (
          <>
            {isReady && (
              <span className="slides-maker-count" role="status">
                {t('slides_maker_count', {
                  count: chosen.length,
                  minutes: minutesFor(chosen),
                })}
              </span>
            )}
            <OLButton variant="secondary" onClick={onClose}>
              {isReady ? t('cancel') : t('close')}
            </OLButton>
            {isReady && (
              <OLButton
                variant="primary"
                onClick={make}
                disabled={chosen.length === 0}
                isLoading={busy}
                loadingLabel={t('slides_maker_making')}
              >
                {t('slides_maker_make', { name: fileName })}
              </OLButton>
            )}
          </>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

/** What the slides cannot show, so that nobody thinks it was forgotten */
function LeftOut({ report: { leftOut } }: { report: Report }) {
  const { t } = useTranslation()
  const lines = [
    leftOut.pictures > 0 &&
      t('slides_maker_lost_pictures', { count: leftOut.pictures }),
    leftOut.tables > 0 &&
      t('slides_maker_large_tables', { count: leftOut.tables }),
    leftOut.drawings > 0 &&
      t('slides_maker_large_drawings', { count: leftOut.drawings }),
    leftOut.code > 0 && t('slides_maker_left_code', { count: leftOut.code }),
  ].filter(Boolean)
  if (lines.length === 0) return null
  return <p className="slides-maker-left-out">{lines.join(' ')}</p>
}

const pictureButton = (id: string) => `slides-maker-${id}`

/** All slides to tick, in their order. They can be dragged with a mouse. */
function SlideGrid({
  deck,
  look,
  selected,
  onlyChosen,
  hasReferences,
  leftOut,
  onSelect,
  onChange,
}: {
  deck: Deck
  look: SlideLook
  selected: string | null
  onlyChosen: boolean
  hasReferences: boolean
  leftOut: React.ReactNode
  onSelect: (id: string) => void
  onChange: (update: (deck: Deck | null) => Deck | null) => void
}) {
  const { t } = useTranslation()
  const kindNames: Record<Slide['kind'], string> = {
    title: t('slides_maker_kind_title'),
    outline: t('slides_maker_kind_outline'),
    points: t('slides_maker_kind_points'),
    list: t('slides_maker_kind_list'),
    figure: t('slides_maker_kind_figure'),
    table: t('slides_maker_kind_table'),
    equation: t('slides_maker_kind_equation'),
    statement: t('slides_maker_kind_statement'),
    references: t('slides_maker_kind_references'),
    end: t('slides_maker_kind_end'),
  }
  const drag = useRef<{ id: string; x: number; y: number; on: boolean } | null>(
    null
  )
  const [dragged, setDragged] = useState<string | null>(null)
  const shown = deck.slides.filter(
    ({ kind, on }) =>
      (kind !== 'references' || hasReferences) && (on || !onlyChosen)
  )
  const numbers = new Map(
    chosenSlides(deck).map(({ id }, index) => [id, index + 1])
  )
  const focus = (id: string) =>
    window.setTimeout(() => document.getElementById(pictureButton(id))?.focus())

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ]
    const other = by && shown[index + by]
    if (!other) return
    event.preventDefault()
    const { id } = shown[index]
    if (event.altKey) {
      const to = deck.slides.findIndex(slide => slide.id === other.id)
      onChange(deck => deck && move(deck, id, to))
      focus(id)
    } else {
      focus(other.id)
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    const start = drag.current
    if (!start) return
    // let go outside of the window
    if (event.buttons === 0) {
      endDrag()
      return
    }
    if (!start.on) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8) {
        return
      }
      start.on = true
      setDragged(start.id)
    }
    const over = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-slide]')?.dataset.slide
    if (over && over !== start.id) {
      const to = deck.slides.findIndex(({ id }) => id === over)
      onChange(deck => deck && move(deck, start.id, to))
    }
  }
  const endDrag = () => {
    drag.current = null
    setDragged(null)
  }

  return (
    <div className="slides-maker-all">
      <p className="slides-maker-hint">
        {t('slides_maker_hint')} <span>{t('slides_maker_hint_drag')}</span>
      </p>
      <ol
        className="slides-maker-grid"
        data-shape={look.shape}
        data-dragging={dragged ? true : undefined}
      >
        {shown.map((slide, index) => {
          const name = editableText(slide.title, look.macros)
          const number = numbers.get(slide.id)
          const isSelected = slide.id === selected
          const kind = kindNames[slide.kind]
          return (
            <li
              key={slide.id}
              data-slide={slide.id}
              data-on={slide.on || undefined}
              data-selected={isSelected || undefined}
              data-dragged={slide.id === dragged || undefined}
            >
              <button
                type="button"
                id={pictureButton(slide.id)}
                aria-pressed={isSelected}
                aria-label={
                  number
                    ? t('slides_maker_slide', { number, name, kind })
                    : t('slides_maker_slide_out', { name, kind })
                }
                onClick={() => onSelect(slide.id)}
                onKeyDown={event => onKeyDown(event, index)}
                onPointerDown={event => {
                  if (event.pointerType === 'touch' || event.button !== 0) {
                    return
                  }
                  event.currentTarget.setPointerCapture?.(event.pointerId)
                  drag.current = {
                    id: slide.id,
                    x: event.clientX,
                    y: event.clientY,
                    on: false,
                  }
                }}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <SlidePicture slide={slide} look={look} />
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={slide.on}
                  aria-label={t('slides_maker_use_name', { name, kind })}
                  onChange={() =>
                    onChange(
                      deck =>
                        deck &&
                        change(deck, slide.id, slide => ({
                          ...slide,
                          on: !slide.on,
                        }))
                    )
                  }
                />
                <span className="slides-maker-number">{number}</span>
                <span className="slides-maker-name" title={name}>
                  {name}
                </span>
                {slide.on && isFull(slide) && (
                  <span
                    className="slides-maker-dot"
                    title={t('slides_maker_full')}
                  />
                )}
              </label>
            </li>
          )
        })}
      </ol>
      {leftOut}
    </div>
  )
}

/** Opens the new file as soon as the file tree has it */
function useOpenSlides(path: string) {
  const { findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const found = findEntityByPath(path)
  const id = found?.type === 'doc' ? found.entity._id : null
  const opened = useRef(false)
  useEffect(() => {
    if (!id || opened.current) return
    opened.current = true
    openDocWithId(id)
  }, [id, openDocWithId])
  return id !== null && currentDocumentId === id
}

function Done({ path }: { path: string }) {
  const { t } = useTranslation()
  useOpenSlides(path)
  return (
    <div className="slides-maker-done">
      <CheckCircle size={48} weight="duotone" aria-hidden />
      <h3>{t('slides_maker_done', { name: path })}</h3>
      <ul>
        <li>{t('slides_maker_done_compile', { name: path })}</li>
        <li>{t('slides_maker_done_report')}</li>
        <li>{t('slides_maker_done_edit')}</li>
        <li>{t('slides_maker_done_present')}</li>
      </ul>
    </div>
  )
}

function DoneButtons({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation()
  const { startCompile, compiling } = useDetachCompileContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const found = findEntityByPath(path)
  // the compile takes the open file, so that one has to be the slides
  const isOpen =
    found?.type === 'doc' &&
    found.entity._id === currentDocumentId &&
    currentDocument?.doc_id === currentDocumentId
  return (
    <>
      <OLButton variant="secondary" onClick={onClose}>
        {t('slides_maker_look_first')}
      </OLButton>
      <OLButton
        variant="primary"
        disabled={!isOpen || compiling}
        onClick={() => {
          startCompile()
          onClose()
        }}
      >
        {t('slides_maker_compile')}
      </OLButton>
    </>
  )
}
