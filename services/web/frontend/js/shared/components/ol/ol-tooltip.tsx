import {
  cloneElement,
  useEffect,
  forwardRef,
  useState,
  useCallback,
  useRef,
} from 'react'
import {
  OverlayTrigger,
  OverlayTriggerProps,
  Tooltip as BSTooltip,
  TooltipProps as BSTooltipProps,
} from 'react-bootstrap'
import { callFnsInSequence } from '@/utils/functions'

const DEFAULT_DELAY_SHOW = 300
// Slightly lower value avoids flickering when an adjacent tooltip is shown before the previous one hides
const DEFAULT_DELAY_HIDE = 290

type OverlayProps = Omit<OverlayTriggerProps, 'overlay' | 'children'>

const UpdatingTooltip = forwardRef<HTMLDivElement, BSTooltipProps>(
  ({ popper, children, show: _, ...props }, ref) => {
    useEffect(() => {
      popper?.scheduleUpdate?.()
    }, [children, popper])

    return (
      <BSTooltip ref={ref} {...props}>
        {children}
      </BSTooltip>
    )
  }
)
UpdatingTooltip.displayName = 'UpdatingTooltip'

export type OLTooltipProps = {
  description: React.ReactNode
  id: string
  overlayProps?: OverlayProps
  tooltipProps?: BSTooltipProps
  hidden?: boolean
  children: React.ReactElement
}

function OLTooltip({
  id,
  description,
  children,
  tooltipProps,
  overlayProps,
  hidden,
}: OLTooltipProps) {
  const [show, setShow] = useState(false)

  // Once the button is pressed the tooltip stays away, also when a dialog that
  // it opened gives the focus back, until the pointer or the Tab key returns.
  const dismissedRef = useRef(false)

  const handleToggle = useCallback((nextShow: boolean) => {
    if (!nextShow || !dismissedRef.current) {
      setShow(nextShow)
    }
  }, [])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        dismissedRef.current = false
      } else if (e.key === 'Escape') {
        if (overlayProps?.trigger !== 'click') {
          dismissedRef.current = true
        }
        if (show) {
          setShow(false)
          e.stopPropagation()
        }
      }
    },
    [show, overlayProps?.trigger]
  )

  useEffect(() => {
    if (hidden) {
      setShow(false)
    }
  }, [hidden])

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [handleKeyDown])

  const hideTooltip = (e: React.MouseEvent) => {
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.blur()
    }
    dismissedRef.current = true
    setShow(false)
  }

  const handleMouseEnter = () => {
    dismissedRef.current = false
  }

  const delay = overlayProps?.delay
  let delayShow = DEFAULT_DELAY_SHOW
  let delayHide = DEFAULT_DELAY_HIDE
  if (delay !== undefined) {
    delayShow = typeof delay === 'number' ? delay : delay.show
    delayHide = typeof delay === 'number' ? Math.max(delay - 10, 0) : delay.hide
  }

  return (
    <OverlayTrigger
      overlay={
        <UpdatingTooltip
          id={`${id}-tooltip`}
          {...tooltipProps}
          style={{ display: hidden ? 'none' : 'block' }}
        >
          {description}
        </UpdatingTooltip>
      }
      {...overlayProps}
      delay={{ show: delayShow, hide: delayHide }}
      placement={overlayProps?.placement || 'top'}
      show={hidden ? false : show}
      onToggle={hidden ? undefined : handleToggle}
    >
      {overlayProps?.trigger === 'click'
        ? children
        : cloneElement(children, {
            onClick: callFnsInSequence(children.props.onClick, hideTooltip),
            onMouseEnter: callFnsInSequence(
              children.props.onMouseEnter,
              handleMouseEnter
            ),
          })}
    </OverlayTrigger>
  )
}

export default OLTooltip
