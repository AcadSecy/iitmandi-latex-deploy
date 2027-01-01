import { useCallback } from 'react'
import _ from 'lodash'
import { UserSettings } from '../../../../../types/user-settings'
import {
  DEFAULT_EDITOR_THEME,
  useUserSettingsContext,
} from '@/shared/context/user-settings-context'
import useSaveUserSettings from './use-save-user-settings'
import getMeta from '@/utils/meta'

export default function useSetOverallTheme() {
  const { userSettings } = useUserSettingsContext()
  const { overallTheme, editorTheme, editorLightTheme, editorDarkTheme } =
    userSettings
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
          // Outside "System" the code has one theme of its own. It follows, so
          // that Dark does not leave the code white, unless somebody has chosen
          // another one.
          if (
            newOverallTheme === '' &&
            editorTheme &&
            editorDarkTheme &&
            [editorLightTheme, DEFAULT_EDITOR_THEME].includes(editorTheme)
          ) {
            saveUserSettings('editorTheme', editorDarkTheme)
          } else if (
            newOverallTheme === 'light-' &&
            editorTheme &&
            editorLightTheme &&
            editorTheme === editorDarkTheme
          ) {
            saveUserSettings('editorTheme', editorLightTheme)
          }
        }
      }
    },
    [
      overallTheme,
      editorTheme,
      editorLightTheme,
      editorDarkTheme,
      saveUserSettings,
    ]
  )
}
