import {
  createContext,
  Dispatch,
  FC,
  SetStateAction,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'
import useEventListener from '@/shared/hooks/use-event-listener'
import { isValidTeXFile } from '@/main/is-valid-tex-file'
import localStorage from '@/infrastructure/local-storage'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreeOpenContext } from './file-tree-open-context'
import { useEditorAnalytics } from '@/shared/hooks/use-editor-analytics'
import { useEditorManagerContext } from './editor-manager-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import useWholeDocumentOutline from '@/features/outline/hooks/use-whole-document-outline'

export type PartialFlatOutline = {
  level: number
  title: string
  line: number
}[]

export type FlatOutlineState =
  | {
      items: PartialFlatOutline
      partial: boolean
    }
  | undefined

const OutlineContext = createContext<
  | {
      flatOutline: FlatOutlineState
      setFlatOutline: Dispatch<SetStateAction<FlatOutlineState>>
      highlightedLine: number
      jumpToLine: (lineNumber: number, syncToPdf: boolean) => void
      canShowOutline: boolean
      outlineExpanded: boolean
      toggleOutlineExpanded: () => void
      expandOutline: () => void
      collapseOutline: () => void
      wholeDocument: boolean
      setWholeDocument: (value: boolean) => void
      // the headings of the main document and its included files, numbered
      // in order in place of their line numbers
      wholeDocumentOutline: FlatOutlineState
      wholeDocumentHighlightedLine: number
      jumpToWholeDocumentHeading: (number: number, syncToPdf: boolean) => void
    }
  | undefined
>(undefined)

export const OutlineProvider: FC<React.PropsWithChildren> = ({ children }) => {
  const [flatOutline, setFlatOutline] = useState<FlatOutlineState>(undefined)
  const [currentlyHighlightedLine, setCurrentlyHighlightedLine] =
    useState<number>(-1)
  const [binaryFileOpened, setBinaryFileOpened] = useState<boolean>(false)
  const [ignoreNextCursorUpdate, setIgnoreNextCursorUpdate] =
    useState<boolean>(false)
  const [ignoreNextScroll, setIgnoreNextScroll] = useState<boolean>(false)
  const { sendEvent } = useEditorAnalytics()

  useEventListener(
    'file-view:file-opened',
    useCallback(() => {
      setBinaryFileOpened(true)
    }, [])
  )

  useEventListener(
    'scroll:editor:update',
    useCallback(
      (evt: CustomEvent) => {
        if (ignoreNextScroll) {
          setIgnoreNextScroll(false)
          return
        }
        setCurrentlyHighlightedLine(evt.detail + 1)
      },
      [ignoreNextScroll]
    )
  )

  useEventListener(
    'cursor:editor:update',
    useCallback(
      (evt: CustomEvent) => {
        if (ignoreNextCursorUpdate) {
          setIgnoreNextCursorUpdate(false)
          return
        }
        setCurrentlyHighlightedLine(evt.detail.row + 1)
      },
      [ignoreNextCursorUpdate]
    )
  )

  useEventListener(
    'doc:after-opened',
    useCallback((evt: CustomEvent) => {
      if (evt.detail.isNewDoc) {
        setIgnoreNextCursorUpdate(true)
      }
      setBinaryFileOpened(false)
      setIgnoreNextScroll(true)
    }, [])
  )

  const jumpToLine = useCallback(
    (lineNumber: number, syncToPdf: boolean) => {
      setIgnoreNextScroll(true)
      window.dispatchEvent(
        new CustomEvent('editor:gotoLine', {
          detail: {
            gotoLine: lineNumber,
            gotoColumn: 0,
            syncToPdf,
          },
        })
      )
      sendEvent('outline-jump-to-line')
    },
    [sendEvent]
  )

  const highlightedLine = useMemo(
    () =>
      closestSectionLineNumber(flatOutline?.items, currentlyHighlightedLine),
    [flatOutline, currentlyHighlightedLine]
  )

  const { openDocName, currentDocumentId } = useEditorOpenDocContext()
  const isTexFile = useMemo(
    () => (openDocName ? isValidTeXFile(openDocName) : false),
    [openDocName]
  )

  const { selectedEntityCount } = useFileTreeOpenContext()
  const hasSingleEntityOpen = selectedEntityCount === 1

  const { projectId } = useProjectContext()
  const storageKey = `file_outline.expanded.${projectId}`

  const [outlineExpanded, setOutlineExpanded] = useState(
    () => localStorage.getItem(storageKey) !== false
  )

  const canShowOutline = hasSingleEntityOpen && isTexFile && !binaryFileOpened

  // The whole document outline is off unless switched on for the project
  const wholeDocumentStorageKey = `file_outline.whole_document.${projectId}`
  const [wholeDocument, setWholeDocumentState] = useState<boolean>(
    () => localStorage.getItem(wholeDocumentStorageKey) === true
  )
  const setWholeDocument = useCallback(
    (value: boolean) => {
      localStorage.setItem(wholeDocumentStorageKey, value)
      setWholeDocumentState(value)
    },
    [wholeDocumentStorageKey]
  )

  const wholeDocumentItems = useWholeDocumentOutline(
    wholeDocument && outlineExpanded && canShowOutline
  )

  // Each heading gets its position in the list as its "line", so that the
  // outline components can tell headings in different files apart
  const wholeDocumentOutline = useMemo<FlatOutlineState>(
    () =>
      wholeDocumentItems && {
        items: wholeDocumentItems.map((item, index) => ({
          level: item.level,
          title: item.title,
          line: index + 1,
        })),
        partial: false,
      },
    [wholeDocumentItems]
  )

  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const currentPath = useMemo(
    () => (currentDocumentId ? pathInFolder(currentDocumentId) : null),
    [currentDocumentId, pathInFolder]
  )

  // the last heading above the cursor in the open file
  const wholeDocumentHighlightedLine = useMemo(() => {
    let highlighted = -1
    wholeDocumentItems?.forEach((item, index) => {
      if (item.path === currentPath && item.line <= currentlyHighlightedLine) {
        highlighted = index + 1
      }
    })
    return highlighted
  }, [wholeDocumentItems, currentPath, currentlyHighlightedLine])

  const { openDocWithId } = useEditorManagerContext()
  const jumpToWholeDocumentHeading = useCallback(
    (number: number, syncToPdf: boolean) => {
      const item = wholeDocumentItems?.[number - 1]
      if (!item) {
        return
      }
      if (item.path === currentPath) {
        jumpToLine(item.line, syncToPdf)
      } else {
        const result = findEntityByPath(item.path)
        if (result?.type === 'doc') {
          openDocWithId(result.entity._id, {
            gotoLine: item.line,
            gotoColumn: 0,
            syncToPdf,
          })
          sendEvent('outline-jump-to-line')
        }
      }
    },
    [
      wholeDocumentItems,
      currentPath,
      jumpToLine,
      findEntityByPath,
      openDocWithId,
      sendEvent,
    ]
  )

  const expandOutline = useCallback(() => {
    if (canShowOutline) {
      localStorage.setItem(storageKey, true)
      sendEvent('outline-expand')
      setOutlineExpanded(true)
    }
  }, [canShowOutline, storageKey, sendEvent])

  const collapseOutline = useCallback(() => {
    if (canShowOutline) {
      localStorage.setItem(storageKey, false)
      sendEvent('outline-collapse')
      setOutlineExpanded(false)
    }
  }, [canShowOutline, storageKey, sendEvent])

  const toggleOutlineExpanded = useCallback(() => {
    if (outlineExpanded) {
      collapseOutline()
    } else {
      expandOutline()
    }
  }, [collapseOutline, expandOutline, outlineExpanded])

  const value = useMemo(
    () => ({
      flatOutline,
      setFlatOutline,
      highlightedLine,
      jumpToLine,
      canShowOutline,
      outlineExpanded,
      toggleOutlineExpanded,
      expandOutline,
      collapseOutline,
      wholeDocument,
      setWholeDocument,
      wholeDocumentOutline,
      wholeDocumentHighlightedLine,
      jumpToWholeDocumentHeading,
    }),
    [
      flatOutline,
      highlightedLine,
      jumpToLine,
      canShowOutline,
      outlineExpanded,
      toggleOutlineExpanded,
      expandOutline,
      collapseOutline,
      wholeDocument,
      setWholeDocument,
      wholeDocumentOutline,
      wholeDocumentHighlightedLine,
      jumpToWholeDocumentHeading,
    ]
  )

  return (
    <OutlineContext.Provider value={value}>{children}</OutlineContext.Provider>
  )
}

export const useOutlineContext = () => {
  const context = useContext(OutlineContext)

  if (!context) {
    throw new Error(
      'useOutlineProvider is only available inside OutlineProvider'
    )
  }

  return context
}

const closestSectionLineNumber = (
  outline: { line: number }[] | undefined,
  lineNumber: number
): number => {
  if (!outline) {
    return -1
  }
  let highestLine = -1
  for (const section of outline) {
    if (section.line > lineNumber) {
      return highestLine
    }
    highestLine = section.line
  }
  return highestLine
}
