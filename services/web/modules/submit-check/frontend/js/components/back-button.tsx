import { useTranslation } from 'react-i18next'
import { ListChecks, X } from '@phosphor-icons/react'
import '../../stylesheets/submit-check.scss'

/** Leads from the place in the text back to the list, for the next thing */
export default function BackButton({
  count,
  onBack,
  onHide,
}: {
  count: number
  onBack: () => void
  onHide: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      className="submit-check-back"
      role="group"
      aria-label={t('submit_check')}
    >
      <button type="button" className="submit-check-back-main" onClick={onBack}>
        <ListChecks aria-hidden size={18} />
        {t('submit_check_back')}
        {count > 0 && <span className="submit-check-count">{count}</span>}
      </button>
      <button
        type="button"
        className="submit-check-back-close"
        aria-label={t('submit_check_back_close')}
        title={t('submit_check_back_close')}
        onClick={onHide}
      >
        <X aria-hidden size={16} />
      </button>
    </div>
  )
}
