import OLButton from '@/shared/components/ol/ol-button'
import { useCodeMirrorViewContext } from '../codemirror-context'
import { useCallback } from 'react'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useProjectAccessLost } from '@/features/ide-react/hooks/use-project-access-lost'
import { useTranslation } from 'react-i18next'
import { downloadFileContent } from '@/utils/download-file'

const DownloadFileButton = () => {
  const view = useCodeMirrorViewContext()
  const { openDocName } = useEditorOpenDocContext()
  const accessLost = useProjectAccessLost()
  const { t } = useTranslation()

  const downloadFile = useCallback(() => {
    if (accessLost) return
    const doc = view.state.doc.toString()
    downloadFileContent(doc, openDocName ?? 'document.txt')
  }, [accessLost, view, openDocName])

  if (accessLost) {
    return null
  }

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
