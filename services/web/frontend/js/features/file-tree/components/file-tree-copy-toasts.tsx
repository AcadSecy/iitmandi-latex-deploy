import { useTranslation } from 'react-i18next'
import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'

const CopiedToast = ({ text }: { text: string }) => {
  const { t } = useTranslation()
  return (
    <>
      {t('copied')}: <code>{text}</code>
    </>
  )
}

const CopyBlockedToast = ({ text }: { text: string }) => {
  const { t } = useTranslation()
  return (
    <>
      <p>{t('copy_blocked_select_text')}</p>
      <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{text}</code>
    </>
  )
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: 'file-tree:copied',
    generator: ({ text }: { text?: string }) => ({
      content: <CopiedToast text={text ?? ''} />,
      type: 'success',
      autoHide: true,
      delay: 3000,
      isDismissible: true,
    }),
  },
  {
    key: 'file-tree:copy-blocked',
    generator: ({ text }: { text?: string }) => ({
      content: <CopyBlockedToast text={text ?? ''} />,
      type: 'warning',
      autoHide: false,
      isDismissible: true,
    }),
  },
]

export default generators

const showToast = (key: string, text: string) =>
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', { detail: { key, text } })
  )

export const showCopiedToast = (text: string) =>
  showToast('file-tree:copied', text)

export const showCopyBlockedToast = (text: string) =>
  showToast('file-tree:copy-blocked', text)
