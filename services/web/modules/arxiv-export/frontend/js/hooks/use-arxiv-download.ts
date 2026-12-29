import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useModalsContext } from '@/features/ide-react/context/modals-context'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectContext } from '@/shared/context/project-context'
import {
  arxivDownloadUrl,
  clsiServerIdOf,
  findCompiledLists,
} from '../arxiv-download'

// A new tab, like the source ZIP link: it closes once the download starts,
// and shows the server's message instead if the compile output has expired.
function openDownload(url: string) {
  window.open(url, '_blank', 'noreferrer')
}

/**
 * Starts the arXiv download. Without a .bbl from the latest successful
 * compile, it says so first and offers the sources alone.
 */
export function useArxivDownload() {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { pdfFile, fileList, lastCompileOptions } = useCompileContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { showGenericConfirmModal } = useModalsContext()

  return useCallback(() => {
    const [list] = findCompiledLists(pdfFile, fileList, lastCompileOptions)
    // the compile may have used another main file than the project's
    const root = findEntityByPath(lastCompileOptions?.rootResourcePath || '')
    const build = list && {
      buildId: list.build,
      clsiServerId: clsiServerIdOf(list),
      rootDocId: root?.type === 'doc' ? root.entity._id : undefined,
    }
    if (list?.path.endsWith('.bbl')) {
      openDownload(arxivDownloadUrl(projectId, build))
      return
    }
    showGenericConfirmModal({
      title: t('download_for_arxiv'),
      message: t('download_for_arxiv_no_bbl'),
      confirmLabel: t('download_without_bbl'),
      onConfirm: () => openDownload(arxivDownloadUrl(projectId, build)),
    })
  }, [
    t,
    projectId,
    pdfFile,
    fileList,
    lastCompileOptions,
    findEntityByPath,
    showGenericConfirmModal,
  ])
}
