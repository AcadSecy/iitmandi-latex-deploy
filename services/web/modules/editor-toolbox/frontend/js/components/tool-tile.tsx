import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { LockSimple, Star } from '@phosphor-icons/react'
import { iconOf } from '../tool-icons'
import type { ListedTool } from '../use-tools'
import { toggleFavourite } from '../memory'

function ToolTile({
  tool,
  favourite,
  fresh,
  onRun,
}: {
  tool: ListedTool
  favourite: boolean
  /** Whether it wears the New mark */
  fresh: boolean
  onRun: (tool: ListedTool) => void
}) {
  const { t } = useTranslation()
  const Icon = iconOf(tool.id)
  const ready = tool.state === 'ready'
  const reasons = {
    'needs-tex': t('toolbox_needs_tex'),
    'needs-bib': t('toolbox_needs_bib'),
    'needs-pdf': t('toolbox_needs_pdf'),
  }

  return (
    <li
      className={classNames(
        'toolbox-tile',
        `toolbox-color-${tool.group}`,
        !ready && 'toolbox-tile-off'
      )}
    >
      <button
        type="button"
        className="toolbox-tile-main"
        // stays reachable, so that a screen reader can read the reason
        aria-disabled={!ready}
        onClick={() => ready && onRun(tool)}
        data-toolbox-item=""
      >
        <span className="toolbox-tile-icon">
          <Icon aria-hidden size={22} weight="duotone" />
        </span>
        <span className="toolbox-tile-words">
          <span className="toolbox-tile-name">
            {tool.name}{' '}
            {fresh && (
              <span className="toolbox-tile-new">{t('toolbox_new')}</span>
            )}
          </span>
          {tool.state === 'ready' ? (
            <span className="toolbox-tile-text">{tool.text}</span>
          ) : (
            <span className="toolbox-tile-text">
              <LockSimple aria-hidden size={12} weight="bold" />{' '}
              {reasons[tool.state]}
            </span>
          )}
        </span>
      </button>
      <button
        type="button"
        className="toolbox-tile-star"
        aria-pressed={favourite}
        aria-label={t('toolbox_favourite', { tool: tool.name })}
        title={favourite ? t('toolbox_star_off') : t('toolbox_star_on')}
        onClick={() => toggleFavourite(tool.id)}
      >
        <Star aria-hidden size={16} weight={favourite ? 'fill' : 'regular'} />
      </button>
    </li>
  )
}

export default memo(ToolTile)
