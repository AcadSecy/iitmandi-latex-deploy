import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'
import { useTranslation } from 'react-i18next'

export const UNSUPPORTED_CHARACTER_TOAST_KEY = 'editor:unsupported-character'

const UnsupportedCharacterToast = () => {
  const { t } = useTranslation()
  return <>{t('emoji_and_some_symbols_not_supported')}</>
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: UNSUPPORTED_CHARACTER_TOAST_KEY,
    generator: () => ({
      content: <UnsupportedCharacterToast />,
      type: 'warning',
      autoHide: true,
      delay: 6000,
      isDismissible: true,
    }),
  },
]

export default generators

export const showUnsupportedCharacterToast = () => {
  if (typeof window === 'undefined') {
    return
  }
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', {
      detail: {
        key: UNSUPPORTED_CHARACTER_TOAST_KEY,
        handle: UNSUPPORTED_CHARACTER_TOAST_KEY,
      },
    })
  )
}
