import classNames from 'classnames'
import { Dispatch, memo, SetStateAction, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import OLButton from '@/shared/components/ol/ol-button'
import MaterialIcon from '@/shared/components/material-icon'

function PdfFollowCursorButton({
  followCursor,
  setFollowCursor,
  isDetachLayout,
}: {
  followCursor: boolean
  setFollowCursor: Dispatch<SetStateAction<boolean>>
  isDetachLayout?: boolean
}) {
  const { t } = useTranslation()

  const toggleFollowCursor = useCallback(() => {
    setFollowCursor(value => !value)
  }, [setFollowCursor])

  return (
    <OLTooltip
      id="pdf-follow-cursor"
      description={
        followCursor ? t('pdf_follows_cursor_on') : t('pdf_follows_cursor_off')
      }
      overlayProps={{ placement: isDetachLayout ? 'bottom' : 'right' }}
    >
      <span>
        <OLButton
          variant="secondary"
          size="sm"
          onClick={toggleFollowCursor}
          className={classNames('synctex-control', {
            'detach-synctex-control': !!isDetachLayout,
          })}
          aria-label={t('pdf_follows_cursor')}
          aria-pressed={followCursor}
        >
          <MaterialIcon
            type={followCursor ? 'sync' : 'sync_disabled'}
            className={isDetachLayout ? undefined : 'synctex-control-icon'}
          />
        </OLButton>
      </span>
    </OLTooltip>
  )
}

export default memo(PdfFollowCursorButton)
