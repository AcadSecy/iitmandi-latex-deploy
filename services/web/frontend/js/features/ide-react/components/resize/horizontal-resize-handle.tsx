import {
  PanelResizeHandle,
  PanelResizeHandleProps,
} from 'react-resizable-panels'
import { Children, FC, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'

type HorizontalResizeHandleOwnProps = {
  resizable?: boolean
  onDoubleClick?: () => void
}

export const HorizontalResizeHandle: FC<
  React.PropsWithChildren<
    HorizontalResizeHandleOwnProps & PanelResizeHandleProps
  >
> = ({ children, className, resizable = true, onDoubleClick, ...props }) => {
  const { t } = useTranslation()
  const [isDragging, setIsDragging] = useState(false)

  function handleDragging(isDraggingParam: boolean) {
    if (isDragging || resizable) {
      setIsDragging(isDraggingParam)
    }
  }

  // Only call onDragging prop when the pointer moves after starting a drag
  useEffect(() => {
    if (isDragging) {
      const handlePointerMove = () => {
        props.onDragging?.(true)
      }

      document.addEventListener('pointermove', handlePointerMove)
      return () => {
        document.removeEventListener('pointermove', handlePointerMove)
      }
    } else {
      props.onDragging?.(false)
    }
  }, [isDragging, props])

  const hasChildren = Children.toArray(children).length > 0

  const handle = (
    <PanelResizeHandle
      disabled={!resizable && !isDragging}
      className={hasChildren ? undefined : className}
      {...props}
      onDragging={handleDragging}
    >
      <div
        className={classNames('horizontal-resize-handle', {
          'horizontal-resize-handle-enabled': resizable,
        })}
        title={t('resize')}
        onDoubleClick={() => onDoubleClick?.()}
      />
    </PanelResizeHandle>
  )

  if (!hasChildren) {
    return handle
  }

  // Keep interactive controls (togglers, SyncTeX buttons) as siblings of the
  // role="separator" handle so controls are not nested inside it.
  return (
    <div className={classNames('horizontal-resize-handle-wrapper', className)}>
      {handle}
      {children}
    </div>
  )
}
