import { ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'

/** What will be inserted: the preview, or its LaTeX */
export default function ResultPanel({
  id,
  title,
  description,
  code,
  children,
  notes,
}: {
  id: string
  title: string
  description?: string
  /** Null while there is nothing to insert; `children` then says why */
  code: string | null
  children: ReactNode
  notes?: ReactNode
}) {
  const { t } = useTranslation()
  const [view, setView] = useState<'preview' | 'code'>('preview')
  return (
    <section className="matrix-tools-result" aria-labelledby={`${id}-title`}>
      <div className="matrix-tools-result-head">
        <h3 id={`${id}-title`}>{title}</h3>
        <OLToggleButtonGroup
          type="radio"
          name={`${id}-view`}
          value={view}
          onChange={setView}
          aria-label={t('matrix_tools_show')}
        >
          <OLToggleButton
            variant="secondary"
            size="sm"
            id={`${id}-view-preview`}
            value="preview"
          >
            {t('matrix_tools_preview')}
          </OLToggleButton>
          <OLToggleButton
            variant="secondary"
            size="sm"
            id={`${id}-view-code`}
            value="code"
          >
            {t('matrix_tools_code')}
          </OLToggleButton>
        </OLToggleButtonGroup>
      </div>
      {description && <p className="matrix-tools-quiet">{description}</p>}
      {view === 'code' && code ? (
        // the scrolling area can be reached with the keyboard
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <pre tabIndex={0} data-testid={`${id}-code`}>
          <code>{code}</code>
        </pre>
      ) : (
        <div
          className="matrix-tools-paper"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          role="group"
          aria-label={t('matrix_tools_preview')}
        >
          {children}
        </div>
      )}
      <div className="matrix-tools-notes" role="status">
        {notes}
      </div>
    </section>
  )
}
