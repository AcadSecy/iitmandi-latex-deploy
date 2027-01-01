import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CaretRight, MagnifyingGlass, X } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import { debugConsole } from '@/utils/debugging'
import { hasPreamble } from '../../../../insert-plot/frontend/js/block-insertion'
import { Hit, lookUp } from '../look-up'
import {
  checkPreamble,
  PreambleLine,
  readPreamble,
  textToSearch,
} from '../preamble-lines'
import {
  findAtCursor,
  findInSelection,
  Found,
  infoFor,
  ownDefinitions,
} from '../read-latex'
import Explanation, { PackageExplanation } from './explanation'
import PreambleView from './preamble-view'
import '../../stylesheets/explain-latex.scss'

type Tab = 'cursor' | 'preamble'

export type ExplainLatexModalProps = {
  /** The text of the open file */
  text: string
  selection: { from: number; to: number }
  openPath: string
  rootPath: string | null
  /** Reads the files of the project; null where that is not allowed */
  loadFiles: (() => Promise<Map<string, string>>) | null
  canChange: boolean
  /** Returns false when the line is no longer there */
  onRemove: (line: PreambleLine) => boolean
  onGoTo: (line: PreambleLine) => void
  onClose: () => void
}

/** Says in plain words what a command or the preamble does */
export default function ExplainLatexModal({
  text,
  selection,
  openPath,
  rootPath,
  loadFiles,
  canChange,
  onRemove,
  onGoTo,
  onClose,
}: ExplainLatexModalProps) {
  const { t } = useTranslation()
  const isSelection = selection.from !== selection.to
  // what was there when the dialog opened
  const found = useMemo(() => {
    const { from, to } = selection
    const list = isSelection
      ? findInSelection(text, from, to)
      : findAtCursor(text, from)
    return list.length > 0 || !isSelection ? list : findAtCursor(text, from)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const isMain = useMemo(() => hasPreamble(text), [text])
  const [tab, setTab] = useState<Tab>(
    found.length === 0 && isMain ? 'preamble' : 'cursor'
  )
  const [files, setFiles] = useState<Map<string, string> | null>(null)
  const [isLoading, setLoading] = useState(loadFiles !== null)
  const [hasFailed, setFailed] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!loadFiles) return
    let current = true
    loadFiles()
      .then(files => current && setFiles(files))
      // the open file is enough to go on with
      .catch(debugConsole.error)
      .finally(() => current && setLoading(false))
    return () => {
      current = false
    }
  }, [loadFiles])

  const all = useMemo(
    () => new Map([...(files ?? []), [openPath, text]]),
    [files, openPath, text]
  )
  const own = useMemo(() => ownDefinitions(all), [all])
  const main = isMain ? text : rootPath ? (files?.get(rootPath) ?? null) : null
  const lines = useMemo(
    () =>
      main === null
        ? null
        : checkPreamble(
            readPreamble(main),
            files === null ? null : textToSearch(all)
          ),
    [all, files, main]
  )

  const tabs: { id: Tab; name: string }[] = [
    {
      id: 'cursor',
      name: t(isSelection ? 'explain_latex_selection' : 'explain_latex_cursor'),
    },
    { id: 'preamble', name: t('explain_latex_preamble') },
  ]
  const moveTab = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = tab === 'cursor' ? 'preamble' : 'cursor'
    setTab(next)
    document.getElementById(`explain-latex-tab-${next}`)?.focus()
  }

  return (
    <OLModal
      show
      onHide={onClose}
      size="lg"
      themed
      scrollable
      id="explain-latex-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById(`explain-latex-tab-${tab}`) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_explain_latex')}</OLModalTitle>
      </OLModalHeader>
      <div
        className="explain-latex-tabs"
        role="tablist"
        aria-label={t('toolbox_explain_latex')}
      >
        {tabs.map(({ id, name }) => (
          <button
            key={id}
            id={`explain-latex-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="explain-latex-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => {
              setTab(id)
              bodyRef.current?.scrollTo?.({ top: 0 })
            }}
            onKeyDown={moveTab}
          >
            {name}
          </button>
        ))}
      </div>
      <OLModalBody className="explain-latex" tabIndex={-1}>
        <div
          ref={bodyRef}
          id="explain-latex-panel"
          role="tabpanel"
          aria-labelledby={`explain-latex-tab-${tab}`}
        >
          {tab === 'cursor' ? (
            <CursorView found={found} isSelection={isSelection} own={own} />
          ) : lines === null ? (
            <p className="explain-latex-empty" role="status">
              {isLoading
                ? t('explain_latex_reading')
                : t('explain_latex_no_main')}
            </p>
          ) : (
            <>
              {!isMain && rootPath && (
                <p className="explain-latex-quiet">
                  {t('explain_latex_main_file', { file: rootPath })}
                </p>
              )}
              <div role="alert">
                {hasFailed && (
                  <p className="explain-latex-note" data-problem>
                    {t('explain_latex_changed')}
                  </p>
                )}
              </div>
              <PreambleView
                lines={lines}
                own={own}
                canRemove={isMain && canChange}
                onRemove={line => setFailed(!onRemove(line))}
                onGoTo={isMain ? onGoTo : undefined}
              />
            </>
          )}
        </div>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="primary" onClick={onClose}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

function CursorView({
  found,
  isSelection,
  own,
}: {
  found: Found[]
  isSelection: boolean
  own: ReturnType<typeof ownDefinitions>
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [typed, setTyped] = useState('')
  const [hit, setHit] = useState<Hit | null>(null)
  const hits = useMemo(() => lookUp(typed), [typed])
  const current = found[index]
  const searching = typed.trim() !== ''

  return (
    <>
      <div className="explain-latex-search">
        <MagnifyingGlass size={18} aria-hidden="true" />
        <OLFormControl
          type="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={typed}
          placeholder={t('explain_latex_look_up_example')}
          aria-label={t('explain_latex_look_up')}
          onChange={event => {
            setTyped(event.target.value)
            setHit(null)
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && hits[0]) setHit(hits[0])
          }}
        />
      </div>
      {searching && !hit && (
        <div role="status">
          {hits.length > 0 ? (
            <ul className="explain-latex-hits">
              {hits.map(hit => (
                <li key={`${hit.kind} ${hit.name}`}>
                  <button type="button" onClick={() => setHit(hit)}>
                    <code>
                      {hit.kind === 'command' ? `\\${hit.name}` : hit.name}
                    </code>
                    <span>{hit.what}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="explain-latex-empty">
              {t('explain_latex_not_found')}
            </p>
          )}
        </div>
      )}
      {hit && (
        <>
          <OLButton
            variant="ghost"
            size="sm"
            className="explain-latex-clear"
            onClick={() => {
              setHit(null)
              setTyped('')
            }}
          >
            <X size={14} aria-hidden="true" /> {t('explain_latex_clear')}
          </OLButton>
          {hit.kind === 'package' ? (
            <PackageExplanation name={hit.name} />
          ) : (
            <Explanation
              kind={hit.kind}
              name={hit.name}
              info={infoFor(hit.kind, hit.name)}
            />
          )}
        </>
      )}
      {!searching && !current && (
        <p className="explain-latex-empty">{t('explain_latex_nothing_here')}</p>
      )}
      {!searching && current && (
        <>
          {found.length > 1 && (
            <nav
              className="explain-latex-path"
              data-path={!isSelection}
              aria-label={t(
                isSelection
                  ? 'explain_latex_in_selection'
                  : 'explain_latex_around'
              )}
            >
              <span>
                {t(
                  isSelection
                    ? 'explain_latex_in_selection'
                    : 'explain_latex_around'
                )}
              </span>
              {(isSelection
                ? found.map((_, i) => i)
                : found.map((_, i) => found.length - 1 - i)
              ).map((i, place) => (
                <span key={i}>
                  {!isSelection && place > 0 && (
                    <CaretRight size={12} aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    aria-pressed={i === index}
                    onClick={() => setIndex(i)}
                  >
                    <code>
                      {found[i].kind === 'command'
                        ? `\\${found[i].name}`
                        : found[i].name}
                    </code>
                  </button>
                </span>
              ))}
            </nav>
          )}
          <Explanation
            kind={current.kind}
            name={current.name}
            info={infoFor(current.kind, current.name)}
            source={current.source}
            values={current.values}
            own={own.get(
              current.kind === 'command' ? `\\${current.name}` : current.name
            )}
          />
        </>
      )}
    </>
  )
}
