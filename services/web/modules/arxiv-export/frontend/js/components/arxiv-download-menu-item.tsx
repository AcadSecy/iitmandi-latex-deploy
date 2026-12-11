import { useTranslation } from 'react-i18next'
import {
  OLDropdownDivider,
  OLDropdownItem,
} from '@/shared/components/ol/ol-dropdown-menu'
import { useArxivDownload } from '../hooks/use-arxiv-download'

// "Download for arXiv" in the recompile menu, beside the compile it uses
function ArxivDownloadMenuItem() {
  const { t } = useTranslation()
  const downloadForArxiv = useArxivDownload()

  return (
    <>
      <OLDropdownDivider />
      <li role="none">
        <OLDropdownItem as="button" onClick={downloadForArxiv}>
          {t('download_for_arxiv')}
        </OLDropdownItem>
      </li>
    </>
  )
}

export default ArxivDownloadMenuItem
