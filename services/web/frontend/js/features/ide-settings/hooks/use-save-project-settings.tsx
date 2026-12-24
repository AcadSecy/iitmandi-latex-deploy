import { type ProjectSettings, saveProjectSettings } from '../utils/api'
import { useProjectContext } from '@/shared/context/project-context'
import { showSettingNotSavedToast } from '../components/setting-toasts'

export default function useSaveProjectSettings() {
  const { projectId, project, updateProject } = useProjectContext()

  return async (
    key: keyof ProjectSettings,
    newSetting: ProjectSettings[keyof ProjectSettings]
  ) => {
    if (project) {
      const currentSetting = project[key]
      if (currentSetting !== newSetting) {
        try {
          await saveProjectSettings(projectId, {
            [key]: newSetting,
          })
        } catch (error) {
          showSettingNotSavedToast()
          throw error
        }

        updateProject({ [key]: newSetting })
      }
    }
  }
}
