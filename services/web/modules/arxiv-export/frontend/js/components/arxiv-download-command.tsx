import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useArxivDownload } from '../hooks/use-arxiv-download'

// Offers the download in the command palette, and in the File menu where
// its Download group lists 'download-for-arxiv'.
function ArxivDownloadCommand() {
  const { t } = useTranslation()
  const downloadForArxiv = useArxivDownload()

  useCommandProvider(
    () => [
      {
        id: 'download-for-arxiv',
        label: t('download_for_arxiv'),
        handler: () => downloadForArxiv(),
      },
    ],
    [t, downloadForArxiv]
  )

  return null
}

export default ArxivDownloadCommand
