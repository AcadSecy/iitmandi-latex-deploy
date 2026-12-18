import { useCallback, useEffect, useState } from 'react'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useReferencesContext } from '@/features/ide-react/context/references-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import '@/utils/abortsignal-polyfill'
import { debugConsole } from '@/utils/debugging'
import {
  BibEntryLocation,
  CitationDetails,
  citationDetailsFromFields,
  citationDetailsFromSource,
  findBibEntry,
} from '../utils/find-bib-entry'

export type BibEntryLookup =
  | { status: 'loading'; key: string }
  | { status: 'not-found'; key: string }
  | {
      status: 'found'
      key: string
      details: CitationDetails | null
      location: BibEntryLocation | null
    }

// Moving the cursor between citations should not fetch the project each time,
// so the snapshot is refreshed at most this often unless a key is not found
const REFRESH_INTERVAL = 10_000
const lastRefreshed = new WeakMap<object, number>()

/**
 * Look up the .bib entry for a citation key, and open the .bib file at it.
 */
export const useBibEntry = (key: string | null) => {
  const { projectSnapshot } = useProjectContext()
  const { openDocs, openDocWithId } = useEditorManagerContext()
  const { searchLocalReferences } = useReferencesContext()
  const { findEntityByPath } = useFileTreePathContext()
  const [lookup, setLookup] = useState<BibEntryLookup | null>(null)

  useEffect(() => {
    if (!key) {
      setLookup(null)
      return
    }

    let cancelled = false
    setLookup({ status: 'loading', key })

    // returns whether the snapshot was refreshed
    const refresh = async (force: boolean) => {
      const last = lastRefreshed.get(projectSnapshot)
      if (!force && last && Date.now() - last < REFRESH_INTERVAL) {
        return false
      }
      try {
        await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
        await projectSnapshot.refresh()
        lastRefreshed.set(projectSnapshot, Date.now())
      } catch (error) {
        debugConsole.error(error)
      }
      return true
    }

    const find = async (): Promise<BibEntryLookup> => {
      // the .bib documents have the latest text, so read the entry there
      const location = findBibEntry(projectSnapshot, key)
      if (location) {
        const details = citationDetailsFromSource(location.source)
        return { status: 'found', key, details, location }
      }

      // the references index also covers .bib files uploaded as files
      try {
        const { hits } = await searchLocalReferences(key)
        const hit = hits.find(hit => hit._source.EntryKey === key)
        if (hit) {
          const details = citationDetailsFromFields(hit._source.Fields)
          return { status: 'found', key, details, location: null }
        }
      } catch (error) {
        debugConsole.error(error)
      }

      return { status: 'not-found', key }
    }

    const run = async () => {
      const refreshed = await refresh(false)
      let result = await find()
      if (result.status === 'not-found' && !refreshed && !cancelled) {
        // the key may have been added since the last refresh
        await refresh(true)
        result = await find()
      }
      if (!cancelled) {
        setLookup(result)
      }
    }

    run()

    return () => {
      cancelled = true
    }
  }, [key, openDocs, projectSnapshot, searchLocalReferences])

  const openBibEntry = useCallback(
    (location: BibEntryLocation, key: string) => {
      const result = findEntityByPath(location.path)
      if (result?.type === 'doc') {
        openDocWithId(result.entity._id, {
          gotoLine: location.line,
          gotoColumn: location.column,
          selectText: key,
        })
      }
    },
    [findEntityByPath, openDocWithId]
  )

  // ignore the result of an earlier key while the next one loads
  return {
    lookup: lookup && lookup.key === key ? lookup : null,
    openBibEntry,
  }
}
