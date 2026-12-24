import React from 'react'
import { useTranslation } from 'react-i18next'
import { OLDropdownItem } from '@/shared/components/ol/ol-dropdown-menu'

// In the New project menu: PDF to LaTeX only when CONVERSION_PILOT_ENABLED=true,
// PDF to Word only when PDF_TO_WORD_ENABLED=true
export default function ConversionMenuItem({
  onClick,
  target = 'latex',
}: {
  target?: 'latex' | 'word'
  onClick: (e: React.MouseEvent) => void
}) {
  const { t } = useTranslation()
  return (
    <OLDropdownItem onClick={onClick}>
      {target === 'word'
        ? t('pdf_to_word_menu_item')
        : t('conversion_pilot_menu_item')}
    </OLDropdownItem>
  )
}
