import { FC, ReactNode, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchQuery } from '@codemirror/search'
import MaterialIcon from '@/shared/components/material-icon'
import OLButton from '@/shared/components/ol/ol-button'
import RailPanelHeader from '@/features/ide-react/components/rail/rail-panel-header'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import { hasFullProjectSearch } from '@/features/ide-react/components/rail/full-project-search-panel'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { ErrorBoundaryFallback } from '@/shared/components/error-boundary-fallback'
import {
  analyseCompileLog,
  compileWroteLog,
  HealthLimit,
  Occurrence,
  problemCount,
  projectPathCandidates,
  ProjectHealth,
} from '../project-health'
import '../../stylesheets/project-health.scss'

// Hands a search to the project search panel, as the editor's own "Search all
// project files" button does (full-project-search-button.tsx). The panel
// listens once it has mounted, which can take a moment the first time it
// opens, so wait for its form before sending the search.
function searchProject(search: string) {
  const query = new SearchQuery({ search, caseSensitive: true, literal: true })
  const deadline = Date.now() + 5000
  const send = () => {
    if (document.getElementById('full-project-search')) {
      window.dispatchEvent(
        new CustomEvent('editor:full-project-search', { detail: query })
      )
    } else if (Date.now() < deadline) {
      window.setTimeout(send, 100)
    }
  }
  window.setTimeout(send, 200)
}

// Read-only: the panel reads the last compile's log and opens files or the
// project search; it never edits the project. Opening a location uses the
// logs pane's syncToEntry.
function ProjectHealthPanel() {
  const { t } = useTranslation()
  const {
    compiling,
    error,
    fileList,
    lastCompileOptions,
    logEntries,
    rawLog,
    startCompile,
    stoppedOnFirstError,
    syncToEntry,
    uncompiled,
  } = useCompileContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { openTab } = useRailContext()

  // log paths are relative to the main document's folder (latexmk -cd)
  const rootResourcePath: string | undefined =
    lastCompileOptions?.rootResourcePath
  const rootFolder = rootResourcePath?.includes('/')
    ? rootResourcePath.slice(0, rootResourcePath.lastIndexOf('/'))
    : ''
  const resolveFile = useCallback(
    (path: string) =>
      projectPathCandidates(rootFolder, path).find(
        candidate => findEntityByPath(candidate)?.type === 'doc'
      ) ?? null,
    [findEntityByPath, rootFolder]
  )

  // Work happens once per compile log, never per keystroke: edits only mark
  // the result as out of date
  const health = useMemo(() => {
    if (!logEntries) {
      return null
    }
    return analyseCompileLog({
      rawLog: rawLog ?? '',
      bibEntries: logEntries.all.filter(entry => entry.type === 'BibTeX:'),
      error,
      stoppedOnFirstError,
      includeOnly: lastCompileOptions?.includeOnly,
      resolveFile,
    })
  }, [
    logEntries,
    rawLog,
    error,
    stoppedOnFirstError,
    lastCompileOptions,
    resolveFile,
  ])

  const openLocation = useCallback(
    (occurrence: Occurrence) => {
      if (occurrence.projectPath) {
        syncToEntry({
          file: occurrence.projectPath,
          line: occurrence.line ?? undefined,
        })
      }
    },
    [syncToEntry]
  )

  const findInProject = useCallback(
    (key: string) => {
      openTab('full-project-search')
      searchProject(key)
    },
    [openTab]
  )

  const recompile = useCallback(() => {
    startCompile()
  }, [startCompile])

  // A new log is being read only after a compile that wrote one. A compile
  // request that failed before the server answered clears the log entries
  // but keeps the last output files (cleanupCompileResult), so the file list
  // alone does not mean a log is coming.
  const readingLog = Boolean(fileList) && compileWroteLog(error)

  return (
    <div className="project-health-panel">
      <RailPanelHeader title={t('project_health')} />
      <div className="project-health-body">
        <p className="project-health-read-only">
          <MaterialIcon type="lock" unfilled />
          {t('project_health_read_only')}
        </p>
        <div className="project-health-status" role="status">
          <Status
            health={health}
            compiling={compiling}
            readingLog={readingLog}
            unavailable={Boolean(error)}
            uncompiled={uncompiled}
            onRecompile={recompile}
          />
        </div>
        {health && (
          <HealthReport
            health={health}
            openLocation={openLocation}
            findInProject={hasFullProjectSearch ? findInProject : undefined}
          />
        )}
      </div>
    </div>
  )
}

const Status: FC<{
  health: ProjectHealth | null
  compiling: boolean
  readingLog: boolean
  unavailable: boolean
  uncompiled: boolean
  onRecompile: () => void
}> = ({
  health,
  compiling,
  readingLog,
  unavailable,
  uncompiled,
  onRecompile,
}) => {
  const { t } = useTranslation()

  const recompileButton = (
    <OLButton
      variant="secondary"
      size="sm"
      onClick={onRecompile}
      disabled={compiling}
    >
      {t('recompile')}
    </OLButton>
  )

  if (compiling) {
    return (
      <StatusLine icon="sync" state="unknown">
        {t('project_health_compiling')}
      </StatusLine>
    )
  }
  if (!health && readingLog) {
    return (
      <StatusLine icon="sync" state="unknown">
        {t('project_health_reading_log')}
      </StatusLine>
    )
  }
  if (!health && unavailable) {
    return (
      <StatusLine icon="error" state="unknown" action={recompileButton}>
        {t('project_health_unavailable')}
      </StatusLine>
    )
  }
  if (!health) {
    return (
      <StatusLine icon="info" state="unknown" action={recompileButton}>
        {t('project_health_no_log')}
      </StatusLine>
    )
  }
  const lines: ReactNode[] = []
  if (uncompiled) {
    lines.push(
      <StatusLine
        key="stale"
        icon="history"
        state="stale"
        action={recompileButton}
      >
        {t('project_health_stale')}
      </StatusLine>
    )
  }
  if (health.limits.length > 0) {
    lines.push(
      <StatusLine key="partial" icon="warning" state="partial">
        {t('project_health_partial')}
      </StatusLine>
    )
  } else if (!uncompiled) {
    lines.push(
      <StatusLine key="complete" icon="check_circle" state="complete">
        {t('project_health_whole_log_read')}
      </StatusLine>
    )
  }
  return <>{lines}</>
}

const StatusLine: FC<{
  icon: string
  state: 'unknown' | 'stale' | 'partial' | 'complete'
  action?: ReactNode
  children: ReactNode
}> = ({ icon, state, action, children }) => (
  <div className={`project-health-status-line project-health-${state}`}>
    <MaterialIcon type={icon} />
    <span className="project-health-status-text">{children}</span>
    {action}
  </div>
)

const HealthReport: FC<{
  health: ProjectHealth
  openLocation: (occurrence: Occurrence) => void
  findInProject?: (key: string) => void
}> = ({ health, openLocation, findInProject }) => {
  const { t } = useTranslation()
  const count = problemCount(health)
  const unreadable = health.limits.some(
    limit => limit.type === 'log-unreadable'
  )

  return (
    <>
      {health.limits.length > 0 && (
        <ul className="project-health-limits">
          {health.limits.map(limit => (
            <li key={limit.type}>
              <LimitText limit={limit} />
            </li>
          ))}
        </ul>
      )}

      {count === 0 && !unreadable && (
        <p className="project-health-none">
          {health.limits.length > 0
            ? t('project_health_none_in_part_read')
            : t('project_health_none')}
        </p>
      )}

      {health.citations.length > 0 && (
        <Section
          title={t('project_health_citations')}
          hint={t('project_health_citations_hint')}
          count={health.citations.length}
        >
          {health.citations.map(item => (
            <Problem key={item.key} name={item.key}>
              {item.notInDatabase && (
                <p className="project-health-note">
                  {t('project_health_not_in_bib')}
                </p>
              )}
              <Locations
                occurrences={item.occurrences}
                openLocation={openLocation}
              />
            </Problem>
          ))}
        </Section>
      )}

      {health.references.length > 0 && (
        <Section
          title={t('project_health_references')}
          hint={t('project_health_references_hint')}
          count={health.references.length}
        >
          {health.references.map(item => (
            <Problem key={item.key} name={item.key}>
              <Locations
                occurrences={item.occurrences}
                openLocation={openLocation}
              />
            </Problem>
          ))}
        </Section>
      )}

      {health.labels.length > 0 && (
        <Section
          title={t('project_health_labels')}
          hint={t('project_health_labels_hint')}
          count={health.labels.length}
        >
          {health.labels.map(item => (
            <Problem key={item.key} name={item.key}>
              <p className="project-health-note">
                {t('project_health_label_unlocated')}
              </p>
              {findInProject && (
                <button
                  type="button"
                  className="project-health-location"
                  onClick={() => findInProject(item.key)}
                >
                  {t('project_health_search_project', { key: item.key })}
                </button>
              )}
            </Problem>
          ))}
        </Section>
      )}

      {health.bibKeys.length > 0 && (
        <Section
          title={t('project_health_bib_keys')}
          hint={t('project_health_bib_keys_hint')}
          count={health.bibKeys.length}
        >
          {health.bibKeys.map(item => (
            <Problem key={item.key} name={item.key}>
              {item.repeats.length > 0 && (
                <>
                  <p className="project-health-note">
                    {t('project_health_bib_key_skipped')}
                  </p>
                  <Locations
                    occurrences={item.repeats}
                    openLocation={openLocation}
                  />
                </>
              )}
              {item.inBibliography && (
                <p className="project-health-note">
                  {t('project_health_bib_item_twice')}
                </p>
              )}
            </Problem>
          ))}
        </Section>
      )}

      <p className="project-health-scope">{t('project_health_scope')}</p>
    </>
  )
}

const LimitText: FC<{ limit: HealthLimit }> = ({ limit }) => {
  const { t } = useTranslation()
  switch (limit.type) {
    case 'log-unreadable':
      return <>{t('project_health_limit_log_unreadable')}</>
    case 'log-truncated':
      return <>{t('project_health_limit_log_truncated')}</>
    case 'stopped-on-first-error':
      return <>{t('project_health_limit_stopped_on_first_error')}</>
    case 'compile-stopped':
      return <>{t('project_health_limit_compile_stopped')}</>
    case 'compile-failed':
      return <>{t('project_health_limit_compile_failed')}</>
    case 'no-new-log':
      return <>{t('project_health_limit_no_new_log')}</>
    case 'rerun-requested':
      return <>{t('project_health_limit_rerun')}</>
    case 'unnamed-undefined':
      return <>{t('project_health_limit_unnamed_undefined')}</>
    case 'unnamed-multiply-defined':
      return <>{t('project_health_limit_unnamed_multiply_defined')}</>
    case 'not-typeset':
      return (
        <>
          {limit.chapter
            ? t('project_health_limit_chapter', { chapter: limit.chapter })
            : t('project_health_limit_not_typeset')}
          {limit.files.length > 0 && (
            <ul className="project-health-files">
              {limit.files.map(file => (
                <li key={file}>
                  <code>{file}</code>
                </li>
              ))}
            </ul>
          )}
        </>
      )
  }
}

const Section: FC<{
  title: string
  hint: string
  count: number
  children: ReactNode
}> = ({ title, hint, count, children }) => (
  <section className="project-health-section">
    <h5 className="project-health-section-title">
      {title}
      <span className="project-health-count">{count}</span>
    </h5>
    <p className="project-health-hint">{hint}</p>
    <ul className="project-health-problems">{children}</ul>
  </section>
)

const Problem: FC<{ name: string; children: ReactNode }> = ({
  name,
  children,
}) => (
  <li className="project-health-problem">
    <code className="project-health-key">{name}</code>
    {children}
  </li>
)

// Every location the log reports, in the order it reports them
const Locations: FC<{
  occurrences: Occurrence[]
  openLocation: (occurrence: Occurrence) => void
}> = ({ occurrences, openLocation }) => {
  const { t } = useTranslation()

  if (occurrences.length === 0) {
    return (
      <p className="project-health-note">{t('project_health_no_location')}</p>
    )
  }

  return (
    <ul className="project-health-locations">
      {occurrences.map(occurrence => {
        const label = occurrence.file
          ? occurrence.line
            ? t('project_health_file_line', {
                file: occurrence.file,
                line: occurrence.line,
              })
            : t('project_health_file_no_line', { file: occurrence.file })
          : t('project_health_no_location')
        const key = `${occurrence.file}:${occurrence.line}`
        return (
          <li key={key}>
            {occurrence.projectPath ? (
              <button
                type="button"
                className="project-health-location"
                onClick={() => openLocation(occurrence)}
                aria-label={t('project_health_open_location', {
                  location: label,
                })}
              >
                {label}
              </button>
            ) : (
              <span className="project-health-location-text">
                {occurrence.file
                  ? t('project_health_not_project_file', { location: label })
                  : label}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export default withErrorBoundary(ProjectHealthPanel, () => (
  <ErrorBoundaryFallback />
))
