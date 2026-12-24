import { useCallback } from 'react'
import _ from 'lodash'
import { UserSettings } from '../../../../../types/user-settings'
import { useUserSettingsContext } from '@/shared/context/user-settings-context'
import useSaveUserSettings from './use-save-user-settings'
import getMeta from '@/utils/meta'

export default function useSetOverallTheme() {
  const { userSettings } = useUserSettingsContext()
  const { overallTheme } = userSettings
  const saveUserSettings = useSaveUserSettings()

  return useCallback(
    (newOverallTheme: UserSettings['overallTheme']) => {
      if (overallTheme !== newOverallTheme) {
        const chosenTheme = _.find(
          getMeta('ol-overallThemes'),
          theme => theme.val === newOverallTheme
        )

        if (chosenTheme) {
          saveUserSettings('overallTheme', newOverallTheme)
        }
      }
    },
    [overallTheme, saveUserSettings]
  )
}
