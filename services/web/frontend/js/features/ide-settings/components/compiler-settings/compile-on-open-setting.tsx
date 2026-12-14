import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import ToggleSetting from '../toggle-setting'
import { useTranslation } from 'react-i18next'

export default function CompileOnOpenSetting() {
  const { compileOnOpen, setCompileOnOpen } = useProjectSettingsContext()
  const { t } = useTranslation()

  return (
    <ToggleSetting
      id="compile-on-open"
      label={t('compile_when_i_open_a_project')}
      description={t('turn_off_to_compile_only_when_you_press_recompile')}
      checked={compileOnOpen}
      onChange={setCompileOnOpen}
    />
  )
}
