import { useTranslation } from 'react-i18next'
import type { Left } from '../write-notebook'

/** What is not in the result, so that nobody thinks it was forgotten */
export default function NotebookNotes({
  left,
  hasHindi,
}: {
  left: Left
  hasHindi: boolean
}) {
  const { t } = useTranslation()
  const lines = [
    left.damaged > 0 &&
      t('notebook_import_left_damaged', { count: left.damaged }),
    left.format > 0 && t('notebook_import_left_format', { count: left.format }),
    left.other > 0 && t('notebook_import_left_other', { count: left.other }),
    left.errors > 0 && t('notebook_import_left_errors', { count: left.errors }),
    left.shortened > 0 &&
      t('notebook_import_left_shortened', { count: left.shortened }),
    left.rows > 0 && t('notebook_import_left_rows', { count: left.rows }),
    left.warnings > 0 &&
      t('notebook_import_left_warnings', { count: left.warnings }),
    left.setup > 0 && t('notebook_import_left_setup', { count: left.setup }),
    left.converted > 0 &&
      t('notebook_import_left_converted', { count: left.converted }),
    hasHindi && t('notebook_import_hindi'),
  ].filter(Boolean)
  if (lines.length === 0) return null
  return (
    <section className="notebook-import-notes">
      <h3>{t('notebook_import_notes')}</h3>
      <ul>
        {lines.map(line => (
          <li key={String(line)}>{line}</li>
        ))}
      </ul>
    </section>
  )
}
