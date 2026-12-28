import { memo, MouseEventHandler } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'

export const EntryIndicator = memo<{
  handleMouseEnter?: MouseEventHandler<HTMLDivElement>
  handleMouseLeave?: MouseEventHandler<HTMLDivElement>
  handleMouseDown?: MouseEventHandler<HTMLDivElement>
  handleOpen?: () => void
  type: string
}>(function EntryIndicator({
  handleMouseEnter,
  handleMouseLeave,
  handleMouseDown,
  handleOpen,
  type,
}) {
  const { t } = useTranslation()

  return (
    <div
      className="review-panel-entry-indicator"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onMouseDown={handleMouseDown} // Using onMouseDown rather than onClick to guarantee that it fires before onFocus
      onKeyDown={event => {
        if (handleOpen && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          handleOpen()
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={type === 'comment' ? t('comment') : t('change')}
    >
      <MaterialIcon type={type} className="review-panel-entry-icon" />
    </div>
  )
})
