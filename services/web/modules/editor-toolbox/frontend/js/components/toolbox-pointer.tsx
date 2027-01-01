import { forwardRef, RefObject, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLOverlay from '@/shared/components/ol/ol-overlay'
import OLPopover from '@/shared/components/ol/ol-popover'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { remember, useToolboxMemory } from '../memory'
import { TOOLBOX_TAB } from '../toolbox-tab'
import '../../stylesheets/toolbox.scss'

/** Leaves people time to look at their project first */
export const POINT_AFTER = 8000
export const POINT_FOR = 20000

// Says once that there is a toolbox, beside its tab in the rail. It takes no
// focus and goes away by itself, so nobody has to do anything about it.
const ToolboxPointer = forwardRef<HTMLButtonElement>((_props, ref) => {
  const { t } = useTranslation()
  const { openTab } = useRailContext()
  const { view, mobilePane } = useLayoutContext()
  const { opened, pointed } = useToolboxMemory()
  const [show, setShow] = useState(false)
  const [resting, setResting] = useState(false)
  const tab = ref as RefObject<HTMLButtonElement>
  const possible = !opened && mobilePane === null && view !== 'history'

  useEffect(() => {
    if (!possible || pointed) return
    const timer = window.setInterval(() => {
      // not while the tab is out of sight or a dialog is open
      if (!tab.current?.offsetParent || document.querySelector('.modal.show')) {
        return
      }
      setShow(true)
      remember({ pointed: true })
    }, POINT_AFTER)
    return () => window.clearInterval(timer)
  }, [possible, pointed, tab])

  const hide = useCallback(() => setShow(false), [])

  useEffect(() => {
    if (!show || resting) return
    const timer = window.setTimeout(hide, POINT_FOR)
    return () => window.clearTimeout(timer)
  }, [show, resting, hide])

  useEffect(() => {
    if (!show) return
    // a dialog would open behind it
    const timer = window.setInterval(() => {
      if (document.querySelector('.modal.show')) hide()
    }, 200)
    return () => window.clearInterval(timer)
  }, [show, hide])

  if (!show || !possible) return null

  return (
    <OLOverlay show target={tab.current} placement="right" onHide={hide}>
      <OLPopover
        id="toolbox-pointer"
        className="toolbox-pointer"
        role="status"
        onMouseEnter={() => setResting(true)}
        onMouseLeave={() => setResting(false)}
        onFocus={() => setResting(true)}
        onBlur={() => setResting(false)}
      >
        <div className="toolbox-pointer-title">
          <strong>{t('toolbox_pointer_title')}</strong>
          <button
            type="button"
            className="toolbox-pointer-close"
            aria-label={t('close')}
            onClick={hide}
          >
            <X aria-hidden size={16} />
          </button>
        </div>
        <p>{t('toolbox_pointer_text')}</p>
        <OLButton
          size="sm"
          variant="primary"
          onClick={() => {
            hide()
            openTab(TOOLBOX_TAB)
          }}
        >
          {t('toolbox_pointer_open')}
        </OLButton>
      </OLPopover>
    </OLOverlay>
  )
})
ToolboxPointer.displayName = 'ToolboxPointer'

export default ToolboxPointer
