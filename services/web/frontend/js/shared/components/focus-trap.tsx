import { useRef } from 'react'
import {
  FocusTrap as FocusTrapReact,
  FocusTrapProps as FocusTrapReactProps,
} from 'focus-trap-react'

export type FocusTrapProps = {
  active: FocusTrapReactProps['active']
  paused?: FocusTrapReactProps['paused']
  children: React.ReactNode
  focusTrapOptions?: FocusTrapReactProps['focusTrapOptions']
}

export default function FocusTrap({
  active,
  paused,
  focusTrapOptions,
  children,
}: FocusTrapProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  return (
    <FocusTrapReact
      active={active}
      paused={paused}
      focusTrapOptions={{
        ...focusTrapOptions,
        fallbackFocus: () => containerRef.current as HTMLElement,
      }}
    >
      <div ref={containerRef} className="focus-trap-container" tabIndex={-1}>
        {children}
      </div>
    </FocusTrapReact>
  )
}
