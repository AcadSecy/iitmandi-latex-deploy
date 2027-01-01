import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { debugConsole } from '@/utils/debugging'
import {
  pauser,
  readProjectFiles,
} from '../../../../project-map/frontend/js/project-files'
import {
  addFile,
  draftName,
  freeNameAt,
} from '../../../../mail-merge/frontend/js/add-file'
import {
  NewFileButtons,
  NewFileMade,
} from '../../../../mail-merge/frontend/js/components/new-file'
import {
  handoutFile,
  HandoutOptions,
  isPlainName,
  Layout,
  LAYOUTS,
  pagesFor,
  paperFor,
} from '../handout'
import { Deck, deckPaths, readDeck } from '../read-slides'
import { LayoutIcon, PagePicture } from './page-picture'
import '../../stylesheets/slides-handout.scss'

const WANTED = 'handout.tex'

type State =
  | { status: 'loading' | 'failed' | 'no-slides' }
  | { status: 'ready'; files: Map<string, string>; paths: string[]; deck: Deck }
  | { status: 'made'; path: string; slides: string }

const splitPath = (path: string) => {
  const at = path.lastIndexOf('/') + 1
  return [path.slice(0, at), path.slice(at)]
}

export default function SlidesHandoutModal({
  onClose,
}: {
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectSnapshot, project, projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const { pathInFolder } = useFileTreePathContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [options, setOptions] = useState<HandoutOptions>({
    layout: '4',
    grey: true,
    numbers: true,
    frames: true,
  })
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(false)
  const draft = useRef(draftName(WANTED))
  const choosing = useRef(0)

  // Read once, with the project as it is when the dialog opens
  const inputs = useRef({
    projectSnapshot,
    openPath: currentDocumentId && pathInFolder(currentDocumentId),
    rootPath: project?.rootDocId ? pathInFolder(project.rootDocId) : null,
  })
  useEffect(() => {
    const { projectSnapshot, openPath, rootPath } = inputs.current
    const controller = new AbortController()
    const { signal } = controller
    setState({ status: 'loading' })
    const read = async (): Promise<State> => {
      const files = await readProjectFiles(projectSnapshot)
      const paths = deckPaths(files)
      const path =
        [openPath, rootPath].find(path => path && paths.includes(path)) ??
        paths[0]
      const deck = path && (await readDeck(files, path, pauser(), signal))
      return deck
        ? { status: 'ready', files, paths, deck }
        : { status: 'no-slides' }
    }
    read().then(
      state => signal.aborted || setState(state),
      error => {
        if (signal.aborted) return
        debugConsole.error(error)
        setState({ status: 'failed' })
      }
    )
    return () => controller.abort()
  }, [attempt])

  const choose = async (path: string) => {
    if (state.status !== 'ready') return
    const number = ++choosing.current
    const deck = await readDeck(state.files, path, pauser())
    if (deck && number === choosing.current) {
      setState({ ...state, deck })
      setPage(1)
    }
  }

  const deck = state.status === 'ready' ? state.deck : null
  const [folder, name] = splitPath(deck?.path ?? '')
  const paper = useMemo(
    () => paperFor(options.layout, deck?.ratio ?? 4 / 3),
    [deck, options.layout]
  )
  const fileName = freeNameAt(fileTreeData, folder, WANTED)
  const count = deck?.slides.length ?? 0
  const perPage = Number(options.layout)
  const pages = pagesFor(count, options.layout)
  const shown = Math.min(page, pages)
  const titles = count
    ? deck!.slides.slice((shown - 1) * perPage, shown * perPage)
    : Array<string>(perPage).fill('')
  const canMake = deck !== null && isPlainName(name)

  const change = (change: Partial<HandoutOptions>) => {
    setOptions({ ...options, ...change })
    setPage(1)
  }

  const make = async () => {
    if (!deck || busy || !canMake) return
    setBusy(true)
    setProblem(false)
    try {
      const made = await addFile({
        projectId,
        root: fileTreeData,
        path: folder,
        wanted: WANTED,
        draft: draft.current,
        code: handoutFile(name, deck.ratio, options, deck.program),
      })
      setState({ status: 'made', path: folder + made, slides: name })
    } catch (error) {
      debugConsole.error(error)
      setProblem(true)
    } finally {
      setBusy(false)
    }
  }

  const layoutNames: Record<Layout, string> = {
    '2': t('slides_handout_two'),
    '3': t('slides_handout_three'),
    '4': t('slides_handout_four'),
    '6': t('slides_handout_six'),
  }
  const checks: { key: 'grey' | 'numbers' | 'frames'; label: string }[] = [
    { key: 'grey', label: t('slides_handout_grey') },
    { key: 'numbers', label: t('slides_handout_numbers') },
    { key: 'frames', label: t('slides_handout_frames') },
  ]

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="slides-handout-modal"
      dialogClassName={deck ? 'slides-handout-dialog' : undefined}
      fullscreen="sm-down"
      scrollable
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_slides_handout')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="slides-handout" tabIndex={-1}>
        {state.status === 'made' ? (
          <NewFileMade
            path={state.path}
            title={t('slides_handout_ready', { name: state.path })}
          >
            <li>{t('slides_handout_ready_compile')}</li>
            <li>{t('slides_handout_ready_slides', { name: state.slides })}</li>
            <li>{t('slides_handout_ready_print')}</li>
          </NewFileMade>
        ) : !deck ? (
          <div className="slides-handout-message" role="status">
            {state.status === 'loading' ? (
              <LoadingSpinner loadingText={t('slides_handout_reading')} />
            ) : state.status === 'no-slides' ? (
              <>
                <h3>{t('slides_handout_no_slides')}</h3>
                <p>{t('slides_handout_no_slides_text')}</p>
              </>
            ) : (
              <>
                <p>{t('slides_handout_failed')}</p>
                <OLButton
                  variant="secondary"
                  onClick={() => setAttempt(attempt + 1)}
                >
                  {t('slides_handout_again')}
                </OLButton>
              </>
            )}
          </div>
        ) : (
          <div className="slides-handout-main">
            <div className="slides-handout-choices">
              {problem && (
                <Notification
                  type="error"
                  content={t('slides_handout_not_added')}
                />
              )}
              {!canMake && (
                <Notification
                  type="warning"
                  content={t('slides_handout_odd_name', { name })}
                />
              )}
              {state.status === 'ready' && state.paths.length > 1 && (
                <label className="slides-handout-deck">
                  {t('slides_handout_which')}
                  <OLFormSelect
                    value={deck.path}
                    onChange={event => choose(event.target.value)}
                  >
                    {state.paths.map(path => (
                      <option key={path}>{path}</option>
                    ))}
                  </OLFormSelect>
                </label>
              )}
              <fieldset className="slides-handout-layouts">
                <legend>{t('slides_handout_layout')}</legend>
                {LAYOUTS.map(layout => (
                  <label key={layout}>
                    <input
                      type="radio"
                      name="slides-handout-layout"
                      checked={options.layout === layout}
                      onChange={() => change({ layout })}
                    />
                    <LayoutIcon layout={layout} ratio={deck.ratio} />
                    <span>{layoutNames[layout]}</span>
                  </label>
                ))}
              </fieldset>
              <div className="slides-handout-checks">
                {checks.map(({ key, label }) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={options[key]}
                      onChange={event =>
                        change({ [key]: event.target.checked })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <p className="slides-handout-note">{t('slides_handout_steps')}</p>
            </div>
            <div className="slides-handout-view">
              <div
                className="slides-handout-sheet"
                role="img"
                aria-label={t('slides_handout_picture', {
                  layout: layoutNames[options.layout],
                  number: shown,
                })}
              >
                <PagePicture
                  paper={paper}
                  titles={titles}
                  page={shown}
                  {...options}
                />
              </div>
              <div className="slides-handout-pages">
                <OLButton
                  variant="ghost"
                  disabled={shown === 1}
                  aria-label={t('slides_handout_before')}
                  onClick={() => setPage(shown - 1)}
                >
                  <CaretLeft size={18} aria-hidden />
                </OLButton>
                <span role="status">
                  {t('slides_handout_page', { number: shown, count: pages })}
                </span>
                <OLButton
                  variant="ghost"
                  disabled={shown === pages}
                  aria-label={t('slides_handout_next')}
                  onClick={() => setPage(shown + 1)}
                >
                  <CaretRight size={18} aria-hidden />
                </OLButton>
              </div>
            </div>
          </div>
        )}
      </OLModalBody>
      <OLModalFooter>
        {state.status === 'made' ? (
          <NewFileButtons
            path={state.path}
            closeLabel={t('slides_handout_look')}
            compileLabel={t('slides_handout_compile')}
            onClose={onClose}
          />
        ) : (
          <>
            {count > 0 && (
              <span className="slides-handout-count">
                {t('slides_handout_count', { slides: count, count: pages })}
              </span>
            )}
            <OLButton variant="secondary" onClick={onClose}>
              {deck ? t('cancel') : t('close')}
            </OLButton>
            {deck && (
              <OLButton
                variant="primary"
                onClick={make}
                disabled={!canMake}
                isLoading={busy}
                loadingLabel={t('slides_handout_making')}
              >
                {t('slides_handout_make', { name: fileName })}
              </OLButton>
            )}
          </>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
