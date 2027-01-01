import {
  DragEvent,
  useCallback,
  useDeferredValue,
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
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import { useProjectContext } from '@/shared/context/project-context'
import { useUserContext } from '@/shared/context/user-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import useDebounce from '@/shared/hooks/use-debounce'
import { debugConsole } from '@/utils/debugging'
import { pauser } from '../../../../project-map/frontend/js/project-files'
import { namesIn } from '../../../../paste-image/frontend/js/utils/upload-pasted-image'
import { folderAt } from '../../../../slides-maker/frontend/js/add-slides'
import { freeNameAt } from '../../../../mail-merge/frontend/js/add-file'
import { wholePreamble } from '../../../../hindi-typing/frontend/js/hindi-setup'
import {
  readTarget,
  usualTop,
} from '../../../../text-converter/frontend/js/convert'
import { missingPackages } from '../../../../text-converter/frontend/js/insertion'
import type {
  Level,
  Target,
} from '../../../../text-converter/frontend/js/to-latex'
import LatexView from '../../../../text-converter/frontend/js/components/latex-view'
import ResultNotes from '../../../../text-converter/frontend/js/components/result-notes'
import { useFileChange } from '../../../../reference-check/frontend/js/use-file-change'
import { MAX_BYTES, Notebook, NotebookError, parseNotebook } from '../notebook'
import { PictureState, preparePicture } from '../pictures'
import {
  Choice,
  Choices,
  firstChoice,
  notebookTitle,
  OWN_TARGET,
  packageLines,
  safeName,
  writeNotebook,
  Written,
} from '../write-notebook'
import {
  AddError,
  addNotebook,
  freeFolderName,
  Progress,
} from '../add-notebook'
import { putInReport } from '../report-place'
import CellCard from './cell-card'
import ChooseNotebook, { FileProblem } from './choose-notebook'
import NotebookNotes from './notebook-notes'
import '../../../../text-converter/frontend/stylesheets/text-converter.scss'
import '../../stylesheets/notebook-import.scss'

type Main = {
  path: string
  preamble: string
  target: Target
  top: Level
}
type Ready = {
  notebook: Notebook
  pictures: Map<string, PictureState>
  urls: Map<string, string>
}
type State =
  | { status: 'choose'; problem: FileProblem | null }
  | { status: 'reading' }
  | { status: 'ready'; ready: Ready }
  | { status: 'adding'; ready: Ready; progress: Progress }
  | { status: 'done'; file: string; folder: string; written: Written }

const LINES = [15, 30, 60, 400]

const readText = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })

const withoutHandles = (urls: Map<string, string> | undefined) =>
  urls?.forEach(url => URL.revokeObjectURL(url))

export default function NotebookImportModal({
  onClose,
}: {
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectSnapshot, project, projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const { pathInFolder } = useFileTreePathContext()
  const user = useUserContext()
  const [state, setState] = useState<State>({ status: 'choose', problem: null })
  const [main, setMain] = useState<Main | null>(null)
  const [inProject, setInProject] = useState<string[]>([])
  const [isOver, setOver] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const [choices, setChoices] = useState<Choices>({})
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const [result, setResult] = useState<'file' | 'sections'>('file')
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState(() =>
    [user?.first_name, user?.last_name].filter(Boolean).join(' ')
  )
  const [top, setTop] = useState<Level | null>(null)
  const [dropSetup, setDropSetup] = useState(true)
  const [keepWarnings, setKeepWarnings] = useState(false)
  const [lines, setLines] = useState(LINES[1])
  const [view, setView] = useState<'parts' | 'latex'>('parts')

  const stop = useRef<AbortController | null>(null)
  const urls = useRef<Map<string, string>>()
  useEffect(
    () => () => {
      stop.current?.abort()
      withoutHandles(urls.current)
    },
    []
  )

  // What the project says about the report, read when the dialog opens
  const inputs = useRef({ projectSnapshot, project, pathInFolder })
  useEffect(() => {
    let current = true
    const { projectSnapshot, project, pathInFolder } = inputs.current
    const read = async () => {
      await projectSnapshot.refresh()
      if (!current) return
      const isNotebook = (path: string) => /\.ipynb$/i.test(path)
      setInProject([
        ...projectSnapshot.getDocPaths().filter(isNotebook),
        ...projectSnapshot
          .getBinaryFilePathsWithHash()
          .filter(({ path, size }) => isNotebook(path) && size <= MAX_BYTES)
          .map(({ path }) => path),
      ])
      const path = project?.rootDocId ? pathInFolder(project.rootDocId) : null
      const text = path ? projectSnapshot.getDocContents(path) : null
      if (!path || !text) return
      const preamble = wholePreamble(
        { read: name => projectSnapshot.getDocContents(name) ?? null },
        path,
        text
      )
      const target = readTarget(text, project?.compiler, preamble)
      if (!target.documentClass) return
      setMain({ path, preamble, target, top: usualTop(target, text) })
    }
    read().catch(error => debugConsole.error(error))
    return () => {
      current = false
    }
  }, [])

  const open = useCallback(
    async (read: () => Promise<string>, name: string) => {
      stop.current?.abort()
      const controller = new AbortController()
      stop.current = controller
      const { signal } = controller
      setState({ status: 'reading' })
      setProblem(null)
      try {
        const text = await read()
        // lets the page show that it is reading
        await new Promise(resolve => setTimeout(resolve, 30))
        if (signal.aborted) return
        const notebook = parseNotebook(text, name)
        const pictures = new Map<string, PictureState>()
        const handles = new Map<string, string>()
        const pause = pauser()
        for (const picture of notebook.pictures) {
          const state = await preparePicture(picture)
          pictures.set(picture.id, state)
          if ('blob' in state) {
            handles.set(picture.id, URL.createObjectURL(state.blob))
          }
          await pause()
          if (signal.aborted) {
            withoutHandles(handles)
            return
          }
        }
        withoutHandles(urls.current)
        urls.current = handles
        setChoices(
          Object.fromEntries(
            notebook.cells.map(cell => [cell.id, firstChoice(cell)])
          )
        )
        setCaptions({})
        setTitle(notebookTitle(notebook) || notebook.name)
        setView('parts')
        setState({
          status: 'ready',
          ready: { notebook, pictures, urls: handles },
        })
      } catch (error) {
        if (signal.aborted) return
        debugConsole.error(error)
        setState({
          status: 'choose',
          problem:
            error instanceof NotebookError ? error.problem : 'unreadable',
        })
      }
    },
    []
  )

  const openFile = useCallback(
    (file: File) => {
      if (file.size > MAX_BYTES) {
        setState({ status: 'choose', problem: 'too-large' })
      } else {
        open(() => readText(file), file.name)
      }
    },
    [open]
  )
  const openPath = useCallback(
    (path: string) =>
      open(async () => {
        const text =
          projectSnapshot.getDocContents(path) ??
          (await projectSnapshot.getBinaryFileContents(path))
        if (typeof text !== 'string') throw new Error(`no text in ${path}`)
        return text
      }, path),
    [open, projectSnapshot]
  )

  const ready =
    state.status === 'ready' || state.status === 'adding' ? state.ready : null
  const canAddTo = main !== null && !main.target.isBeamer
  const folder = main ? main.path.replace(/[^/]*$/, '') : ''
  const stem = ready ? safeName(ready.notebook.name) : ''
  const fileName = useMemo(
    () => (stem ? freeNameAt(fileTreeData, folder, `${stem}.tex`) : ''),
    [fileTreeData, folder, stem]
  )
  const isFile = result === 'file' || !canAddTo
  // a long notebook is not written again for every letter that is typed
  const words = useMemo(
    () => ({ title, author, captions }),
    [author, captions, title]
  )
  const laterWords = useDebounce(words, 350)
  const settings = useMemo(
    () => ({
      result: isFile ? ('file' as const) : ('sections' as const),
      top: top ?? main?.top ?? 'section',
      dropSetup,
      keepWarnings,
      lines,
    }),
    [dropSetup, isFile, keepWarnings, lines, main, top]
  )
  const write = useCallback(
    (
      ready: Ready,
      folder: string,
      choices: Choices,
      options: typeof settings & typeof words
    ) =>
      writeNotebook(
        ready.notebook,
        choices,
        ready.pictures,
        { ...options, folder },
        main?.target ?? OWN_TARGET
      ),
    [main]
  )
  const laterChoices = useDeferredValue(choices)
  const laterSettings = useDeferredValue(settings)
  const pictureFolder = useMemo(
    () =>
      freeFolderName(
        namesIn(folderAt(fileTreeData, folder) ?? undefined),
        `${stem}-pictures`
      ),
    [fileTreeData, folder, stem]
  )
  const written = useMemo(
    () =>
      ready
        ? write(ready, pictureFolder, laterChoices, {
            ...laterSettings,
            ...laterWords,
          })
        : null,
    [laterChoices, laterSettings, laterWords, pictureFolder, ready, write]
  )

  const chosen = ready
    ? ready.notebook.cells.filter(({ id }) => choices[id]?.on).length
    : 0
  const onChoice = useCallback(
    (id: string, choice: Choice) =>
      setChoices(choices => ({ ...choices, [id]: choice })),
    []
  )
  const onCaption = useCallback(
    (id: string, caption: string) =>
      setCaptions(captions => ({ ...captions, [id]: caption })),
    []
  )
  const pictureUrl = useCallback((id: string) => ready?.urls.get(id), [ready])

  const add = async () => {
    if (!ready || state.status !== 'ready') return
    const controller = new AbortController()
    stop.current = controller
    setProblem(null)
    setState({
      status: 'adding',
      ready,
      progress: { done: 0, all: (written?.pictures.length ?? 0) + 1 },
    })
    let last: Written | null = null
    try {
      const { file } = await addNotebook({
        projectId,
        root: fileTreeData,
        path: folder,
        stem,
        write: name =>
          (last = write(ready, name, choices, { ...settings, ...words })),
        signal: controller.signal,
        onProgress: progress =>
          setState(state =>
            state.status === 'adding' ? { ...state, progress } : state
          ),
      })
      setState({ status: 'done', file, folder, written: last! })
    } catch (error) {
      setState({ status: 'ready', ready })
      if (!(error instanceof AddError)) throw error
      const why = {
        stopped: t('notebook_import_stopped'),
        'not-logged-in': t('notebook_import_not_logged_in'),
        'too-large': t('notebook_import_picture_large'),
        busy: t('notebook_import_busy'),
        failed: t('notebook_import_failed'),
      }[error.problem]
      const rest = error.leftFolder
        ? t('notebook_import_left_folder', { name: error.leftFolder })
        : t('notebook_import_nothing_added')
      setProblem(`${why} ${rest}`)
    }
  }

  const isWorking = state.status === 'adding'
  const canDrop = state.status === 'choose' || state.status === 'ready'
  const onDrag = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    setOver(canDrop && event.type !== 'dragleave')
  }
  const onDrop = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    setOver(false)
    const file = event.dataTransfer.files[0]
    if (file && canDrop) openFile(file)
  }

  const all = ready?.notebook.cells ?? []
  const setAll = (change: Partial<Choice>) =>
    setChoices(choices =>
      Object.fromEntries(
        Object.entries(choices).map(([id, choice]) => [
          id,
          { ...choice, ...change },
        ])
      )
    )
  const codeCells = all.filter(({ kind }) => kind === 'code')
  const shown = codeCells.every(({ id }) => choices[id]?.output)
    ? codeCells.every(({ id }) => choices[id]?.code)
      ? 'both'
      : codeCells.every(({ id }) => !choices[id]?.code)
        ? 'results'
        : ''
    : codeCells.every(({ id }) => !choices[id]?.output && choices[id]?.code)
      ? 'code'
      : ''

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={() => {
        if (!isWorking) onClose()
      }}
      id="notebook-import-modal"
      dialogClassName={
        ready ? 'notebook-import-dialog' : 'notebook-import-dialog-small'
      }
      fullscreen="md-down"
      scrollable
      backdrop={ready ? 'static' : true}
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader closeButton={!isWorking}>
        <OLModalTitle>{t('toolbox_notebook_import')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody
        className="notebook-import"
        tabIndex={-1}
        data-over={isOver || undefined}
        onDragEnter={onDrag}
        onDragOver={onDrag}
        onDragLeave={onDrag}
        onDrop={onDrop}
      >
        {state.status === 'choose' && (
          <ChooseNotebook
            problem={state.problem}
            inProject={inProject}
            isOver={isOver}
            onFile={openFile}
            onPath={openPath}
          />
        )}
        {state.status === 'reading' && (
          <div className="notebook-import-message" role="status">
            <OLSpinner size="lg" />
            <p>{t('notebook_import_reading')}</p>
          </div>
        )}
        {state.status === 'adding' && (
          <div className="notebook-import-message">
            <label id="notebook-import-progress">
              {t('notebook_import_adding', {
                done: state.progress.done,
                all: state.progress.all,
              })}
            </label>
            <progress
              aria-labelledby="notebook-import-progress"
              value={state.progress.done}
              max={state.progress.all}
            />
            <p className="notebook-import-hint" role="status">
              {t('notebook_import_wait')}
            </p>
          </div>
        )}
        {state.status === 'ready' && ready && written && (
          <>
            {problem && (
              <div className="notebook-import-problem">
                <Notification type="error" content={problem} />
              </div>
            )}
            <div className="notebook-import-main">
              <div className="notebook-import-settings">
                <p className="notebook-import-name">
                  <strong>{ready.notebook.name}.ipynb</strong>
                  <OLButton
                    variant="link"
                    size="sm"
                    onClick={() =>
                      setState({ status: 'choose', problem: null })
                    }
                  >
                    {t('notebook_import_another')}
                  </OLButton>
                </p>
                <fieldset>
                  <legend>{t('notebook_import_result')}</legend>
                  <label className="notebook-import-option">
                    <input
                      type="radio"
                      name="notebook-import-result"
                      checked={isFile}
                      onChange={() => setResult('file')}
                    />
                    <span>
                      {t('notebook_import_result_file')}
                      <small>{t('notebook_import_result_file_text')}</small>
                    </span>
                  </label>
                  <label
                    className="notebook-import-option"
                    data-disabled={!canAddTo || undefined}
                  >
                    <input
                      type="radio"
                      name="notebook-import-result"
                      checked={!isFile}
                      disabled={!canAddTo}
                      onChange={() => setResult('sections')}
                    />
                    <span>
                      {t('notebook_import_result_parts')}
                      <small>
                        {canAddTo
                          ? t('notebook_import_result_parts_text', {
                              name: main.path,
                            })
                          : main
                            ? t('notebook_import_is_deck')
                            : t('notebook_import_no_main')}
                      </small>
                    </span>
                  </label>
                </fieldset>
                {isFile ? (
                  <div className="notebook-import-fields">
                    <label htmlFor="notebook-import-title">{t('title')}</label>
                    <input
                      id="notebook-import-title"
                      type="text"
                      className="form-control form-control-sm"
                      value={title}
                      maxLength={300}
                      onChange={event => setTitle(event.target.value)}
                    />
                    <label htmlFor="notebook-import-author">
                      {t('author')}
                    </label>
                    <input
                      id="notebook-import-author"
                      type="text"
                      className="form-control form-control-sm"
                      value={author}
                      maxLength={200}
                      onChange={event => setAuthor(event.target.value)}
                    />
                  </div>
                ) : (
                  <div className="notebook-import-fields">
                    <label htmlFor="notebook-import-top">
                      {t('text_conv_top')}
                    </label>
                    <OLFormSelect
                      id="notebook-import-top"
                      size="sm"
                      value={settings.top}
                      onChange={event => setTop(event.target.value as Level)}
                    >
                      {main!.target.hasChapters && (
                        <option value="chapter">
                          {t('text_conv_chapter')}
                        </option>
                      )}
                      <option value="section">{t('text_conv_section')}</option>
                      <option value="subsection">
                        {t('text_conv_subsection')}
                      </option>
                      <option value="subsubsection">
                        {t('text_conv_subsubsection')}
                      </option>
                    </OLFormSelect>
                  </div>
                )}
                <div className="notebook-import-fields">
                  <label htmlFor="notebook-import-lines">
                    {t('notebook_import_longest')}
                  </label>
                  <OLFormSelect
                    id="notebook-import-lines"
                    size="sm"
                    value={lines}
                    onChange={event => setLines(Number(event.target.value))}
                  >
                    {LINES.map(count => (
                      <option key={count} value={count}>
                        {t('notebook_import_lines', { count })}
                      </option>
                    ))}
                  </OLFormSelect>
                </div>
                <label className="notebook-import-check">
                  <input
                    type="checkbox"
                    checked={dropSetup}
                    onChange={event => setDropSetup(event.target.checked)}
                  />
                  {t('notebook_import_drop_setup')}
                </label>
                <label className="notebook-import-check">
                  <input
                    type="checkbox"
                    checked={!keepWarnings}
                    onChange={event => setKeepWarnings(!event.target.checked)}
                  />
                  {t('notebook_import_drop_warnings')}
                </label>
                <NotebookNotes
                  left={written.left}
                  hasHindi={written.hasHindi}
                />
                <ResultNotes notes={written.notes} hidden={['rule']} />
              </div>
              <div className="notebook-import-content">
                <div className="notebook-import-bar">
                  <label className="notebook-import-check">
                    <input
                      type="checkbox"
                      checked={chosen === all.length}
                      ref={element => {
                        if (element) {
                          element.indeterminate =
                            chosen > 0 && chosen < all.length
                        }
                      }}
                      onChange={() => setAll({ on: chosen < all.length })}
                    />
                    {t('notebook_import_all')}
                  </label>
                  {codeCells.length > 0 && (
                    <OLFormSelect
                      size="sm"
                      className="notebook-import-shown"
                      aria-label={t('notebook_import_of_code')}
                      value={shown}
                      onChange={event => {
                        const { value } = event.target
                        setAll({
                          code: value !== 'results',
                          output: value !== 'code',
                        })
                      }}
                    >
                      {shown === '' && (
                        <option value="" disabled>
                          {t('notebook_import_mixed')}
                        </option>
                      )}
                      <option value="both">{t('notebook_import_both')}</option>
                      <option value="results">
                        {t('notebook_import_only_results')}
                      </option>
                      <option value="code">
                        {t('notebook_import_only_code')}
                      </option>
                    </OLFormSelect>
                  )}
                  <OLToggleButtonGroup
                    type="radio"
                    name="notebook-import-view"
                    value={view}
                    onChange={setView}
                    aria-label={t('notebook_import_view')}
                  >
                    <OLToggleButton
                      variant="secondary"
                      size="sm"
                      id="notebook-import-view-parts"
                      value="parts"
                    >
                      {t('notebook_import_parts')}
                    </OLToggleButton>
                    <OLToggleButton
                      variant="secondary"
                      size="sm"
                      id="notebook-import-view-latex"
                      value="latex"
                    >
                      {t('text_conv_latex')}
                    </OLToggleButton>
                  </OLToggleButtonGroup>
                </div>
                {view === 'latex' ? (
                  <pre
                    className="notebook-import-latex text-converter"
                    tabIndex={0}
                    role="region"
                    aria-label={t('text_conv_latex')}
                    data-testid="notebook-import-latex"
                  >
                    <LatexView latex={written.latex} />
                  </pre>
                ) : (
                  <ol className="notebook-import-cells">
                    {all.map((cell, index) => (
                      <CellCard
                        key={cell.id}
                        cell={cell}
                        number={index + 1}
                        choice={choices[cell.id]}
                        captions={captions}
                        pictures={ready.pictures}
                        pictureUrl={pictureUrl}
                        onChoice={onChoice}
                        onCaption={onCaption}
                      />
                    ))}
                  </ol>
                )}
              </div>
            </div>
          </>
        )}
        {state.status === 'done' && (
          <Done
            path={state.folder + state.file}
            written={state.written}
            main={settings.result === 'sections' ? main : null}
          />
        )}
      </OLModalBody>
      <OLModalFooter>
        {state.status === 'adding' ? (
          <OLButton variant="secondary" onClick={() => stop.current?.abort()}>
            {t('stop')}
          </OLButton>
        ) : state.status === 'done' ? (
          <DoneButtons
            path={
              settings.result === 'sections' && main
                ? main.path
                : state.folder + state.file
            }
            onClose={onClose}
          />
        ) : (
          <>
            {ready && written && (
              <span className="notebook-import-count" role="status">
                {t('notebook_import_count', {
                  chosen,
                  all: all.length,
                  pictures: written.pictures.length,
                })}
              </span>
            )}
            <OLButton variant="secondary" onClick={onClose}>
              {t('cancel')}
            </OLButton>
            {ready && (
              <OLButton variant="primary" onClick={add} disabled={chosen === 0}>
                {t('notebook_import_make', { name: fileName })}
              </OLButton>
            )}
          </>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

/** Opens a new file as soon as the file tree has it */
function useOpenNew(path: string | null) {
  const { findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const found = path ? findEntityByPath(path) : null
  const id = found?.type === 'doc' ? found.entity._id : null
  const opened = useRef(false)
  useEffect(() => {
    if (!id || opened.current) return
    opened.current = true
    openDocWithId(id)
  }, [id, openDocWithId])
}

function Done({
  path,
  written,
  main,
}: {
  path: string
  written: Written
  /** The report that the new parts are for */
  main: Main | null
}) {
  const { t } = useTranslation()
  const changeFile = useFileChange()
  const [put, setPut] = useState<'no' | 'busy' | 'yes' | 'failed'>('no')
  useOpenNew(main ? null : path)
  const input = `\\input{${path.replace(/^.*\//, '').replace(/\.tex$/, '')}}`
  const missing = main ? missingPackages(main.preamble, written.needs) : []
  return (
    <div className="notebook-import-done" role="status">
      <CheckCircle size={48} weight="duotone" aria-hidden />
      <h3>{t('notebook_import_done', { name: path })}</h3>
      {main ? (
        <>
          <p>{t('notebook_import_done_input', { name: main.path })}</p>
          <p className="notebook-import-line">
            <code>{input}</code>
            <CopyToClipboard
              content={input}
              tooltipId="notebook-import-copy"
              kind="text"
            />
          </p>
          {missing.length > 0 && (
            <>
              <p>{t('notebook_import_done_packages', { name: main.path })}</p>
              <p className="notebook-import-line">
                <code>{packageLines(missing).join('\n')}</code>
                <CopyToClipboard
                  content={packageLines(missing).join('\n')}
                  tooltipId="notebook-import-copy-packages"
                  kind="text"
                />
              </p>
            </>
          )}
          {put === 'yes' ? (
            <p role="status" className="notebook-import-good">
              {t('notebook_import_put_done', { name: main.path })}
            </p>
          ) : (
            <OLButton
              variant="secondary"
              isLoading={put === 'busy'}
              onClick={async () => {
                setPut('busy')
                const { status } = await changeFile(main.path, text =>
                  putInReport(text, input, written.needs)
                ).catch(() => ({ status: 'failed' }))
                setPut(status === 'done' ? 'yes' : 'failed')
              }}
            >
              {t('notebook_import_put')}
            </OLButton>
          )}
          {put === 'failed' && (
            <p role="alert">{t('notebook_import_put_failed')}</p>
          )}
        </>
      ) : (
        <ul>
          <li>{t('notebook_import_done_compile', { name: path })}</li>
          <li>{t('notebook_import_done_same')}</li>
          <li>{t('notebook_import_done_read')}</li>
        </ul>
      )}
    </div>
  )
}

function DoneButtons({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation()
  const { startCompile, compiling } = useDetachCompileContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const found = findEntityByPath(path)
  // the compile takes the open file, so that one has to be this file
  const isOpen =
    found?.type === 'doc' &&
    found.entity._id === currentDocumentId &&
    currentDocument?.doc_id === currentDocumentId
  return (
    <>
      <OLButton variant="secondary" onClick={onClose}>
        {t('close')}
      </OLButton>
      <OLButton
        variant="primary"
        disabled={!isOpen || compiling}
        onClick={() => {
          startCompile()
          onClose()
        }}
      >
        {t('notebook_import_compile')}
      </OLButton>
    </>
  )
}
