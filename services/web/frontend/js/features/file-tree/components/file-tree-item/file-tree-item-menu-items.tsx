import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import * as eventTracking from '../../../../infrastructure/event-tracking'
import { useProjectContext } from '@/shared/context/project-context'

import {
  OLDropdownDivider,
  OLDropdownItem,
} from '@/shared/components/ol/ol-dropdown-menu'
import { useFileTreeActionable } from '../../contexts/file-tree-actionable'
import { useFileTreeSelectable } from '../../contexts/file-tree-selectable'
import { useCopyFilePath } from '../../hooks/use-copy-file-path'
import useIsNetworkStalled from '@/features/ide-react/hooks/use-is-network-stalled'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { findInTree } from '../../util/find-in-tree'

function FileTreeItemMenuItems() {
  const { t } = useTranslation()

  const {
    canRename,
    canDelete,
    canCreate,
    startRenaming,
    startDeleting,
    startCreatingFolder,
    startCreatingDocOrFile,
    startUploadingDocOrFile,
    downloadPath,
    selectedFileName,
    canSetRootDocId,
    setRootDocId,
  } = useFileTreeActionable()

  const { project, projectId } = useProjectContext()
  const projectOwner = project?.owner?._id

  const downloadWithAnalytics = useCallback(() => {
    // we are only interested in downloads of bib files WRT analytics, for the purposes of promoting the tpr integrations
    if (selectedFileName?.endsWith('.bib')) {
      eventTracking.sendMB('download-bib-file', { projectOwner })
    }
  }, [selectedFileName, projectOwner])

  const createWithAnalytics = useCallback(() => {
    eventTracking.sendMB('new-file-click', { location: 'file-menu' })
    startCreatingDocOrFile()
  }, [startCreatingDocOrFile])

  const uploadWithAnalytics = useCallback(() => {
    eventTracking.sendMB('upload-click', { location: 'file-menu' })
    startUploadingDocOrFile()
  }, [startUploadingDocOrFile])

  const isDisabledDueToNetworkStall = useIsNetworkStalled()

  const { selectedEntityIds, isRootFolderSelected } = useFileTreeSelectable()

  // a single selected folder downloads as a ZIP of what is in it
  const { fileTreeData } = useFileTreeData()
  const folderDownloadPath = useMemo(() => {
    if (isRootFolderSelected || selectedEntityIds.size !== 1) {
      return null
    }
    const [selectedEntityId] = selectedEntityIds
    const found = findInTree(fileTreeData, selectedEntityId)
    if (found?.type !== 'folder') {
      return null
    }
    return `/Project/${projectId}/folder/${found.entity._id}/download/zip`
  }, [fileTreeData, isRootFolderSelected, projectId, selectedEntityIds])

  // copying needs exactly one file or folder
  const { pathOf, isFigure, copyPath, copyAsFigure } = useCopyFilePath()
  const copyTargetId =
    !isRootFolderSelected && selectedEntityIds.size === 1
      ? [...selectedEntityIds][0]
      : null
  const canCopyPath = copyTargetId !== null && pathOf(copyTargetId) !== null
  const canCopyAsFigure = copyTargetId !== null && isFigure(copyTargetId)

  return (
    <>
      {canRename ? (
        <li role="none">
          <OLDropdownItem
            onClick={startRenaming}
            disabled={isDisabledDueToNetworkStall}
          >
            {t('rename')}
          </OLDropdownItem>
        </li>
      ) : null}
      {downloadPath ? (
        <li role="none">
          <OLDropdownItem
            href={downloadPath}
            onClick={downloadWithAnalytics}
            download={selectedFileName ?? undefined}
            disabled={isDisabledDueToNetworkStall}
          >
            {t('download')}
          </OLDropdownItem>
        </li>
      ) : null}
      {folderDownloadPath ? (
        <li role="none">
          <OLDropdownItem
            href={folderDownloadPath}
            download
            disabled={isDisabledDueToNetworkStall}
          >
            {t('download')}
          </OLDropdownItem>
        </li>
      ) : null}
      {canCopyPath && copyTargetId ? (
        <li role="none">
          <OLDropdownItem onClick={() => copyPath(copyTargetId)}>
            {t('copy_path')}
          </OLDropdownItem>
        </li>
      ) : null}
      {canCopyAsFigure && copyTargetId ? (
        <li role="none">
          <OLDropdownItem onClick={() => copyAsFigure(copyTargetId)}>
            {t('copy_as_figure')}
          </OLDropdownItem>
        </li>
      ) : null}
      {canSetRootDocId ? (
        <>
          <OLDropdownDivider />
          <li role="none">
            <OLDropdownItem
              onClick={setRootDocId}
              disabled={isDisabledDueToNetworkStall}
            >
              {t('set_as_main_document')}
            </OLDropdownItem>
          </li>
        </>
      ) : null}
      {canDelete ? (
        <>
          <OLDropdownDivider />
          <li role="none">
            <OLDropdownItem
              onClick={startDeleting}
              disabled={isDisabledDueToNetworkStall}
            >
              {t('delete')}
            </OLDropdownItem>
          </li>
        </>
      ) : null}
      {canCreate ? (
        <>
          <OLDropdownDivider />
          <li role="none">
            <OLDropdownItem
              onClick={createWithAnalytics}
              disabled={isDisabledDueToNetworkStall}
            >
              {t('new_file')}
            </OLDropdownItem>
          </li>
          <li role="none">
            <OLDropdownItem
              onClick={startCreatingFolder}
              disabled={isDisabledDueToNetworkStall}
            >
              {t('new_folder')}
            </OLDropdownItem>
          </li>
          <li role="none">
            <OLDropdownItem
              onClick={uploadWithAnalytics}
              disabled={isDisabledDueToNetworkStall}
            >
              {t('upload')}
            </OLDropdownItem>
          </li>
        </>
      ) : null}
    </>
  )
}

export default FileTreeItemMenuItems
