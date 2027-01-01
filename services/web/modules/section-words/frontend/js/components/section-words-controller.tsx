import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { isMainFile } from '@/features/pdf-preview/util/editor-files'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const SectionWordsModal = lazy(() =>
  retryImport(() => import('./section-words-modal'))
)

// Outside the code editor, so that it also opens for readers and beside a
// picture or the PDF. It only reads the project.
function SectionWords() {
  const { t } = useTranslation()
  const { projectId, projectSnapshot, project, name } = useProjectContext()
  const { spellCheckLanguage } = useProjectSettingsContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocs, openDocWithId } = useEditorManagerContext()
  const { currentDocument } = useEditorOpenDocContext()
  const [open, setOpen] = useState(false)
  const show = useCallback(() => setOpen(true), [])
  const close = useCallback(() => setOpen(false), [])

  const rootDocId = project?.rootDocId
  // The same steps as in the "Word count" window: an open file with a
  // \documentclass is the document, otherwise the project's main file is
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [{ readTexts }, { runCount }] = await Promise.all([
        retryImport(() => import('../project-texts')),
        retryImport(() => import('../run-count')),
      ])
      await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
      await projectSnapshot.refresh()
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      const mainId = isMainFile(currentDocument?.getSnapshot())
        ? currentDocument!.doc_id
        : rootDocId
      const rootPath = mainId ? pathInFolder(mainId) : null
      if (!rootPath) return null
      return await runCount(
        {
          texts: readTexts(projectSnapshot),
          rootPath,
          locale: spellCheckLanguage?.replace(/_/, '-'),
        },
        signal
      )
    },
    [
      currentDocument,
      openDocs,
      pathInFolder,
      projectSnapshot,
      rootDocId,
      spellCheckLanguage,
    ]
  )

  const openPlace = useCallback(
    (path: string, line: number) => {
      const found = findEntityByPath(path)
      if (found?.type !== 'doc') return
      setOpen(false)
      openDocWithId(found.entity._id, { gotoLine: line, gotoColumn: 0 })
    },
    [findEntityByPath, openDocWithId]
  )

  useCommandProvider(
    () => [
      { id: 'section-words', label: t('section_words_title'), handler: show },
    ],
    [show, t]
  )

  if (!open) return null
  return (
    <DialogGuard
      tool="section-words"
      title={t('section_words_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <SectionWordsModal
          projectId={projectId}
          projectName={name}
          load={load}
          openPlace={openPlace}
          onClose={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default function SectionWordsController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('section-words') && canRead ? <SectionWords /> : null
}
