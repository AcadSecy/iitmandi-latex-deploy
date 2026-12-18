import { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import type { TidyPreview } from '../tidy-in-view'

// at most this many changed lines are shown
export const MAX_PREVIEW_LINES = 200

// Shows the spaces and tabs at the start of a line, which are what changes
function Line({ text }: { text: string }) {
  const lead = /^[ \t]*/.exec(text)![0]
  return (
    <code className="text-body" style={{ whiteSpace: 'pre' }}>
      <span className="text-muted">
        {lead.replace(/ /g, '·').replace(/\t/g, '→   ')}
      </span>
      {text.slice(lead.length)}
    </code>
  )
}

export default function TidyIndentationModal({
  preview,
  onApply,
  onHide,
}: {
  preview: TidyPreview
  onApply: () => void
  onHide: () => void
}) {
  const { t } = useTranslation()
  const lines = preview.result?.lines ?? []
  const canApply = lines.length > 0

  let body: ReactNode
  if (preview.error) {
    body = (
      <Notification
        type="error"
        content={t('tidy_indentation_mismatch', { line: preview.error.line })}
        className="mb-0"
      />
    )
  } else if (!canApply) {
    body = <p className="mb-0">{t('tidy_indentation_nothing_to_change')}</p>
  } else {
    body = (
      <>
        <p>
          {t('tidy_indentation_lines', { count: lines.length })}{' '}
          {preview.range && t('tidy_indentation_selection')}
        </p>
        <p className="text-muted">{t('tidy_indentation_explanation')}</p>
        <div
          className="border rounded mb-3"
          style={{ maxHeight: '45vh', overflow: 'auto' }}
        >
          <table className="table table-sm mb-0">
            <caption className="visually-hidden">
              {t('tidy_indentation_preview')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('tidy_indentation_line')}</th>
                <th scope="col">{t('tidy_indentation_before')}</th>
                <th scope="col">{t('tidy_indentation_after')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.slice(0, MAX_PREVIEW_LINES).map(line => (
                <tr key={line.number}>
                  <th scope="row" className="text-muted fw-normal">
                    {line.number}
                  </th>
                  <td>
                    <Line text={line.before} />
                  </td>
                  <td>
                    <Line text={line.after} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {lines.length > MAX_PREVIEW_LINES && (
          <p>
            {t('tidy_indentation_more_lines', {
              count: lines.length - MAX_PREVIEW_LINES,
            })}
          </p>
        )}
        <Notification
          type="info"
          content={t('tidy_indentation_undo_hint')}
          className="mb-0"
        />
      </>
    )
  }

  return (
    <OLModal show onHide={onHide} size={canApply ? 'lg' : undefined}>
      <OLModalHeader>
        <OLModalTitle>{t('tidy_indentation')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>{body}</OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onHide}>
          {canApply ? t('cancel') : t('close')}
        </OLButton>
        {canApply && (
          <OLButton variant="primary" onClick={onApply}>
            {t('tidy_indentation_apply')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
