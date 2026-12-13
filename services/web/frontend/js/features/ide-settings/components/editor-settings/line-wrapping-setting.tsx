import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import ToggleSetting from '../toggle-setting'
import { useTranslation } from 'react-i18next'

export default function LineWrappingSetting() {
  const { lineWrapping, setLineWrapping } = useProjectSettingsContext()
  const { t } = useTranslation()

  return (
    <ToggleSetting
      id="line-wrapping"
      label={t('wrap_long_lines')}
      description={t('fit_long_lines_to_the_width_of_the_code_editor')}
      checked={lineWrapping}
      onChange={setLineWrapping}
    />
  )
}
