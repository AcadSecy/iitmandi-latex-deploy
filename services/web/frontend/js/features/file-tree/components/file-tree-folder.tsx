import { useCallback, useEffect } from 'react'
import classNames from 'classnames'

import {
  useFileTreeSelectable,
  useSelectableEntity,
} from '../contexts/file-tree-selectable'
import { useDroppable } from '../contexts/file-tree-draggable'

import FileTreeItemInner from './file-tree-item/file-tree-item-inner'
import FileTreeFolderList from './file-tree-folder-list'
import usePersistedState from '../../../shared/hooks/use-persisted-state'
import { Folder } from '../../../../../types/folder'
import { Doc } from '../../../../../types/doc'
import { FileRef } from '../../../../../types/file-ref'
import FileTreeFolderIcons from './file-tree-folder-icons'
import { useFileTreeFilter } from '../contexts/file-tree-filter'
import { onExpandFolder } from '../util/expand-folder'

function FileTreeFolder({
  name,
  id,
  folders,
  docs,
  files,
}: {
  name: string
  id: string
  folders: Folder[]
  docs: Doc[]
  files: FileRef[]
}) {
  const { isSelected, props: selectableEntityProps } = useSelectableEntity(
    id,
    'folder'
  )

  const { selectedEntityParentIds } = useFileTreeSelectable()

  const [persistedExpanded, setExpanded] = usePersistedState(
    `folder.${id}.expanded`,
    false
  )

  // While the tree is filtered, every folder left in it holds a match, so
  // show it open without changing the state saved for it.
  const { normalizedFilter } = useFileTreeFilter()
  const expanded = persistedExpanded || normalizedFilter !== ''

  useEffect(() => {
    if (selectedEntityParentIds.has(id)) {
      setExpanded(true)
    }
  }, [id, selectedEntityParentIds, setExpanded])

  useEffect(
    () => onExpandFolder(id, () => setExpanded(true)),
    [id, setExpanded]
  )

  const handleExpandCollapseClick = useCallback(() => {
    // while filtering every folder is shown open; leave the saved state alone
    if (normalizedFilter) {
      return
    }
    setExpanded(expanded => !expanded)
  }, [normalizedFilter, setExpanded])

  const onClick = useCallback(() => {
    handleExpandCollapseClick()
  }, [handleExpandCollapseClick])

  const { isOver: isOverRoot, dropRef: dropRefRoot } = useDroppable(id)
  const { isOver: isOverList, dropRef: dropRefList } = useDroppable(id)

  return (
    <>
      <li
        // eslint-disable-next-line jsx-a11y/role-has-required-aria-props
        role="treeitem"
        // aria-selected is provided in selectableEntityProps
        {...selectableEntityProps}
        aria-expanded={expanded}
        aria-label={name}
        ref={dropRefRoot}
        className={classNames(selectableEntityProps.className, {
          'dnd-droppable-hover': isOverRoot || isOverList,
        })}
        translate="no"
      >
        <FileTreeItemInner
          id={id}
          name={name}
          type="folder"
          isSelected={isSelected}
          onClick={onClick}
          icons={<FileTreeFolderIcons expanded={expanded} />}
        />
      </li>
      {expanded ? (
        <FileTreeFolderList
          folders={folders}
          docs={docs}
          files={files}
          dropRef={dropRefList}
        />
      ) : null}
    </>
  )
}

export default FileTreeFolder
