import React, { useEffect, useMemo, useState } from 'react'
import withErrorBoundary from '../../../infrastructure/error-boundary'
import { useProjectContext } from '../../../shared/context/project-context'
import { useFileTreeData } from '../../../shared/context/file-tree-data-context'
import FileTreeContext from './file-tree-context'
import FileTreeDraggablePreviewLayer from './file-tree-draggable-preview-layer'
import FileTreeFolderList from './file-tree-folder-list'
import FileTreeToolbar from './file-tree-toolbar'
import FileTreeModalDelete from './modals/file-tree-modal-delete'
import FileTreeModalCreateFolder from './modals/file-tree-modal-create-folder'
import FileTreeModalError from './modals/file-tree-modal-error'
import FileTreeContextMenu from './file-tree-context-menu'
import FileTreeError from './file-tree-error'
import { useDroppable } from '../contexts/file-tree-draggable'
import { useFileTreeSocketListener } from '../hooks/file-tree-socket-listener'
import FileTreeModalCreateFile from './modals/file-tree-modal-create-file'
import FileTreeInner from './file-tree-inner'
import { useDragLayer } from 'react-dnd'
import classnames from 'classnames'
import { pathInFolder } from '@/features/file-tree/util/path'
import { FileTreeFindResult } from '@/features/ide-react/types/file-tree'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import {
  FileTreeFilterProvider,
  useFileTreeFilter,
} from '../contexts/file-tree-filter'
import FileTreeFilterInput from './file-tree-filter-input'
import { entityIds, filterFolder } from '../util/filter-tree'
import { useFileTreeSelectable } from '../contexts/file-tree-selectable'
import { useTranslation } from 'react-i18next'

const FileTreeRoot = React.memo<{
  onSelect: () => void
  onDelete: () => void
  onInit: () => void
  isConnected: boolean
  setRefProviderEnabled: () => void
  setStartedFreeTrial: () => void
  refProviders: Record<string, boolean>
}>(function FileTreeRoot({
  refProviders,
  setRefProviderEnabled,
  setStartedFreeTrial,
  onSelect,
  onInit,
  onDelete,
  isConnected,
}) {
  const [fileTreeContainer, setFileTreeContainer] =
    useState<HTMLDivElement | null>(null)
  const { projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const isReady = Boolean(projectId && fileTreeData)
  const improvedFlakyConnections = useFeatureFlag(
    'intermittent-connection-improvements'
  )

  useEffect(() => {
    if (fileTreeContainer) {
      const listener = (event: DragEvent) => {
        if (event.dataTransfer) {
          // store the dragged entity in dataTransfer
          const { dataset } = event.target as HTMLDivElement
          if (
            dataset.fileId &&
            dataset.fileType &&
            dataset.fileType !== 'folder'
          ) {
            event.dataTransfer.setData(
              'application/x-overleaf-file-id',
              dataset.fileId
            )

            const filePath = pathInFolder(fileTreeData, dataset.fileId)
            if (filePath) {
              event.dataTransfer.setData(
                'application/x-overleaf-file-path',
                filePath
              )
            }
          }
        }
      }

      fileTreeContainer.addEventListener('dragstart', listener)

      return () => {
        fileTreeContainer.removeEventListener('dragstart', listener)
      }
    }
  }, [fileTreeContainer, fileTreeData])

  useEffect(() => {
    if (isReady) onInit()
  }, [isReady, onInit])
  if (!isReady) return null

  const disconnectedOverlay = !improvedFlakyConnections && !isConnected

  return (
    <div
      className="file-tree"
      data-testid="file-tree"
      ref={setFileTreeContainer}
    >
      {fileTreeContainer && (
        <FileTreeContext
          refProviders={refProviders}
          setRefProviderEnabled={setRefProviderEnabled}
          setStartedFreeTrial={setStartedFreeTrial}
          onSelect={onSelect}
          fileTreeContainer={fileTreeContainer}
        >
          <FileTreeFilterProvider>
            {disconnectedOverlay && <div className="disconnected-overlay" />}
            <FileTreeToolbar />
            <FileTreeFilterInput />
            <FileTreeContextMenu />
            <FileTreeInner>
              <FileTreeRootFolder onDelete={onDelete} />
            </FileTreeInner>
          </FileTreeFilterProvider>
          <FileTreeModalDelete />
          <FileTreeModalCreateFile />
          <FileTreeModalCreateFolder />
          <FileTreeModalError />
        </FileTreeContext>
      )}
    </div>
  )
})

function FileTreeRootFolder({
  onDelete,
}: {
  onDelete: (entity: FileTreeFindResult, isFileRestore?: boolean) => void
}) {
  useFileTreeSocketListener(onDelete)
  const { t } = useTranslation()
  const { fileTreeData, fileTreeReadOnly } = useFileTreeData()
  const { normalizedFilter } = useFileTreeFilter()

  const visibleTree = useMemo(
    () => filterFolder(fileTreeData, normalizedFilter),
    [fileTreeData, normalizedFilter]
  )

  // While filtering, a multiple selection keeps only the files the user can
  // see, so that delete, move and drag never act on hidden files. A single
  // selection is left alone: it is the file open in the editor (or a folder),
  // and dropping it would close that file. A read-only tree has no delete,
  // move or drag, so it keeps its selection.
  const { selectedEntityIds, select } = useFileTreeSelectable()
  useEffect(() => {
    if (fileTreeReadOnly || !normalizedFilter || selectedEntityIds.size < 2) {
      return
    }
    // with no matches nothing is visible, so nothing stays selected
    const visibleIds = visibleTree ? entityIds(visibleTree) : new Set<string>()
    const kept = [...selectedEntityIds].filter(id => visibleIds.has(id))
    if (kept.length !== selectedEntityIds.size) {
      select(kept)
    }
  }, [
    fileTreeReadOnly,
    normalizedFilter,
    visibleTree,
    selectedEntityIds,
    select,
  ])

  const { isOver, dropRef } = useDroppable(fileTreeData._id)

  const dragLayer = useDragLayer(monitor => ({
    isDragging: monitor.isDragging(),
    item: monitor.getItem(),
    clientOffset: monitor.getClientOffset(),
  }))

  return (
    <>
      <FileTreeDraggablePreviewLayer isOver={isOver} {...dragLayer} />
      {visibleTree === null && (
        <p className="file-tree-filter-empty" role="status">
          {t('file_tree_filter_no_matches')}
        </p>
      )}
      <FileTreeFolderList
        folders={visibleTree?.folders ?? []}
        docs={visibleTree?.docs ?? []}
        files={visibleTree?.fileRefs ?? []}
        classes={{
          root: classnames('file-tree-list', {
            'file-tree-dragging': dragLayer.isDragging,
          }),
        }}
        dropRef={dropRef}
        dataTestId="file-tree-list-root"
      />
    </>
  )
}

export default withErrorBoundary(FileTreeRoot, FileTreeError)
