import { KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowClockwise } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { minimalChange } from '../../../../bib-tidy/frontend/js/tidy-bib'
import { addFile, draftName } from '../../../../mail-merge/frontend/js/add-file'
import { pauser } from '../../../../project-map/frontend/js/project-files'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { checkReferences, Finding, Report } from '../checks'
import { additionTo, freeKey } from '../import-refs'
import { changeFor, readBib } from '../read-bib'
import { Change, Outcome, useFileChange } from '../use-file-change'
import AddTab, { Chosen } from './add-tab'
import CheckTab from './check-tab'
import SourcesTab, { Filter } from './sources-tab'
import '../../stylesheets/reference-check.scss'

const NEW_FILE = 'references.bib'

type Tab = 'check' | 'sources' | 'add'
/** What the window had open when a place in it was clicked */
export type Remembered = { tab: Tab; search: string; filter: Filter }

type Loaded = { files: Map<string, string>; root: string | null }
type State =
  | { status: 'loading' | 'failed' }
  | { status: 'ready'; loaded: Loaded; report: Report }

export default function ReferenceCheckModal({
  load,
  openPlace,
  remembered,
  onClose,
}: {
  load: () => Promise<Loaded>
  openPlace: (place: Place) => void
  /** kept by the caller, and changed here */
  remembered: Remembered
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { trackedWrite, write } = usePermissionsContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { fileTreeData } = useFileTreeData()
  const { projectId } = useProjectContext()
  const changeFile = useFileChange()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [tab, setTab] = useState<Tab>(remembered.tab)
  const [search, setSearch] = useState(remembered.search)
  const [filter, setFilter] = useState<Filter>(remembered.filter)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{
    type: 'success' | 'error'
    text: string
    /** the files that were changed, to take it back */
    done?: { path: string; before: string; after: string }[]
  } | null>(null)
  const draft = useRef(draftName(NEW_FILE))
  const body = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const check = async (loaded: Loaded, signal?: AbortSignal) => ({
    status: 'ready' as const,
    loaded,
    report: await checkReferences(
      loaded.files,
      loaded.root,
      new Date().getFullYear(),
      pauser(),
      signal
    ),
  })

  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setState({ status: 'loading' })
    loadRef
      .current()
      .then(loaded => check(loaded, signal))
      .then(
        state => signal.aborted || setState(state),
        error => {
          if (signal.aborted) return
          debugConsole.error(error)
          setState({ status: 'failed' })
        }
      )
    return () => controller.abort()
  }, [attempt])

  const choose = (tab: Tab) => {
    remembered.tab = tab
    setTab(tab)
    setMessage(null)
  }

  const problemOf = (status: Outcome['status'], path: string) =>
    ({
      done: '',
      gone: t('reference_check_gone', { file: path }),
      locked: t('reference_check_locked', { file: path }),
      failed: t('reference_check_not_changed', { file: path }),
    })[status]

  /** Changes files and looks at them again; true when all went well */
  const change = async (
    work: { path: string; changes: (text: string) => Change[] | null }[],
    success: string,
    isUndo = false
  ) => {
    if (state.status !== 'ready' || busy) return false
    setBusy(true)
    setMessage(null)
    const files = new Map(state.loaded.files)
    let problem = ''
    const done: { path: string; before: string; after: string }[] = []
    try {
      for (const { path, changes } of work) {
        let before = ''
        const outcome = await changeFile(path, text => {
          before = text
          return changes(text)
        })
        if (outcome.status === 'done') {
          files.set(path, outcome.text)
          done.push({ path, before, after: outcome.text })
        } else problem = problemOf(outcome.status, path)
      }
      const next = await check({ ...state.loaded, files })
      if (alive.current) setState(next)
    } catch (error) {
      debugConsole.error(error)
      problem = t('reference_check_not_changed', { file: work[0].path })
    }
    if (alive.current) {
      setBusy(false)
      setMessage(
        problem
          ? { type: 'error', text: problem }
          : { type: 'success', text: success, done: isUndo ? undefined : done }
      )
      // the button that had the focus is gone
      body.current?.focus({ preventScroll: true })
    }
    return !problem
  }

  const takeBack = (done: { path: string; before: string; after: string }[]) =>
    change(
      done.map(({ path, before, after }) => ({
        path,
        changes: text => {
          // whatever was typed since then stays
          const back = text === after ? minimalChange(after, before) : null
          return back && [back]
        },
      })),
      t('reference_check_undone'),
      true
    )

  const fix = (findings: Finding[]) => {
    const byPath = new Map<string, Finding[]>()
    for (const finding of findings) {
      const { path } = finding.place
      byPath.set(path, [...(byPath.get(path) ?? []), finding])
    }
    change(
      [...byPath].map(([path, findings]) => ({
        path,
        changes: text => {
          const changes = findings.map(({ fix }) => changeFor(text, fix!))
          return changes.every(change => change !== null) ? changes : null
        },
      })),
      t('reference_check_corrected', {
        count: findings.length,
        files: [...byPath.keys()].join(', '),
      })
    )
  }

  const add = async (
    chosen: Chosen[],
    strings: string[],
    target: string | null
  ) => {
    const success = t('reference_check_added', {
      count: chosen.length,
      keys:
        chosen
          .slice(0, 3)
          .map(({ key }) => key)
          .join(', ') + (chosen.length > 3 ? ' …' : ''),
    })
    if (target) {
      return await change(
        [
          {
            path: target,
            changes: text => {
              // somebody may have added one of these keys just now
              const taken = new Set(
                readBib(text, target).map(({ key }) => key.toLowerCase())
              )
              if (chosen.some(({ key }) => freeKey(key, taken) !== key)) {
                return null
              }
              return [
                {
                  from: text.length,
                  to: text.length,
                  insert: additionTo(text, chosen, strings),
                },
              ]
            },
          },
        ],
        success
      )
    }
    if (state.status !== 'ready' || busy) return false
    setBusy(true)
    setMessage(null)
    try {
      const code = additionTo('', chosen, strings)
      const name = await addFile({
        projectId,
        root: fileTreeData,
        path: '',
        wanted: NEW_FILE,
        draft: draft.current,
        code,
      })
      draft.current = draftName(NEW_FILE)
      const files = new Map(state.loaded.files).set(name, code)
      const next = await check({ ...state.loaded, files })
      if (alive.current) {
        setState(next)
        setMessage({
          type: 'success',
          text: `${success} ${t('reference_check_new_file', {
            name,
            code: `\\bibliography{${name.replace(/\.bib$/, '')}}`,
          })}`,
        })
      }
      return true
    } catch (error) {
      debugConsole.error(error)
      if (alive.current) {
        setMessage({ type: 'error', text: t('reference_check_not_added') })
      }
      return false
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const report = state.status === 'ready' ? state.report : null
  const isDoc = (path: string) => findEntityByPath(path)?.type === 'doc'
  const targets = report?.files.map(({ path }) => path).filter(isDoc) ?? []
  const canAdd = trackedWrite && (targets.length > 0 || write)
  const tabs: { id: Tab; label: string }[] = [
    { id: 'check', label: t('reference_check_tab_check') },
    { id: 'sources', label: t('reference_check_tab_sources') },
    ...(canAdd
      ? [{ id: 'add' as const, label: t('reference_check_tab_add') }]
      : []),
  ]
  const shown = tabs.some(({ id }) => id === tab) ? tab : 'check'
  const hasNothing = report !== null && report.sources.length === 0
  const onTabKey = (event: KeyboardEvent, index: number) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    const next = tabs[(index + by + tabs.length) % tabs.length].id
    choose(next)
    document.getElementById(`reference-check-tab-${next}`)?.focus()
  }

  return (
    <OLModal
      show
      themed
      size="lg"
      scrollable
      onHide={onClose}
      id="reference-check-modal"
      dialogClassName="reference-check-dialog"
      fullscreen="sm-down"
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_reference_check')}</OLModalTitle>
      </OLModalHeader>
      <div
        className="reference-check-tabs"
        role="tablist"
        aria-label={t('toolbox_reference_check')}
      >
        {tabs.map(({ id, label }, index) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`reference-check-tab-${id}`}
            aria-selected={shown === id}
            aria-controls="reference-check-panel"
            tabIndex={shown === id ? 0 : -1}
            onClick={() => choose(id)}
            onKeyDown={event => onTabKey(event, index)}
          >
            {label}
          </button>
        ))}
      </div>
      <OLModalBody className="reference-check" tabIndex={-1}>
        <div
          id="reference-check-panel"
          role="tabpanel"
          aria-labelledby={`reference-check-tab-${shown}`}
          tabIndex={-1}
          ref={body}
        >
          {message && (
            <div className="reference-check-news">
              <Notification
                type={message.type}
                content={message.text}
                action={
                  message.done && (
                    <OLButton
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => takeBack(message.done!)}
                    >
                      {t('reference_check_undo')}
                    </OLButton>
                  )
                }
              />
            </div>
          )}
          {state.status === 'failed' ? (
            <div className="reference-check-message" role="status">
              <p>{t('reference_check_failed')}</p>
              <OLButton
                variant="secondary"
                onClick={() => setAttempt(attempt + 1)}
              >
                {t('reference_check_again')}
              </OLButton>
            </div>
          ) : report === null ? (
            <div className="reference-check-message">
              <LoadingSpinner loadingText={t('reference_check_reading')} />
            </div>
          ) : shown === 'add' ? (
            <AddTab
              files={report.files}
              targets={targets}
              busy={busy}
              onAdd={add}
            />
          ) : hasNothing && report.findings.length === 0 ? (
            <div className="reference-check-message" role="status">
              <h3>{t('reference_check_nothing')}</h3>
              <p>{t('reference_check_nothing_text')}</p>
              {canAdd && (
                <OLButton variant="primary" onClick={() => choose('add')}>
                  {t('reference_check_tab_add')}
                </OLButton>
              )}
            </div>
          ) : shown === 'sources' ? (
            <SourcesTab
              report={report}
              search={search}
              filter={filter}
              onSearch={search => {
                remembered.search = search
                setSearch(search)
              }}
              onFilter={filter => {
                remembered.filter = filter
                setFilter(filter)
              }}
              onOpen={openPlace}
            />
          ) : (
            <CheckTab
              report={report}
              canFix={trackedWrite}
              busy={busy}
              onOpen={openPlace}
              onFix={fix}
            />
          )}
        </div>
      </OLModalBody>
      <OLModalFooter>
        <span className="reference-check-foot">
          {t('reference_check_local')}
        </span>
        <OLButton
          variant="secondary"
          leadingIcon={<ArrowClockwise aria-hidden />}
          disabled={state.status === 'loading' || busy}
          onClick={() => {
            setMessage(null)
            setAttempt(attempt + 1)
          }}
        >
          {t('reference_check_again')}
        </OLButton>
        <OLButton variant="primary" onClick={onClose}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
