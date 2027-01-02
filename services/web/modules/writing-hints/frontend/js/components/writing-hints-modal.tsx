import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CheckCircle } from '@phosphor-icons/react'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import Notification from '@/shared/components/notification'
import { useProjectContext } from '@/shared/context/project-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { debugConsole } from '@/utils/debugging'
import {
  pauser,
  readProjectFiles,
} from '../../../../project-map/frontend/js/project-files'
import {
  documentFiles,
  Edit,
  findHints,
  Hint,
  Kind,
  KINDS,
  TextFile,
} from '../hints'
import { changed, contextOf, editsNow, excerpt } from '../apply-hint'
import { readOff, writeOff } from '../switched-off'
import '../../stylesheets/writing-hints.scss'

type State =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; files: TextFile[]; hints: Hint[] }

/** Rows of a group before "Show all" */
const FEW = 8

function useKindTexts(): Record<Kind, { name: string; about: string }> {
  const { t } = useTranslation()
  return useMemo(
    () => ({
      doubled: {
        name: t('writing_hints_doubled'),
        about: t('writing_hints_doubled_about'),
      },
      long: {
        name: t('writing_hints_long'),
        about: t('writing_hints_long_about'),
      },
      filler: {
        name: t('writing_hints_filler'),
        about: t('writing_hints_filler_about'),
      },
      spelling: {
        name: t('writing_hints_spelling'),
        about: t('writing_hints_spelling_about'),
      },
      hyphen: {
        name: t('writing_hints_hyphen'),
        about: t('writing_hints_hyphen_about'),
      },
      figure: {
        name: t('writing_hints_figure'),
        about: t('writing_hints_figure_about'),
      },
      quotes: {
        name: t('writing_hints_quotes'),
        about: t('writing_hints_quotes_about'),
      },
      spacing: {
        name: t('writing_hints_spacing'),
        about: t('writing_hints_spacing_about'),
      },
      dots: {
        name: t('writing_hints_dots'),
        about: t('writing_hints_dots_about'),
      },
    }),
    [t]
  )
}

export default function WritingHintsModal({
  onClose,
}: {
  onClose: () => void
}) {
  const { t } = useTranslation()
  const kindTexts = useKindTexts()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { view: layoutView } = useLayoutContext()
  const { view } = useEditorViewContext()
  const { trackedWrite } = usePermissionsContext()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [off, setOff] = useState(readOff)
  const [only, setOnly] = useState<Kind | null>(null)
  const [message, setMessage] = useState<ReactNode>(null)
  const [moved, setMoved] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const lookId = useRef(0)

  const openPath =
    currentDocumentId && layoutView === 'editor' && view
      ? pathInFolder(currentDocumentId)
      : null
  const rootPath = project?.rootDocId ? pathInFolder(project.rootDocId) : null

  // Read when the dialog opens, with the open file as it is in the editor
  const inputs = useRef({ projectSnapshot, rootPath, openPath, view })
  useEffect(() => {
    let current = true
    setState({ status: 'loading' })
    const read = async () => {
      const { projectSnapshot, rootPath, openPath, view } = inputs.current
      const files = await readProjectFiles(projectSnapshot)
      if (openPath && view) files.set(openPath, view.state.doc.toString())
      const texts = documentFiles(files, rootPath)
      return {
        files: texts,
        hints: await findHints(texts, undefined, pauser()),
      }
    }
    read().then(
      result => current && setState({ status: 'ready', ...result }),
      error => {
        debugConsole.error(error)
        if (current) setState({ status: 'failed' })
      }
    )
    return () => {
      current = false
    }
  }, [attempt])

  /** Looks at the open file again, after a change or when others typed */
  const lookAgain = useCallback(async () => {
    if (state.status !== 'ready' || !view || !openPath) return
    const files = state.files.map(file =>
      file.path === openPath
        ? { ...file, text: view.state.doc.toString() }
        : file
    )
    const id = ++lookId.current
    const hints = await findHints(files, undefined, pauser())
    if (id === lookId.current) setState({ status: 'ready', files, hints })
  }, [openPath, state, view])

  const textOf = useMemo(
    () =>
      new Map(
        state.status === 'ready'
          ? state.files.map(({ path, text }) => [path, text])
          : []
      ),
    [state]
  )
  const canChange = (hint: Hint) =>
    trackedWrite &&
    hint.edits.length > 0 &&
    hint.path === openPath &&
    view !== null &&
    !view.state.readOnly

  const change = async (hints: Hint[]) => {
    if (!view || !openPath || !view.dom.isConnected || view.state.readOnly) {
      return
    }
    const shown = textOf.get(openPath) ?? ''
    const text = view.state.doc.toString()
    const allEdits = hints.map(hint =>
      editsNow(text, hint, contextOf(shown, hint))
    )
    const foundCount = allEdits.reduce(
      (sum, list) => sum + (list?.length ?? 0),
      0
    )
    const expected = hints.reduce((sum, hint) => sum + hint.edits.length, 0)
    const isThere = foundCount === expected
    let changedCount = 0
    if (isThere) {
      const chosen: Edit[] = []
      const overlaps = (a: Edit, b: Edit) =>
        (a.from < b.to && b.from < a.to) ||
        (a.from === b.from && (a.from === a.to || b.from === b.to))
      for (const list of allEdits) {
        if (
          !list ||
          list.some(edit => chosen.some(other => overlaps(edit, other)))
        ) {
          continue
        }
        chosen.push(...list)
        changedCount++
      }
      if (chosen.length > 0) {
        view.dispatch({
          changes: chosen.sort((a, b) => a.from - b.from),
          annotations: isolateHistory.of('full'),
          userEvent: 'input.writing-hints',
        })
      }
    }
    await lookAgain()
    setMoved(!isThere)
    setMessage(
      isThere && changedCount > 0
        ? t('writing_hints_changed', { count: changedCount })
        : null
    )
    // the button that had the focus is gone
    bodyRef.current?.focus({ preventScroll: true })
  }

  const goTo = (hint: Hint) => {
    onClose()
    if (hint.path === openPath && view?.dom.isConnected) {
      const edits = editsNow(
        view.state.doc.toString(),
        { ...hint, edits: [{ from: hint.from, to: hint.to, insert: '' }] },
        contextOf(textOf.get(hint.path) ?? '', hint)
      )
      if (edits) {
        const [{ from, to }] = edits
        // Let the editor map the selection if someone types during close.
        view.dispatch({
          selection: { anchor: from, head: to },
          effects: EditorView.scrollIntoView(from, { y: 'center' }),
        })
        // Focus after the dialog has given the focus back.
        window.setTimeout(() => view.dom.isConnected && view.focus())
        return
      }
    }
    const found = findEntityByPath(hint.path)
    if (found?.type === 'doc') {
      openDocWithId(found.entity._id, { gotoLine: hint.line, gotoColumn: 0 })
    }
  }

  const toggle = (kind: Kind) => {
    const next = new Set(off)
    if (!next.delete(kind)) next.add(kind)
    setOff(next)
    writeOff(next)
  }

  const groups = useMemo(() => {
    const groups = new Map<Kind, Hint[]>(KINDS.map(kind => [kind, []]))
    if (state.status === 'ready') {
      for (const hint of state.hints) groups.get(hint.kind)!.push(hint)
    }
    return groups
  }, [state])
  const total = KINDS.reduce(
    (sum, kind) => sum + (off.has(kind) ? 0 : groups.get(kind)!.length),
    0
  )
  const shownKinds = KINDS.filter(
    kind => (only === null || only === kind) && groups.get(kind)!.length > 0
  )

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="writing-hints-modal"
      dialogClassName="writing-hints-dialog"
      fullscreen="sm-down"
      scrollable
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('writing_hints')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="writing-hints">
        {state.status === 'loading' ? (
          <div className="writing-hints-message" role="status">
            <OLSpinner size="lg" />
            <p>{t('writing_hints_reading')}</p>
          </div>
        ) : state.status === 'failed' ? (
          <div className="writing-hints-message" role="status">
            <p>{t('writing_hints_failed')}</p>
            <OLButton
              variant="secondary"
              onClick={() => setAttempt(attempt => attempt + 1)}
            >
              {t('writing_hints_try_again')}
            </OLButton>
          </div>
        ) : (
          <>
            <nav
              className="writing-hints-kinds"
              aria-label={t('writing_hints_kinds')}
            >
              <button
                type="button"
                aria-pressed={only === null}
                onClick={() => setOnly(null)}
              >
                <span>{t('writing_hints_all')}</span> <b>{total}</b>
              </button>
              {KINDS.map(kind => {
                const count = groups.get(kind)!.length
                const isOff = off.has(kind)
                return (
                  <button
                    type="button"
                    key={kind}
                    aria-pressed={only === kind}
                    data-none={isOff || count === 0 || undefined}
                    disabled={count === 0}
                    onClick={() => setOnly(kind)}
                  >
                    <span>{kindTexts[kind].name}</span>{' '}
                    {isOff ? (
                      <small>{t('writing_hints_off')}</small>
                    ) : count === 0 ? (
                      <CheckCircle
                        size={18}
                        weight="fill"
                        aria-label={t('writing_hints_fine')}
                      />
                    ) : (
                      <b>{count}</b>
                    )}
                  </button>
                )
              })}
            </nav>
            <div className="writing-hints-list" ref={bodyRef} tabIndex={-1}>
              <div role="status" className="writing-hints-status">
                {message}
              </div>
              {moved && (
                <Notification
                  type="warning"
                  content={t('writing_hints_moved')}
                />
              )}
              {shownKinds.length === 0 && (
                <div className="writing-hints-message">
                  <CheckCircle
                    className="writing-hints-good"
                    size={48}
                    weight="duotone"
                    aria-hidden
                  />
                  <p>
                    {state.files.length === 0
                      ? t('writing_hints_no_text')
                      : t('writing_hints_none')}
                  </p>
                </div>
              )}
              {shownKinds.map(kind => (
                <Group
                  key={kind}
                  {...kindTexts[kind]}
                  hints={groups.get(kind)!}
                  isOff={off.has(kind)}
                  alone={only === kind}
                  textOf={textOf}
                  canChange={canChange}
                  onToggle={() => toggle(kind)}
                  onChange={change}
                  onGo={goTo}
                />
              ))}
            </div>
          </>
        )}
      </OLModalBody>
      <OLModalFooter>
        <span className="writing-hints-foot">{t('writing_hints_private')}</span>
        <OLButton variant="secondary" onClick={onClose}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

function Group({
  name,
  about,
  hints,
  isOff,
  alone,
  textOf,
  canChange,
  onToggle,
  onChange,
  onGo,
}: {
  name: string
  about: string
  hints: Hint[]
  isOff: boolean
  alone: boolean
  textOf: Map<string, string>
  canChange: (hint: Hint) => boolean
  onToggle: () => void
  onChange: (hints: Hint[]) => void
  onGo: (hint: Hint) => void
}) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const shown = all ? hints : hints.slice(0, alone ? FEW * 4 : FEW)
  // only what somebody has seen
  const changeable = shown.filter(canChange)
  return (
    <section data-off={isOff || undefined}>
      <header>
        <h3>{name}</h3>
        <label>
          <input
            type="checkbox"
            role="switch"
            checked={!isOff}
            onChange={onToggle}
            aria-label={t('writing_hints_show', { name })}
          />
          {t('writing_hints_show_these')}
        </label>
      </header>
      {!isOff && (
        <>
          <p>{about}</p>
          <ul>
            {shown.map(hint => (
              <Row
                key={hint.id}
                hint={hint}
                text={textOf.get(hint.path) ?? ''}
                canChange={canChange(hint)}
                onChange={() => onChange([hint])}
                onGo={() => onGo(hint)}
              />
            ))}
          </ul>
          <div className="writing-hints-more">
            {shown.length < hints.length && (
              <OLButton variant="link" size="sm" onClick={() => setAll(true)}>
                {t('writing_hints_show_all', { count: hints.length })}
              </OLButton>
            )}
            {changeable.length > 1 && (
              <OLButton
                variant="secondary"
                size="sm"
                onClick={() => onChange(changeable)}
              >
                {t('writing_hints_change_all', { count: changeable.length })}
              </OLButton>
            )}
          </div>
        </>
      )}
    </section>
  )
}

/** Spaces at the ends are what some changes are about, so they show */
const visible = (text: string) => text.replace(/\s+/g, ' ')

function Row({
  hint,
  text,
  canChange,
  onChange,
  onGo,
}: {
  hint: Hint
  text: string
  canChange: boolean
  onChange: () => void
  onGo: () => void
}) {
  const { t } = useTranslation()
  const { before, after } = useMemo(() => excerpt(text, hint), [hint, text])
  const place = t('writing_hints_place', { file: hint.path, line: hint.line })
  return (
    <li>
      <div className="writing-hints-text">
        {hint.kind === 'long' ? (
          <p>
            <b>{t('writing_hints_words', { count: hint.words })}</b>{' '}
            {visible(hint.text)
              .slice(0, 130)
              .replace(/\s\S*$/, '')}
            …
          </p>
        ) : (
          <p>
            {before}
            <del>{visible(hint.text)}</del>
            {hint.edits.length > 0 && (
              <>
                <ArrowRight size={14} aria-label={t('writing_hints_becomes')} />
                <ins>{visible(changed(hint))}</ins>
              </>
            )}
            {after}
          </p>
        )}
        <button type="button" onClick={onGo}>
          {place}
        </button>
      </div>
      {canChange ? (
        <OLButton
          variant="secondary"
          size="sm"
          onClick={onChange}
          aria-label={t('writing_hints_change_this', {
            before: visible(hint.text),
            after: visible(changed(hint)),
          })}
        >
          {t('change')}
        </OLButton>
      ) : (
        <OLButton
          variant="ghost"
          size="sm"
          onClick={onGo}
          aria-label={t('writing_hints_open_place', { place })}
        >
          {t('writing_hints_open')}
        </OLButton>
      )}
    </li>
  )
}
