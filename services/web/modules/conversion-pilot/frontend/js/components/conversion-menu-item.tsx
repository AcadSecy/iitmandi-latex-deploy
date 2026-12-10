import React from 'react'
import { useTranslation } from 'react-i18next'
import { OLDropdownItem } from '@/shared/components/ol/ol-dropdown-menu'

// In the New project menu, only when CONVERSION_PILOT_ENABLED=true
export default function ConversionMenuItem({
  onClick,
}: {
  onClick: (e: React.MouseEvent) => void
}) {
  const { t } = useTranslation()
  return (
    <OLDropdownItem onClick={onClick}>
      {t('conversion_pilot_menu_item')}
    </OLDropdownItem>
  )
}
