import { useTranslation } from 'react-i18next'
import {
  OLDropdownDivider,
  OLDropdownHeader,
  OLDropdownItem,
} from '@/shared/components/ol/ol-dropdown-menu'
import { PAGE_IMAGE_DPI_OPTIONS } from '../util/pdf-page-image'

// The event key of these items, which the dropdown's onSelect handler ignores
export const SAVE_PAGE_IMAGE_EVENT_KEY = 'save-page-image'

type PdfSavePageImageItemsProps = {
  savePageImage: (dpi: number) => void
}

// "Save page as image" entries for a dropdown menu, one per resolution
export default function PdfSavePageImageItems({
  savePageImage,
}: PdfSavePageImageItemsProps) {
  const { t } = useTranslation()

  return (
    <>
      <OLDropdownDivider />
      <OLDropdownHeader aria-hidden="true">
        {t('save_page_as_image')}
      </OLDropdownHeader>
      {PAGE_IMAGE_DPI_OPTIONS.map(dpi => (
        <li role="none" key={dpi}>
          <OLDropdownItem
            as="button"
            eventKey={SAVE_PAGE_IMAGE_EVENT_KEY}
            aria-label={t('save_page_as_image_at_x_dpi', { dpi })}
            onClick={() => savePageImage(dpi)}
          >
            {t('x_dpi', { dpi })}
          </OLDropdownItem>
        </li>
      ))}
    </>
  )
}
