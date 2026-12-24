import OLButton from '@/shared/components/ol/ol-button'
import { useCodeMirrorViewContext } from '../codemirror-context'
import { useCallback } from 'react'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useTranslation } from 'react-i18next'
import { downloadFileContent } from '@/utils/download-file'

const DownloadFileButton = () => {
  const view = useCodeMirrorViewContext()
  const { openDocName } = useEditorOpenDocContext()
  const { t } = useTranslation()

  const downloadFile = useCallback(() => {
    const doc = view.state.doc.toString()
    downloadFileContent(doc, openDocName ?? 'document.txt')
  }, [view, openDocName])

  return (
    <OLButton
      className="download-file-button"
      variant="secondary"
      size="sm"
      leadingIcon="download"
      aria-label={t('download_file')}
      onClick={downloadFile}
    >
      <span className="download-file-button-label">{t('download_file')}</span>
    </OLButton>
  )
}

export default DownloadFileButton
