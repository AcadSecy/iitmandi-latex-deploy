import {
  MouseEvent,
  PropsWithChildren,
  ReactNode,
  useCallback,
  useContext,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLDropdown,
  OLDropdownMenu,
  OLDropdownToggle,
} from '@/shared/components/ol/ol-dropdown-menu'
import MaterialIcon from '@/shared/components/material-icon'
import { NestableDropdownContext } from '@/shared/context/nestable-dropdown-context'

export const fitViewportHeightModifier = {
  name: 'fitViewportHeight',
  enabled: true,
  phase: 'beforeWrite' as const,
  requires: ['computeStyles', 'popperOffsets'],
  effect({ instance }: { instance: { update: () => unknown } }) {
    const vv = window.visualViewport
    if (!vv?.addEventListener) return undefined
    const update = () => {
      instance.update()
    }
    vv.addEventListener('resize', update, { passive: true })
    vv.addEventListener('scroll', update, { passive: true })
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  },
  fn({ state }: { state: any }) {
    const vv = window.visualViewport
    const viewportHeight =
      vv && Number.isFinite(vv.height) && vv.height > 0
        ? vv.height
        : window.innerHeight
    const viewportTop = vv && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0
    const viewportBottom = viewportTop + viewportHeight
    const isTopPlacement = state.placement?.startsWith('top')
    // Prefer viewport coordinates so overlays portaled inside a lower
    // container (such as the editor view) are not measured against that box.
    const refRect = state.elements?.reference?.getBoundingClientRect?.()
    const refTop = refRect ? refRect.top : state.rects.reference.y
    const refBottom = refRect
      ? refRect.bottom
      : state.rects.reference.y + state.rects.reference.height
    const rawMenuTop =
      state.modifiersData.popperOffsets?.y ??
      state.rects.reference.y + state.rects.reference.height
    const offsetDelta =
      rawMenuTop - (state.rects.reference.y + state.rects.reference.height)
    const menuTop = refRect ? refBottom + offsetDelta : rawMenuTop
    const available = isTopPlacement
      ? refTop - viewportTop - 8
      : viewportBottom - menuTop - 8
    const maxHeight = Math.max(
      0,
      Math.floor(Math.min(available, viewportHeight - 16))
    )
    if (state.styles.popper) {
      state.styles.popper.maxHeight = `${maxHeight}px`
    }
  },
}

const popperConfig = { modifiers: [fitViewportHeightModifier] }

export default function MobileToolbarActions({
  mobile,
  children,
  commands,
  onCommand,
  projectActions = false,
}: PropsWithChildren<{
  mobile: boolean
  commands?: ReactNode
  onCommand?: () => void
  projectActions?: boolean
}>) {
  const { t } = useTranslation()
  const menuBar = useContext(NestableDropdownContext)
  const [open, setOpen] = useState(false)

  // The menu stays open for a tap in the project name and its own menu below,
  // but a command is done once it is chosen, and the menu covers the text.
  const closeAfterCommand = useCallback(
    (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const item = event.target.closest('.dropdown-item')
      if (
        item &&
        event.currentTarget.contains(item) &&
        !(item instanceof HTMLButtonElement && item.disabled) &&
        item.getAttribute('aria-disabled') !== 'true'
      ) {
        setOpen(false)
        onCommand?.()
      }
    },
    [onCommand]
  )

  const closeAfterChildAction = useCallback((event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    const item = event.target.closest('.dropdown-item')
    if (
      item &&
      event.currentTarget.contains(item) &&
      !item.matches(
        '.dropdown-toggle, [aria-controls], [data-keep-menu-open]'
      ) &&
      !(item instanceof HTMLButtonElement && item.disabled) &&
      item.getAttribute('aria-disabled') !== 'true'
    ) {
      setOpen(false)
    }
  }, [])

  if (!mobile) return <>{children}</>
  return (
    <OLDropdown
      align="end"
      autoClose="outside"
      className={
        projectActions
          ? 'mobile-toolbar-actions mobile-project-actions'
          : 'mobile-toolbar-actions'
      }
      show={open}
      onToggle={open => {
        if (open) menuBar?.setSelected(null)
        setOpen(open)
      }}
    >
      <OLDropdownToggle
        id={
          projectActions ? 'mobile-project-actions' : 'mobile-toolbar-actions'
        }
        aria-label={t(projectActions ? 'project_actions' : 'more_options')}
        className="ide-redesign-toolbar-button-subdued mobile-toolbar-actions-toggle"
      >
        <MaterialIcon type={projectActions ? 'more_horiz' : 'expand_more'} />
      </OLDropdownToggle>
      <OLDropdownMenu
        className="mobile-toolbar-actions-menu"
        popperConfig={popperConfig}
        renderOnMount
      >
        {commands && (
          <li role="none" className="mobile-toolbar-command-sections-item">
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
            <ul
              role="group"
              className="mobile-toolbar-command-sections"
              onClick={closeAfterCommand}
            >
              {commands}
            </ul>
          </li>
        )}
        {children && (
          /* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */
          <li
            role="none"
            className="mobile-toolbar-actions-content"
            onClick={closeAfterChildAction}
          >
            {children}
          </li>
        )}
      </OLDropdownMenu>
    </OLDropdown>
  )
}
