import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormText from '@/shared/components/ol/ol-form-text'

/** A box for rows copied from a spreadsheet */
export default function GanttPastePanel({
  onPaste,
  onClose,
}: {
  onPaste: (text: string, replace: boolean) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const empty = text.trim() === ''
  return (
    <div className="gantt-paste">
      <OLFormGroup controlId="gantt-paste-text">
        <OLFormLabel>{t('gantt_paste_label')}</OLFormLabel>
        <OLFormControl
          as="textarea"
          rows={4}
          autoFocus
          spellCheck={false}
          aria-describedby="gantt-paste-help"
          placeholder={
            'Literature survey\tAug 2026\tSep 2026\nFirst demo\tOct 2026'
          }
          value={text}
          onChange={event => setText(event.target.value)}
        />
        <OLFormText id="gantt-paste-help">{t('gantt_paste_help')}</OLFormText>
      </OLFormGroup>
      <div className="d-flex flex-wrap gap-2">
        <OLButton
          variant="primary"
          size="sm"
          disabled={empty}
          onClick={() => onPaste(text, true)}
        >
          {t('gantt_paste_replace')}
        </OLButton>
        <OLButton
          variant="secondary"
          size="sm"
          disabled={empty}
          onClick={() => onPaste(text, false)}
        >
          {t('gantt_paste_add')}
        </OLButton>
        <OLButton variant="ghost" size="sm" onClick={onClose}>
          {t('cancel')}
        </OLButton>
      </div>
    </div>
  )
}
