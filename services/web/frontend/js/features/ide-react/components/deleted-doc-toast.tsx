import { useTranslation } from 'react-i18next'
import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'

const DELETED_DOC_TOAST_KEY = 'file-tree:deleted-open-doc'

const DeletedDocToast = ({ fileName }: { fileName: string }) => {
  const { t } = useTranslation()
  return (
    <span style={{ overflowWrap: 'anywhere' }}>
      {t('open_file_deleted_notice', { fileName })}
    </span>
  )
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: DELETED_DOC_TOAST_KEY,
    generator: ({ fileName }: { fileName?: string }) => ({
      content: <DeletedDocToast fileName={fileName ?? ''} />,
      type: 'warning',
      autoHide: true,
      delay: 6000,
      isDismissible: true,
    }),
  },
]

export default generators

export const showDeletedDocToast = (fileName: string) => {
  if (!fileName) {
    return
  }
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', {
      detail: {
        key: DELETED_DOC_TOAST_KEY,
        fileName,
      },
    })
  )
}
