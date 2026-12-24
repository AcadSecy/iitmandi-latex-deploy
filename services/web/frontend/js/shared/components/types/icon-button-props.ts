import type { KeyboardEventHandler, PointerEventHandler } from 'react'
import { AvailableUnfilledIcon } from '@/shared/components/material-icon'
import { ButtonProps } from './button-props'

type BaseIconButtonProps = ButtonProps & {
  accessibilityLabel?: string
  type?: 'button' | 'submit' | 'reset'
  // a button that things are dragged by
  onPointerDown?: PointerEventHandler<HTMLButtonElement>
  onPointerMove?: PointerEventHandler<HTMLButtonElement>
  onPointerUp?: PointerEventHandler<HTMLButtonElement>
  onPointerCancel?: PointerEventHandler<HTMLButtonElement>
  onLostPointerCapture?: PointerEventHandler<HTMLButtonElement>
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>
}

type FilledIconButtonProps = BaseIconButtonProps & {
  icon: string
  unfilled?: false
}

type UnfilledIconButtonProps = BaseIconButtonProps & {
  icon: AvailableUnfilledIcon
  unfilled: true
}

export type IconButtonProps = FilledIconButtonProps | UnfilledIconButtonProps
