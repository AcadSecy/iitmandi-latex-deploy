import { useUserSettingsContext } from '@/shared/context/user-settings-context'
import { saveUserSettings } from '../utils/api'
import { UserSettings } from '../../../../../types/user-settings'
import { debugConsole } from '@/utils/debugging'
import { showSettingNotSavedToast } from '../components/setting-toasts'

export default function useSaveUserSettings() {
  const { userSettings, setUserSettings } = useUserSettingsContext()

  return (
    key: keyof UserSettings,
    newSetting: UserSettings[keyof UserSettings]
  ) => {
    const currentSetting = userSettings[key]

    if (currentSetting !== newSetting) {
      setUserSettings(settings => ({ ...settings, [key]: newSetting }))
      saveUserSettings(key, newSetting).catch(error => {
        debugConsole.error(error)
        // show what is saved, unless it was changed again meanwhile
        setUserSettings(settings =>
          settings[key] === newSetting
            ? { ...settings, [key]: currentSetting }
            : settings
        )
        showSettingNotSavedToast()
      })
    }
  }
}
