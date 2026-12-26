import { useId } from 'react'
import useSetOverallTheme from '@/features/ide-settings/hooks/use-set-overall-theme'
import MaterialIcon from '@/shared/components/material-icon'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import { useUserSettingsContext } from '@/shared/context/user-settings-context'
import getMeta from '@/utils/meta'
import { OverallThemeMeta } from '@ol-types/project-settings'
import { useTranslation } from 'react-i18next'

const getIcon = (theme: OverallThemeMeta) => {
  switch (theme.val) {
    case 'light-':
      return 'light_mode'
    case 'system':
      return 'computer'
    default:
      return 'dark_mode'
  }
}

export default function ThemeToggle() {
  const {
    userSettings: { overallTheme },
  } = useUserSettingsContext()
  const setOverallTheme = useSetOverallTheme()
  const overallThemes = getMeta('ol-overallThemes')
  const { t } = useTranslation()
  const labelId = useId()

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="dropdown-item theme-toggle"
    >
      <span id={labelId} className="theme-toggle-legend">
        {t('theme')}
      </span>
      <div className="theme-toggle-radios">
        {overallThemes.map(theme => (
          <OLTooltip
            key={theme.val}
            description={theme.name}
            id={`theme-switch-${theme.name}-tooltip`}
          >
            <div className="theme-toggle-radio">
              <button
                id={`theme-switch-${theme.name}`}
                type="button"
                role="menuitemradio"
                aria-checked={overallTheme === theme.val}
                aria-label={theme.name}
                onClick={() => setOverallTheme(theme.val)}
              >
                <MaterialIcon type={getIcon(theme)} />
              </button>
            </div>
          </OLTooltip>
        ))}
      </div>
    </div>
  )
}
