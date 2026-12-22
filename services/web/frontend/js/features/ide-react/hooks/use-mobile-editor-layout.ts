import { useEffect, useRef, useState } from 'react'
import { MobilePane, useLayoutContext } from '@/shared/context/layout-context'
import { PHONE_LAYOUT_QUERY } from '@/utils/phone-layout'

export type { MobilePane } from '@/shared/context/layout-context'

export function useMobileEditorLayout() {
  const { mobilePane, setMobilePane } = useLayoutContext()
  const lastPane = useRef<MobilePane>('code')
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia(PHONE_LAYOUT_QUERY).matches
  )

  useEffect(() => {
    const query = window.matchMedia(PHONE_LAYOUT_QUERY)
    const onChange = () => setIsMobile(query.matches)
    onChange()
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (isMobile && mobilePane === null) {
      setMobilePane(lastPane.current)
    } else if (isMobile && mobilePane !== null) {
      lastPane.current = mobilePane
    } else if (!isMobile && mobilePane !== null) {
      setMobilePane(null)
    }
  }, [isMobile, mobilePane, setMobilePane])

  return {
    pane: mobilePane ?? lastPane.current,
    setPane: setMobilePane,
    isMobile,
  }
}
