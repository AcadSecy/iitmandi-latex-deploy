import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'
import { useTranslation } from 'react-i18next'

const SETTING_NOT_SAVED_KEY = 'settings:not-saved'

const SettingNotSavedToast = () => {
  const { t } = useTranslation()

  return <span role="alert">{t('setting_not_saved')}</span>
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: SETTING_NOT_SAVED_KEY,
    generator: () => ({
      content: <SettingNotSavedToast />,
      type: 'error',
      autoHide: true,
      delay: 6000,
      isDismissible: true,
    }),
  },
]

export default generators

export const showSettingNotSavedToast = () => {
  const handle = SETTING_NOT_SAVED_KEY
  // one message is enough when several settings are not saved
  window.dispatchEvent(
    new CustomEvent('ide:dismiss-toast', { detail: { handle } })
  )
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', {
      detail: { key: SETTING_NOT_SAVED_KEY, handle },
    })
  )
}
