import { useTranslation } from 'react-i18next'
import { ArrowUUpLeft, X } from '@phosphor-icons/react'

/** Over the editor while it shows a place from the window */
export default function BackToWindow({
  label,
  onBack,
  onHide,
}: {
  label: string
  onBack: () => void
  onHide: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="project-reader-back">
      <button type="button" onClick={onBack}>
        <ArrowUUpLeft size={18} aria-hidden />
        {label}
      </button>
      <button type="button" onClick={onHide} aria-label={t('todo_list_hide')}>
        <X size={16} aria-hidden />
      </button>
    </div>
  )
}
