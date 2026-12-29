import React, {
  FC,
  FormEventHandler,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useProjectContext } from '@/shared/context/project-context'
import {
  MatchedFile as MatchedFileType,
  searchSnapshot,
} from '../util/search-snapshot'
import { SearchQuery } from '@codemirror/search'
import { debugConsole } from '@/utils/debugging'
import useEventListener from '@/shared/hooks/use-event-listener'
import { Col, Form, Row } from 'react-bootstrap'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import '../../stylesheets/full-project-search.scss'
import { userStyles } from '@/shared/utils/styles'
import { useUserSettingsContext } from '@/shared/context/user-settings-context'
import { FullProjectMatchCounts } from './full-project-match-counts'
import { FullProjectSearchModifiers } from './full-project-search-modifiers'
import { isMac } from '@/shared/utils/os'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { createRegExp } from '@/features/source-editor/utils/regexp'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { FullProjectSearchResults } from './full-project-search-results'
import { signalWithTimeout } from '@/utils/abort-signal'
import RailPanelHeader from '@/features/ide-react/components/rail/rail-panel-header'
import { useActiveOverallTheme } from '@/shared/hooks/use-active-overall-theme'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useEditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import { useUserContext } from '@/shared/context/user-context'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import getMeta from '@/utils/meta'
import {
  replaceAll,
  ReplaceAllResult,
  replaceInOpenEditor,
  ReplaceTarget,
} from '../util/replace-all'
import {
  FullProjectReplace,
  PendingReplace,
  ReplaceProgress,
} from './full-project-replace'
import { createFileFilter, FileFilter } from '../util/file-filter'
import MaterialIcon from '@/shared/components/material-icon'

const queryFromForm = (data: FormData) =>
  new SearchQuery({
    search: data.get('search') as string,
    caseSensitive: data.get('caseSensitive') === 'on',
    regexp: data.get('regexp') === 'on',
    wholeWord: data.get('wholeWord') === 'on',
    literal: data.get('regexp') !== 'on',
  })

// the patterns in the "Files to search" box
const filesFromForm = (data: FormData) =>
  ((data.get('files') as string | null) ?? '').trim()

const FullProjectSearchUI: FC = () => {
  const { t } = useTranslation()
  const { setProjectSearchIsOpen } = useLayoutContext()
  const { projectSnapshot } = useProjectContext()
  const { openDocs } = useEditorManagerContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()

  const { currentDocument: currentDoc } = useEditorOpenDocContext()

  const permissions = usePermissionsContext()
  const { wantTrackChanges } = useEditorPropertiesContext()
  const user = useUserContext()
  const canReplace = permissions.write || permissions.trackedWrite
  // a reviewer's edits are always tracked
  const trackReplacements = wantTrackChanges || !permissions.write

  const [pendingReplace, setPendingReplace] = useState<PendingReplace>()
  const [replaceProgress, setReplaceProgress] = useState<ReplaceProgress>()
  const [replaceResult, setReplaceResult] = useState<ReplaceAllResult>()
  const formRef = useRef<HTMLFormElement>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [matchedFiles, setMatchedFiles] = useState<MatchedFileType[]>()

  const { userSettings } = useUserSettingsContext()
  const { fontFamily, fontSize } = useMemo(
    () => userStyles(userSettings),
    [userSettings]
  )
  const activeOverallTheme = useActiveOverallTheme()

  const abortControllerRef = useRef<AbortController | null>(null)

  // start fetching the snapshot when the project search UI opens
  useEffect(() => {
    projectSnapshot.refresh().catch(error => {
      debugConsole.error(error)
    })
  }, [projectSnapshot])

  // the file open in the editor, read afresh for each file Replace all changes
  const currentDocIdRef = useRef<string | null>(null)
  useEffect(() => {
    currentDocIdRef.current = currentDoc?.doc_id ?? null
  }, [currentDoc])

  const currentDocPath = useMemo(() => {
    return currentDoc && pathInFolder(currentDoc.doc_id)
  }, [currentDoc, pathInFolder])

  const runSearch = useCallback(
    async (searchQuery: SearchQuery, fileFilter: FileFilter | null) => {
      abortControllerRef.current?.abort()
      const abortController = new AbortController()
      abortControllerRef.current = abortController

      setLoading(true)
      setError(undefined)
      try {
        await openDocs.awaitBufferedOps(
          signalWithTimeout(abortController.signal, 5000)
        )

        await projectSnapshot.refresh()
        if (!abortController.signal.aborted) {
          const results = await searchSnapshot(
            projectSnapshot,
            searchQuery,
            fileFilter
          )
          setMatchedFiles(results)
          return results
        }
      } catch (error) {
        debugConsole.error(error)
        setError(t('generic_something_went_wrong'))
      } finally {
        if (abortControllerRef.current === abortController) {
          setLoading(false)
        }
      }
    },
    [openDocs, projectSnapshot, t]
  )

  const handleSubmit: React.FormEventHandler<HTMLFormElement> = useCallback(
    async event => {
      event.preventDefault()

      setMatchedFiles(undefined)
      setPendingReplace(undefined)

      const data = new FormData(event.target as HTMLFormElement)

      const searchQuery = queryFromForm(data)

      if (searchQuery.regexp) {
        try {
          createRegExp(searchQuery)
        } catch (error) {
          setError(t('invalid_regular_expression'))
          return
        }
      }

      await runSearch(searchQuery, createFileFilter(filesFromForm(data)))
    },
    [runSearch, t]
  )

  // Search again for the query to replace, so that the confirmation counts
  // what is in the project now, then ask before replacing.
  const handleReplaceAll = useCallback(async () => {
    const form = formRef.current
    if (!form) {
      return
    }

    const data = new FormData(form)
    const searchQuery = queryFromForm(data)
    const replace = (data.get('replace') as string | null) ?? ''
    const files = filesFromForm(data)

    if (!searchQuery.search.trim().length) {
      return
    }

    if (searchQuery.regexp) {
      try {
        createRegExp(searchQuery)
      } catch (error) {
        setError(t('invalid_regular_expression'))
        return
      }
    }

    setPendingReplace(undefined)
    setReplaceResult(undefined)
    const results = await runSearch(searchQuery, createFileFilter(files))
    if (results?.length) {
      const docIds: Record<string, string> = {}
      for (const file of results) {
        const found = findEntityByPath(file.path)
        if (found?.type === 'doc') {
          docIds[file.path] = found.entity._id
        }
      }
      setPendingReplace({
        query: searchQuery,
        replace,
        files: results,
        fileFilter: files,
        docIds,
      })
    }
  }, [findEntityByPath, runSearch, t])

  const confirmReplaceAll = useCallback(async () => {
    if (!pendingReplace) {
      return
    }
    const { query, replace, files, docIds } = pendingReplace
    setPendingReplace(undefined)
    // the filter the confirmed counts were made with, not what is in the box now
    const fileFilter = createFileFilter(pendingReplace.fileFilter)

    const targets: ReplaceTarget[] = files.map(file => {
      const found = findEntityByPath(file.path)
      const docId =
        found?.type === 'doc' &&
        (!docIds || found.entity._id === docIds[file.path])
          ? found.entity._id
          : null
      return { path: file.path, docId }
    })

    setReplaceProgress({ done: 0, total: targets.length })
    try {
      const result = await replaceAll({
        targets,
        fileFilter,
        query,
        replace,
        getCurrentDocId: () => currentDocIdRef.current,
        replaceInCurrentDoc: replaceInOpenEditor,
        isDocOpen: docId => openDocs.has(docId),
        getDocument: docId =>
          openDocs.getDocument(docId) as DocumentContainer | undefined,
        isCurrentInstance: (docId, doc) =>
          openDocs.isCurrentInstance(docId, doc as DocumentContainer),
        maxDocLength: getMeta('ol-maxDocLength'),
        trackChangesUserId: trackReplacements ? (user.id ?? 'anonymous') : null,
        onProgress: (done, total) => setReplaceProgress({ done, total }),
      })
      setReplaceResult(result)
    } catch (error) {
      debugConsole.error(error)
      setError(t('generic_something_went_wrong'))
    } finally {
      setReplaceProgress(undefined)
    }

    // show what is left to match after replacing
    await runSearch(query, fileFilter)
  }, [
    findEntityByPath,
    openDocs,
    pendingReplace,
    runSearch,
    t,
    trackReplacements,
    user.id,
  ])

  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!document.activeElement?.closest('.ide-rail')) {
      searchInputRef.current?.focus()
    }
  }, [])

  const handleKeyDown: React.KeyboardEventHandler<HTMLElement> = useCallback(
    event => {
      if (event.key === 'Escape') {
        setProjectSearchIsOpen(false)
      }
    },
    [setProjectSearchIsOpen]
  )

  useEventListener(
    'keydown',
    useCallback((event: KeyboardEvent) => {
      if (
        (isMac ? event.metaKey : event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'f'
      ) {
        searchInputRef.current?.focus()
      }
    }, [])
  )

  const modifiersRef = useRef<{ setQuery(query: SearchQuery): void }>(null)

  useEventListener(
    'editor:full-project-search',
    useCallback((event: CustomEvent<SearchQuery>) => {
      if (modifiersRef.current != null) {
        modifiersRef.current.setQuery(event.detail)
      }
      if (searchInputRef.current != null) {
        searchInputRef.current.value = event.detail.search
        searchInputRef.current.form?.dispatchEvent(
          new Event('submit', { cancelable: true, bubbles: true })
        )
      }
    }, [])
  )

  // clear the results when the form is cleared
  const handleInput: FormEventHandler<HTMLInputElement> = useCallback(event => {
    if (
      event instanceof InputEvent &&
      event.inputType === undefined &&
      (event.target as HTMLInputElement).value.length === 0
    ) {
      setMatchedFiles(undefined)
    }
  }, [])

  const variableStyle = {
    '--font-family': fontFamily,
    '--font-size': fontSize,
  } as React.CSSProperties

  return (
    <div
      className="full-project-search"
      style={variableStyle}
      data-bs-theme={activeOverallTheme === 'light' ? 'light' : 'dark'}
    >
      <RailPanelHeader title={t('search')} />

      <div // eslint-disable-line jsx-a11y/no-static-element-interactions
        className="full-project-search-form"
        onKeyDown={handleKeyDown}
      >
        <Form
          ref={formRef}
          onSubmit={handleSubmit}
          role="search"
          id="full-project-search"
          aria-label={t('search_all_project_files')}
        >
          <Row className="g-1">
            <Col>
              <OLFormControl
                type="search"
                name="search"
                size="sm"
                aria-label={t('search')}
                spellCheck={false}
                autoComplete="off"
                ref={searchInputRef}
                onInput={handleInput}
                placeholder={`${t('search_command_find')}…`}
              />
            </Col>
            <Col className="col-auto">
              <OLButton type="submit" className="btn btn-primary" size="sm">
                {t('search')}
              </OLButton>
            </Col>
          </Row>

          {canReplace && (
            <Row className="g-1 full-project-replace-row">
              <Col>
                <OLFormControl
                  type="text"
                  name="replace"
                  size="sm"
                  aria-label={t('search_replace_with')}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={`${t('search_replace')}…`}
                  disabled={replaceProgress !== undefined}
                />
              </Col>
              <Col className="col-auto">
                <OLButton
                  variant="secondary"
                  size="sm"
                  onClick={handleReplaceAll}
                  disabled={loading || replaceProgress !== undefined}
                >
                  {t('search_replace_all')}
                </OLButton>
              </Col>
            </Row>
          )}

          <FullProjectSearchModifiers ref={modifiersRef} />

          <Row className="g-1 full-project-files-row">
            <Col>
              <OLFormControl
                type="search"
                name="files"
                size="sm"
                aria-label={t('search_files_to_search')}
                aria-describedby="full-project-search-files-help"
                spellCheck={false}
                autoComplete="off"
                placeholder={t('search_files_to_search_placeholder')}
                title={t('search_files_to_search_help')}
                prepend={<MaterialIcon type="folder_open" />}
              />
              <span
                id="full-project-search-files-help"
                className="visually-hidden"
              >
                {t('search_files_to_search_help')}
              </span>
            </Col>
          </Row>
        </Form>
      </div>

      {error && <Notification type="error" content={error} />}

      {canReplace && (
        <FullProjectReplace
          pending={pendingReplace}
          progress={replaceProgress}
          result={replaceResult}
          tracked={trackReplacements}
          onConfirm={confirmReplaceAll}
          onCancel={() => setPendingReplace(undefined)}
          onDismissResult={() => setReplaceResult(undefined)}
        />
      )}

      <div className="match-counts">
        <FullProjectMatchCounts loading={loading} matchedFiles={matchedFiles} />
      </div>

      {matchedFiles && (
        <FullProjectSearchResults
          matchedFiles={matchedFiles}
          currentDocPath={currentDocPath}
        />
      )}
    </div>
  )
}

export default memo(FullProjectSearchUI)
