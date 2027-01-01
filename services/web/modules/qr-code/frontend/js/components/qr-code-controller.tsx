import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import { fromSelection, QR_NEEDS } from '../qr-code'

const QrCodeModal = lazy(() => retryImport(() => import('./qr-code-modal')))

// Rendered inside the editor: "Insert > QR code" writes a \qrcode at the
// cursor, with the selected link or address to start with
function QrCodeController() {
  const { t } = useTranslation()
  const { open, insert, close } = useInsertTool({
    tool: 'qr-code',
    command: 'insert-qr-code',
    label: 'qr_insert',
    menuLabel: 'qr_code',
    avoidBlocks: true,
  })
  if (!open) return null
  return (
    <DialogGuard tool="qr-code" title={t('qr_code')} onClose={close}>
      <Suspense fallback={null}>
        <QrCodeModal
          hasPreamble={open.hasPreamble}
          initial={fromSelection(open.selection)}
          onInsert={code => insert(code, QR_NEEDS)}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default QrCodeController
