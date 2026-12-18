import { FC, memo, useCallback } from 'react'
import OutlinePane from '@/features/outline/components/outline-pane'
import { useOutlineContext } from '@/features/ide-react/context/outline-context'
import useNestedOutline from '../hooks/use-nested-outline'

export const OutlineContainer: FC = memo(() => {
  const {
    highlightedLine,
    canShowOutline,
    jumpToLine,
    outlineExpanded,
    toggleOutlineExpanded,
    wholeDocument,
    setWholeDocument,
    wholeDocumentOutline,
    wholeDocumentHighlightedLine,
    jumpToWholeDocumentHeading,
  } = useOutlineContext()

  const handleToggle = useCallback((isOpen: boolean) => {
    window.dispatchEvent(new CustomEvent('outline-toggled', { detail: isOpen }))
  }, [])

  const fileOutline = useNestedOutline()
  const wholeDocumentNestedOutline = useNestedOutline(true)

  // the file's outline is shown until the whole document has been read
  const showWholeDocument = wholeDocument && wholeDocumentOutline !== undefined
  const outline = showWholeDocument ? wholeDocumentNestedOutline : fileOutline

  return (
    <div className="outline-container">
      <OutlinePane
        outline={outline.items}
        onToggle={handleToggle}
        isTexFile={canShowOutline}
        jumpToLine={showWholeDocument ? jumpToWholeDocumentHeading : jumpToLine}
        highlightedLine={
          showWholeDocument ? wholeDocumentHighlightedLine : highlightedLine
        }
        isPartial={outline.partial}
        expanded={outlineExpanded}
        toggleExpanded={toggleOutlineExpanded}
        wholeDocument={wholeDocument}
        onWholeDocumentChange={setWholeDocument}
      />
    </div>
  )
})
OutlineContainer.displayName = 'OutlineContainer'
