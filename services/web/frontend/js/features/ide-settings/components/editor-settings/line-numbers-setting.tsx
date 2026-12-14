import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import ToggleSetting from '../toggle-setting'
import { useTranslation } from 'react-i18next'

export default function LineNumbersSetting() {
  const { lineNumbers, setLineNumbers } = useProjectSettingsContext()
  const { t } = useTranslation()

  return (
    <ToggleSetting
      id="line-numbers"
      label={t('line_numbers')}
      description={t('show_line_numbers_in_the_code_editor')}
      checked={lineNumbers}
      onChange={setLineNumbers}
    />
  )
}
