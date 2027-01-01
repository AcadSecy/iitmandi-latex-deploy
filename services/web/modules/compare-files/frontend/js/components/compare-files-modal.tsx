import {
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown,
  ArrowsLeftRight,
  ArrowUp,
  CheckCircle,
} from '@phosphor-icons/react'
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
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import Notification from '@/shared/components/notification'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { debugConsole } from '@/utils/debugging'
import { pauser } from '../../../../project-map/frontend/js/project-files'
import {
  addFile,
  draftName,
  freeNameAt,
} from '../../../../mail-merge/frontend/js/add-file'
import { compare, Comparison } from '../compare'
import { Marked, MarkedProblem, markChanges } from '../marked'
import { readFile, readPath, suggestPair, textPaths } from '../texts'
import { MAX_LENGTH, Mode, Unit, unitsOf } from '../units'
import DiffView, { DiffViewHandle } from './diff-view'
import '../../stylesheets/compare-files.scss'

type Source =
  | { type: 'none' }
  | { type: 'project'; path: string; text: string | null }
  | { type: 'computer'; name: string; text: string | null }
  | { type: 'pasted'; text: string }

type Result = {
  a: Unit[]
  b: Unit[]
  comparison: Comparison
  ignoreSpaces: boolean
}
type SideName = 'before' | 'after'

const COMPUTER = '/computer'
const PASTED = '/pasted'
const textOf = (source: Source) => ('text' in source ? source.text : null)

export default function CompareFilesModal({
  onClose,
}: {
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectSnapshot } = useProjectContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { write } = usePermissionsContext()
  const [paths, setPaths] = useState<string[] | null>(null)
  const [hasFailed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [before, setBefore] = useState<Source>({ type: 'none' })
  const [after, setAfter] = useState<Source>({ type: 'none' })
  const [mode, setMode] = useState<Mode>('lines')
  const [ignoreSpaces, setIgnoreSpaces] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [isBusy, setBusy] = useState(false)
  const [current, setCurrent] = useState<number | null>(null)
  const [page, setPage] = useState<'compare' | 'mark'>('compare')
  const view = useRef<DiffViewHandle>(null)

  const readProject = useCallback(
    async (path: string): Promise<Source> => ({
      type: 'project',
      path,
      text: await readPath(projectSnapshot, path).catch(() => null),
    }),
    [projectSnapshot]
  )

  // The texts as they are when the dialog opens
  const inputs = useRef({ projectSnapshot, pathInFolder, currentDocumentId })
  useEffect(() => {
    let isCurrent = true
    const { projectSnapshot, pathInFolder, currentDocumentId } = inputs.current
    setFailed(false)
    const read = async () => {
      await projectSnapshot.refresh()
      const paths = textPaths(projectSnapshot)
      const pair = suggestPair(
        paths,
        currentDocumentId ? pathInFolder(currentDocumentId) : null
      )
      const source = (path: string | null): Promise<Source> | Source =>
        path ? readProject(path) : { type: 'none' }
      const [first, second] = await Promise.all([
        source(pair.before),
        source(pair.after),
      ])
      if (!isCurrent) return
      setPaths(paths)
      setBefore(first)
      setAfter(second)
    }
    read().catch(error => {
      debugConsole.error(error)
      if (isCurrent) setFailed(true)
    })
    return () => {
      isCurrent = false
    }
  }, [attempt, readProject])

  const textA = textOf(before)
  const textB = textOf(after)
  const isTooLong =
    (textA?.length ?? 0) > MAX_LENGTH || (textB?.length ?? 0) > MAX_LENGTH
  const isReady =
    textA !== null &&
    textB !== null &&
    !isTooLong &&
    !(before.type === 'pasted' && !before.text) &&
    !(after.type === 'pasted' && !after.text)
  const spaces = ignoreSpaces || mode === 'sentences'
  useEffect(() => {
    setCurrent(null)
    if (!isReady) {
      setResult(null)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const pause = pauser()
    const work = async () => {
      // while something is typed or pasted the last comparison stays
      await new Promise(resolve => setTimeout(resolve, 120))
      if (signal.aborted) return
      setBusy(true)
      await pause()
      const a = unitsOf(textA!, mode, spaces)
      await pause()
      const b = unitsOf(textB!, mode, spaces)
      const comparison = await compare(a, b, async () => {
        await pause()
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      })
      if (signal.aborted) return
      setResult({ a, b, comparison, ignoreSpaces: spaces })
      setBusy(false)
    }
    work().catch(error => {
      if (signal.aborted) return
      debugConsole.error(error)
      setBusy(false)
      setFailed(true)
    })
    return () => {
      controller.abort()
      setBusy(false)
    }
  }, [isReady, mode, spaces, textA, textB])

  const comparison = result?.comparison
  const changes = comparison
    ? comparison.parts.filter(({ isSame }) => !isSame).length
    : 0
  const go = (by: 1 | -1) => {
    if (changes === 0) return
    const next =
      current === null
        ? by === 1
          ? 0
          : changes - 1
        : (current + by + changes) % changes
    setCurrent(next)
    view.current?.show(next)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || page !== 'compare') return
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!by || changes === 0) return
    event.preventDefault()
    go(by)
  }

  const opener = (source: Source) => {
    if (source.type !== 'project') return null
    const found = findEntityByPath(source.path)
    if (found?.type !== 'doc') return null
    const id = found.entity._id
    return (line: number) => {
      onClose()
      openDocWithId(id, { gotoLine: line, gotoColumn: 0 })
    }
  }
  const openers = useRef({ a: opener(before), b: opener(after) })
  openers.current = { a: opener(before), b: opener(after) }
  const hasA = openers.current.a !== null
  const hasB = openers.current.b !== null
  const openA = useMemo(
    () => (hasA ? (line: number) => openers.current.a?.(line) : null),
    [hasA]
  )
  const openB = useMemo(
    () => (hasB ? (line: number) => openers.current.b?.(line) : null),
    [hasB]
  )

  const nameOf = (source: Source) =>
    source.type === 'project'
      ? source.path
      : source.type === 'computer'
        ? source.name
        : source.type === 'pasted'
          ? t('compare_files_pasted')
          : ''
  const isSamePath =
    before.type === 'project' &&
    after.type === 'project' &&
    before.path === after.path

  const message = hasFailed ? (
    <div className="compare-files-message" role="alert">
      <p>{t('compare_files_failed')}</p>
      <OLButton
        variant="secondary"
        onClick={() => setAttempt(attempt => attempt + 1)}
      >
        {t('compare_files_try_again')}
      </OLButton>
    </div>
  ) : paths === null ? (
    <div className="compare-files-message" role="status">
      <OLSpinner size="lg" />
      <p>{t('compare_files_reading')}</p>
    </div>
  ) : isTooLong ? (
    <p className="compare-files-message">{t('compare_files_too_long')}</p>
  ) : (before.type !== 'none' && textA === null) ||
    (after.type !== 'none' && textB === null) ? (
    <p className="compare-files-message">{t('compare_files_no_text')}</p>
  ) : !isReady ? (
    <div className="compare-files-message">
      <ArrowsLeftRight size={48} weight="duotone" aria-hidden />
      <p>{t('compare_files_choose_two')}</p>
    </div>
  ) : !result ? (
    <div className="compare-files-message" role="status">
      <OLSpinner size="lg" />
      <p>{t('compare_files_comparing')}</p>
    </div>
  ) : changes === 0 ? (
    <div className="compare-files-message" role="status">
      <CheckCircle size={48} weight="duotone" aria-hidden />
      <p>
        {isSamePath
          ? t('compare_files_same_file')
          : mode === 'sentences'
            ? t('compare_files_equal_sentences')
            : ignoreSpaces
              ? t('compare_files_equal_spaces')
              : t('compare_files_equal')}
      </p>
    </div>
  ) : null

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="compare-files-modal"
      dialogClassName="compare-files-dialog"
      fullscreen="md-down"
      scrollable
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_compare_files')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody
        className="compare-files"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {page === 'mark' && textA !== null && textB !== null ? (
          <MarkPage
            before={textA}
            after={textB}
            path={
              after.type === 'project'
                ? after.path
                : before.type === 'project'
                  ? before.path
                  : 'main.tex'
            }
            onBack={() => setPage('compare')}
            onClose={onClose}
          />
        ) : (
          <>
            <div className="compare-files-sources">
              <SourcePicker
                side="before"
                source={before}
                paths={paths ?? []}
                readProject={readProject}
                onChange={setBefore}
              />
              <OLTooltip
                id="compare-files-swap-tip"
                description={t('compare_files_swap')}
              >
                <OLButton
                  variant="ghost"
                  className="compare-files-swap"
                  aria-label={t('compare_files_swap')}
                  onClick={() => {
                    setBefore(after)
                    setAfter(before)
                  }}
                >
                  <ArrowsLeftRight size={20} aria-hidden />
                </OLButton>
              </OLTooltip>
              <SourcePicker
                side="after"
                source={after}
                paths={paths ?? []}
                readProject={readProject}
                onChange={setAfter}
              />
            </div>
            <div className="compare-files-bar">
              <OLToggleButtonGroup
                type="radio"
                name="compare-files-mode"
                value={mode}
                onChange={setMode}
                aria-label={t('compare_files_how')}
              >
                <OLToggleButton
                  variant="secondary"
                  size="sm"
                  id="compare-files-mode-lines"
                  value="lines"
                >
                  {t('compare_files_by_line')}
                </OLToggleButton>
                <OLToggleButton
                  variant="secondary"
                  size="sm"
                  id="compare-files-mode-sentences"
                  value="sentences"
                >
                  {t('compare_files_by_sentence')}
                </OLToggleButton>
              </OLToggleButtonGroup>
              {mode === 'lines' ? (
                <label className="compare-files-check">
                  <input
                    type="checkbox"
                    checked={ignoreSpaces}
                    onChange={event => setIgnoreSpaces(event.target.checked)}
                  />
                  {t('compare_files_ignore_spaces')}
                </label>
              ) : (
                <span className="compare-files-hint">
                  {t('compare_files_sentence_hint')}
                </span>
              )}
              {comparison && changes > 0 && (
                <div className="compare-files-go">
                  <span role="status">
                    {current === null
                      ? t('compare_files_changes', { count: changes })
                      : t('compare_files_change_of', {
                          number: current + 1,
                          count: changes,
                        })}
                  </span>
                  <OLTooltip
                    id="compare-files-previous-tip"
                    description={`${t('compare_files_previous')} (Alt+↑)`}
                  >
                    <OLButton
                      variant="secondary"
                      size="sm"
                      aria-label={t('compare_files_previous')}
                      onClick={() => go(-1)}
                    >
                      <ArrowUp size={18} aria-hidden />
                    </OLButton>
                  </OLTooltip>
                  <OLTooltip
                    id="compare-files-next-tip"
                    description={`${t('compare_files_next')} (Alt+↓)`}
                  >
                    <OLButton
                      variant="secondary"
                      size="sm"
                      aria-label={t('compare_files_next')}
                      onClick={() => go(1)}
                    >
                      <ArrowDown size={18} aria-hidden />
                    </OLButton>
                  </OLTooltip>
                </div>
              )}
            </div>
            {message ?? (
              <>
                <div className="compare-files-names" aria-hidden>
                  <span>{nameOf(before)}</span>
                  <span>{nameOf(after)}</span>
                </div>
                <DiffView
                  ref={view}
                  {...result!}
                  current={current}
                  openA={openA}
                  openB={openB}
                />
              </>
            )}
          </>
        )}
      </OLModalBody>
      {page === 'compare' && (
        <OLModalFooter>
          {comparison && changes > 0 && (
            <span
              className="compare-files-count"
              data-busy={isBusy || undefined}
            >
              <span data-side="new">
                {t('compare_files_added', { count: comparison.added })}
              </span>
              <span data-side="old">
                {t('compare_files_removed', { count: comparison.removed })}
              </span>
              <span>
                {t('compare_files_changed', { count: comparison.changed })}
              </span>
            </span>
          )}
          {write && comparison && changes > 0 && !isSamePath && (
            <OLButton variant="secondary" onClick={() => setPage('mark')}>
              {t('compare_files_mark')}
            </OLButton>
          )}
          <OLButton variant="primary" onClick={onClose}>
            {t('close')}
          </OLButton>
        </OLModalFooter>
      )}
    </OLModal>
  )
}

/** A file of the project, a file from the computer or a pasted text */
function SourcePicker({
  side,
  source,
  paths,
  readProject,
  onChange,
}: {
  side: SideName
  source: Source
  paths: string[]
  readProject: (path: string) => Promise<Source>
  onChange: (source: Source) => void
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0)
  const id = `compare-files-${side}`
  const value =
    source.type === 'project'
      ? source.path
      : source.type === 'computer'
        ? COMPUTER
        : source.type === 'pasted'
          ? PASTED
          : ''
  const choose = async (value: string) => {
    const turn = ++latest.current
    if (value === COMPUTER) {
      input.current?.click()
    } else if (value === PASTED) {
      onChange({ type: 'pasted', text: '' })
    } else if (value) {
      const source = await readProject(value)
      // another one may have been chosen while this one was read
      if (turn === latest.current) onChange(source)
    }
  }
  return (
    <div className="compare-files-source">
      <label htmlFor={id}>
        {side === 'before' ? t('compare_files_old') : t('compare_files_new')}
      </label>
      <OLFormSelect
        id={id}
        value={value}
        onChange={event => choose(event.target.value)}
      >
        <option value="" disabled>
          {t('compare_files_choose')}
        </option>
        <option value={COMPUTER}>
          {source.type === 'computer'
            ? source.name
            : t('compare_files_computer')}
        </option>
        <option value={PASTED}>{t('compare_files_paste')}</option>
        {paths.length > 0 && (
          <optgroup label={t('compare_files_project')}>
            {paths.map(path => (
              <option key={path} value={path}>
                {path}
              </option>
            ))}
          </optgroup>
        )}
      </OLFormSelect>
      {source.type === 'computer' && (
        <OLButton
          variant="link"
          size="sm"
          onClick={() => input.current?.click()}
        >
          {t('compare_files_another')}
        </OLButton>
      )}
      <input
        ref={input}
        type="file"
        hidden
        data-testid={`${id}-file`}
        onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          const turn = ++latest.current
          const text = await readFile(file).catch(() => null)
          if (turn === latest.current) {
            onChange({ type: 'computer', name: file.name, text })
          }
        }}
      />
      {source.type === 'pasted' && (
        <textarea
          className="form-control"
          rows={3}
          value={source.text}
          aria-label={t('compare_files_pasted')}
          placeholder={t('compare_files_paste_here')}
          spellCheck={false}
          onChange={event =>
            onChange({ type: 'pasted', text: event.target.value })
          }
        />
      )}
    </div>
  )
}

/** Makes a copy of the new version in which the PDF shows the changes */
function MarkPage({
  before,
  after,
  path,
  onBack,
  onClose,
}: {
  before: string
  after: string
  path: string
  onBack: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const [marked, setMarked] = useState<
    Marked | MarkedProblem | 'busy' | 'failed'
  >('busy')
  const [state, setState] = useState<'ready' | 'adding' | 'failed'>('ready')
  const [done, setDone] = useState<string | null>(null)
  const folder = path.replace(/[^/]*$/, '')
  const wanted = `${
    path
      .replace(/^.*\//, '')
      .replace(/\.[^.]*$/, '')
      .replace(/-changes(?:-\d+)?$/, '') || 'main'
  }-changes.tex`
  const draft = useRef(draftName(wanted))
  const name = freeNameAt(fileTreeData, folder, wanted)

  useEffect(() => {
    let isCurrent = true
    const pause = pauser()
    markChanges(before, after, async () => {
      await pause()
      if (!isCurrent) throw new DOMException('Aborted', 'AbortError')
    }).then(
      marked => isCurrent && setMarked(marked),
      error => {
        if (!isCurrent) return
        debugConsole.error(error)
        setMarked('failed')
      }
    )
    return () => {
      isCurrent = false
    }
  }, [after, before])

  const make = async () => {
    if (typeof marked === 'string' || state === 'adding') return
    setState('adding')
    try {
      const name = await addFile({
        projectId,
        root: fileTreeData,
        path: folder,
        wanted,
        draft: draft.current,
        code: marked.latex,
      })
      setDone(folder + name)
    } catch (error) {
      debugConsole.error(error)
      setState('failed')
    }
  }
  if (done) return <MarkedDone path={done} onClose={onClose} />
  const canMake = typeof marked !== 'string' && marked.shown > 0
  return (
    <div className="compare-files-mark">
      <h3>{t('compare_files_mark')}</h3>
      {marked === 'busy' ? (
        <div role="status">
          <OLSpinner size="sm" /> {t('compare_files_comparing')}
        </div>
      ) : typeof marked === 'string' ? (
        <p role="status">
          {marked === 'no-document'
            ? t('compare_files_mark_no_document')
            : marked === 'marked'
              ? t('compare_files_mark_already')
              : t('compare_files_mark_failed')}
        </p>
      ) : (
        <>
          <p className="compare-files-example" aria-hidden>
            {t('compare_files_example_start')}{' '}
            <del>{t('compare_files_example_old')}</del>{' '}
            <ins>{t('compare_files_example_new')}</ins>{' '}
            {t('compare_files_example_end')}
          </p>
          <p>{t('compare_files_mark_text')}</p>
          <ul>
            <li>{t('compare_files_mark_shown', { count: marked.shown })}</li>
            {marked.others > 0 && (
              <li>
                {t('compare_files_mark_others', { count: marked.others })}
              </li>
            )}
            {marked.hidden > 0 && (
              <li>
                {t('compare_files_mark_hidden', { count: marked.hidden })}
              </li>
            )}
            <li>{t('compare_files_mark_safe')}</li>
          </ul>
          {state === 'failed' && (
            <Notification
              type="error"
              content={t('compare_files_mark_not_added')}
            />
          )}
        </>
      )}
      <div className="compare-files-buttons">
        <OLButton
          variant="secondary"
          onClick={onBack}
          disabled={state === 'adding'}
        >
          {t('back')}
        </OLButton>
        {canMake && (
          <OLButton
            variant="primary"
            onClick={make}
            isLoading={state === 'adding'}
            loadingLabel={t('compare_files_making')}
          >
            {t('compare_files_make', { name })}
          </OLButton>
        )}
      </div>
    </div>
  )
}

function MarkedDone({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation()
  const { findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const { startCompile, compiling } = useDetachCompileContext()
  const found = findEntityByPath(path)
  const id = found?.type === 'doc' ? found.entity._id : null
  const opened = useRef(false)
  useEffect(() => {
    if (!id || opened.current) return
    opened.current = true
    openDocWithId(id)
  }, [id, openDocWithId])
  // the compile takes the open file
  const isOpen = id === currentDocumentId && currentDocument?.doc_id === id
  return (
    <div className="compare-files-message" role="status">
      <CheckCircle size={48} weight="duotone" aria-hidden />
      <h3>{t('compare_files_done', { name: path })}</h3>
      <p>{t('compare_files_done_text')}</p>
      <div className="compare-files-buttons">
        <OLButton variant="secondary" onClick={onClose}>
          {t('close')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!id || !isOpen || compiling}
          onClick={() => {
            startCompile()
            onClose()
          }}
        >
          {t('compare_files_compile')}
        </OLButton>
      </div>
    </div>
  )
}
