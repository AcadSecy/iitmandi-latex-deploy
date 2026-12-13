import React, { useEffect } from 'react'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import { FormCheck } from 'react-bootstrap'

import OutlineRoot from './outline-root'
import withErrorBoundary from '../../../infrastructure/error-boundary'
import { OutlineToggleButton } from '@/features/outline/components/outline-toggle-button'
import { OutlineItemData } from '@/features/ide-react/types/outline'

const OutlinePane = React.memo<{
  isTexFile: boolean
  outline: OutlineItemData[]
  jumpToLine(line: number): void
  onToggle(value: boolean): void
  eventTracking: any
  highlightedLine?: number
  show: boolean
  isPartial?: boolean
  expanded?: boolean
  toggleExpanded: () => void
  wholeDocument?: boolean
  onWholeDocumentChange?: (value: boolean) => void
}>(function OutlinePane({
  isTexFile,
  outline,
  jumpToLine,
  onToggle,
  highlightedLine,
  isPartial = false,
  expanded,
  toggleExpanded,
  wholeDocument = false,
  onWholeDocumentChange,
}) {
  const { t } = useTranslation()
  const isOpen = Boolean(isTexFile && expanded)

  useEffect(() => {
    onToggle(isOpen)
  }, [isOpen, onToggle])

  const headerClasses = classNames('outline-pane', {
    'outline-pane-disabled': !isTexFile,
  })

  return (
    <div className={headerClasses}>
      <div className="outline-header">
        <OutlineToggleButton
          toggleExpanded={toggleExpanded}
          expanded={expanded}
          isOpen={isOpen}
          isPartial={isPartial}
          isTexFile={isTexFile}
        />
      </div>
      {isOpen && (
        <div className="outline-body">
          {onWholeDocumentChange && (
            <FormCheck
              type="switch"
              id="outline-whole-document"
              className="outline-whole-document-switch"
              label={t('whole_document')}
              checked={wholeDocument}
              onChange={event => onWholeDocumentChange(event.target.checked)}
            />
          )}
          <OutlineRoot
            outline={outline}
            jumpToLine={jumpToLine}
            highlightedLine={highlightedLine}
          />
        </div>
      )}
    </div>
  )
})

export default withErrorBoundary(OutlinePane)
