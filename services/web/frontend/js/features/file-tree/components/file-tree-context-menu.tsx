import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import ReactDOM from 'react-dom'
import {
  OLDropdown,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useFileTreeMainContext } from '../contexts/file-tree-main'

import FileTreeItemMenuItems from './file-tree-item/file-tree-item-menu-items'
import classNames from 'classnames'

function FileTreeContextMenu() {
  const { fileTreeReadOnly } = useFileTreeData()
  const { contextMenuCoords, setContextMenuCoords } = useFileTreeMainContext()
  const toggleButtonRef = useRef<HTMLButtonElement | null>(null)
  const menuWrapperRef = useRef<HTMLDivElement | null>(null)
  const keyboardInputRef = useRef(false)
  const [clampedCoords, setClampedCoords] = useState<{
    source: typeof contextMenuCoords
    top: number
    left: number
  } | null>(null)

  const viewportHeight = window.innerHeight || document.body.offsetHeight
  const dropDirection =
    contextMenuCoords &&
    viewportHeight / contextMenuCoords.top < 2 &&
    viewportHeight - contextMenuCoords.top < 250
      ? 'up'
      : 'down'

  useLayoutEffect(() => {
    if (!contextMenuCoords || fileTreeReadOnly) return
    const menuEl =
      menuWrapperRef.current?.querySelector<HTMLElement>('.dropdown-menu')
    if (!menuEl) return
    const { width, height } = menuEl.getBoundingClientRect()
    const margin = 8
    const maxLeft = Math.max(margin, window.innerWidth - width - margin)
    const left = Math.min(Math.max(margin, contextMenuCoords.left), maxLeft)
    const top =
      dropDirection === 'up'
        ? Math.max(
            Math.min(viewportHeight - margin, height + margin),
            Math.min(contextMenuCoords.top, viewportHeight - margin)
          )
        : Math.max(
            margin,
            Math.min(
              contextMenuCoords.top,
              Math.max(margin, viewportHeight - height - margin)
            )
          )
    if (left !== contextMenuCoords.left || top !== contextMenuCoords.top) {
      setClampedCoords({ source: contextMenuCoords, top, left })
    }
  }, [contextMenuCoords, dropDirection, fileTreeReadOnly, viewportHeight])

  useEffect(() => {
    if (contextMenuCoords) {
      toggleButtonRef.current = document.querySelector(
        '.entity-menu-toggle'
      ) as HTMLButtonElement | null
    }
  }, [contextMenuCoords])

  useEffect(() => {
    if (contextMenuCoords && keyboardInputRef.current) {
      const firstDropdownMenuItem = document.querySelector(
        '#dropdown-file-tree-context-menu .dropdown-item:not([disabled])'
      ) as HTMLButtonElement | null

      if (firstDropdownMenuItem) {
        firstDropdownMenuItem.focus()
      }
    }
  }, [contextMenuCoords])

  function close() {
    if (!contextMenuCoords) return
    setContextMenuCoords(null)

    if (toggleButtonRef.current) {
      // A11y - Focus moves back to the trigger button when the context menu is dismissed
      toggleButtonRef.current.focus()
    }
  }

  function handleToggle(wantOpen: boolean) {
    if (!wantOpen) close()
  }

  function handleClose(event: React.KeyboardEvent<Element>) {
    if (event.key === 'Tab' || event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  const handleKeyDown = useCallback(() => {
    keyboardInputRef.current = true
  }, [])

  const handleMouseDown = useCallback(() => {
    keyboardInputRef.current = false
  }, [])

  const handleShiftContextMenu = useCallback(
    (event: MouseEvent) => {
      if (event.shiftKey) {
        setContextMenuCoords(null)
      }
    },
    [setContextMenuCoords]
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('contextmenu', handleShiftContextMenu)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('contextmenu', handleShiftContextMenu)
    }
  }, [handleKeyDown, handleMouseDown, handleShiftContextMenu])

  if (!contextMenuCoords || fileTreeReadOnly) return null

  const position =
    clampedCoords && clampedCoords.source === contextMenuCoords
      ? { top: clampedCoords.top, left: clampedCoords.left }
      : contextMenuCoords

  return ReactDOM.createPortal(
    <div ref={menuWrapperRef} style={position} className="context-menu">
      <OLDropdown
        show
        drop={dropDirection}
        onKeyDown={handleClose}
        onToggle={handleToggle}
      >
        <OLDropdownMenu
          className={classNames('dropdown-menu-sm-width', {
            // We have to manually add a class to handle upwards context menu styling
            // due to the way that this dropdown is positioned with absolute coordinates and
            // not relative to a toggle
            'context-menu-upwards': dropDirection === 'up',
          })}
          id="dropdown-file-tree-context-menu"
        >
          <FileTreeItemMenuItems />
        </OLDropdownMenu>
      </OLDropdown>
    </div>,
    document.body
  )
}

export default FileTreeContextMenu
