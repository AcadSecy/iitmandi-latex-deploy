import { useTranslation } from 'react-i18next'
import {
  OLDropdownDivider,
  OLDropdownItem,
} from '@/shared/components/ol/ol-dropdown-menu'
import {
  PdfSpreadMode,
  usePdfSpreadModeContext,
} from '../hooks/use-pdf-spread-mode'

const eventKeys: Record<PdfSpreadMode, string> = {
  single: 'spread-single',
  'two-pages': 'spread-two-pages',
}

// The items below handle their own clicks; the menu they sit in should not
// treat their event keys as zoom values.
export function isSpreadModeEventKey(eventKey: unknown) {
  return Object.values(eventKeys).some(key => key === eventKey)
}

// Choice between single pages and facing pages, for the PDF view menu
export default function PdfSpreadModeMenuItems() {
  const { t } = useTranslation()
  const context = usePdfSpreadModeContext()

  if (!context) {
    return null
  }

  const { spreadMode, setSpreadMode } = context

  const options: { value: PdfSpreadMode; label: string }[] = [
    { value: 'single', label: t('pdf_single_page') },
    { value: 'two-pages', label: t('pdf_two_pages') },
  ]

  return (
    <>
      <OLDropdownDivider />
      {options.map(({ value, label }) => {
        const active = spreadMode === value

        return (
          <li role="none" key={value}>
            <OLDropdownItem
              as="button"
              role="menuitemradio"
              aria-checked={active}
              active={active}
              eventKey={eventKeys[value]}
              trailingIcon={active ? 'check' : null}
              onClick={() => setSpreadMode(value)}
            >
              {label}
            </OLDropdownItem>
          </li>
        )
      })}
    </>
  )
}
