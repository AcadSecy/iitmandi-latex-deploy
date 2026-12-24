import {
  createContext,
  MutableRefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import FocusTrap from '../focus-trap'
import {
  Modal,
  ModalProps,
  ModalHeaderProps,
  ModalTitleProps,
  ModalFooterProps,
} from 'react-bootstrap'
import { ModalBodyProps } from 'react-bootstrap/ModalBody'
import type { Options as FocusTrapOptions } from 'focus-trap'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { useOutsideDialogOpen } from '@/shared/utils/outside-dialog'
import { focusEditorIfLost } from '@/shared/utils/focus-editor-if-lost'

type OLModalTitleContextValue = {
  registerTitle: (id: string) => () => void
}

const OLModalTitleContext = createContext<OLModalTitleContextValue | null>(null)

type OLModalProps = ModalProps & {
  size?: 'sm' | 'lg'
  onHide: () => void
  show?: boolean
  themed?: boolean
  className?: string
} & Pick<
    FocusTrapOptions,
    | 'escapeDeactivates'
    | 'clickOutsideDeactivates'
    | 'returnFocusOnDeactivate'
    | 'initialFocus'
  >

type OLModalHeaderProps = ModalHeaderProps & {
  closeButton?: boolean
}

// Goes away together with the dialog, after its closing animation
function FocusEditorAfterwards({
  openedFromFileTreeRef,
}: {
  openedFromFileTreeRef: MutableRefObject<boolean>
}) {
  useEffect(
    () => () => {
      if (openedFromFileTreeRef.current) {
        return
      }
      window.setTimeout(focusEditorIfLost)
    },
    [openedFromFileTreeRef]
  )
  return null
}

export function OLModal({
  children,
  show = false,
  onHide,
  returnFocusOnDeactivate = true, // Return focus to trigger element when modal closes
  escapeDeactivates = false, // Let React-Bootstrap Modal handle Escape key to avoid double Escape key handling
  clickOutsideDeactivates = true, // Allow focus trap to deactivate on outside click and let React-Bootstrap Modal handle it
  initialFocus,
  themed = false,
  className,
  backdropClassName,
  enforceFocus = true,
  keyboard = true,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ...props
}: OLModalProps) {
  // While a dialog from another site (the Google Picker) is drawn over this
  // one, let it keep the focus and the Escape key.
  const outsideDialogOpen = useOutsideDialogOpen()
  const [titleIds, setTitleIds] = useState<string[]>([])

  const registerTitle = useCallback((id: string) => {
    setTitleIds(prev => (prev.includes(id) ? prev : [...prev, id]))
    return () => {
      setTitleIds(prev => prev.filter(existing => existing !== id))
    }
  }, [])

  const titleContextValue = useMemo(() => ({ registerTitle }), [registerTitle])

  const resolvedAriaLabelledBy =
    ariaLabel || ariaLabelledBy ? ariaLabelledBy : titleIds[titleIds.length - 1]

  // Capture what opened this dialog before Modal/FocusTrap moves focus inside
  // (or the trigger is removed, e.g. after deleting a file in the file tree)
  const openedFromFileTreeRef = useRef(false)
  const wasShownRef = useRef(false)
  if (show && !wasShownRef.current && typeof document !== 'undefined') {
    openedFromFileTreeRef.current = Boolean(
      document.activeElement?.closest('.file-tree')
    )
  }
  wasShownRef.current = show

  return (
    <Modal
      show={show}
      onHide={onHide}
      enforceFocus={enforceFocus && !outsideDialogOpen}
      keyboard={keyboard && !outsideDialogOpen}
      aria-label={ariaLabel}
      aria-labelledby={resolvedAriaLabelledBy}
      className={classNames({ 'modal-themed': themed }, className)}
      backdropClassName={classNames(
        { 'modal-backdrop-themed': themed },
        backdropClassName
      )}
      {...props}
    >
      <FocusTrap
        active={show}
        paused={outsideDialogOpen}
        focusTrapOptions={{
          escapeDeactivates,
          clickOutsideDeactivates,
          returnFocusOnDeactivate,
          initialFocus,
        }}
      >
        <OLModalTitleContext.Provider value={titleContextValue}>
          {children}
        </OLModalTitleContext.Provider>
      </FocusTrap>
      <FocusEditorAfterwards openedFromFileTreeRef={openedFromFileTreeRef} />
    </Modal>
  )
}

export function OLModalHeader({
  children,
  closeButton = true,
  ...props
}: OLModalHeaderProps) {
  const { t } = useTranslation()
  return (
    <Modal.Header
      closeButton={closeButton}
      closeLabel={t('close_dialog')}
      {...props}
    >
      {children}
    </Modal.Header>
  )
}

export function OLModalTitle({ children, id, ...props }: ModalTitleProps) {
  const context = useContext(OLModalTitleContext)
  const generatedId = useId()
  const effectiveId = id ?? (context ? generatedId : undefined)
  const registerTitle = context?.registerTitle

  useLayoutEffect(() => {
    if (!effectiveId || !registerTitle) {
      return
    }
    return registerTitle(effectiveId)
  }, [effectiveId, registerTitle])

  return (
    <Modal.Title as="h2" id={effectiveId} {...props}>
      {children}
    </Modal.Title>
  )
}

export function OLModalBody({ children, ...props }: ModalBodyProps) {
  return <Modal.Body {...props}>{children}</Modal.Body>
}

export function OLModalFooter({ children, ...props }: ModalFooterProps) {
  return <Modal.Footer {...props}>{children}</Modal.Footer>
}
