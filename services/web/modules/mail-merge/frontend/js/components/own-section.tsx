import { useTranslation } from 'react-i18next'
import { readOwn } from '../own-document'
import { List } from '../rows'
import { withFields } from '../tex-text'

export type Own = { name: string; source: string } | null

/** What the open document needs, and what was found in it */
export function OwnSection({ own, list }: { own: Own; list: List }) {
  const { t } = useTranslation()
  const read = own ? readOwn(own.source, list) : null
  const example = `{{${list.heads[0] ?? 'Name'}}}`
  const problems = {
    'not-main': t('mail_merge_own_not_main', { name: own?.name }),
    'no-fields': t('mail_merge_own_no_fields', { name: own?.name }),
    verbatim: t('mail_merge_own_verbatim'),
    'open-group': t('mail_merge_own_open_group'),
  }
  return (
    <section className="mail-merge-section">
      <h3>{t('mail_merge_own')}</h3>
      <p>{t('mail_merge_own_help', { example })}</p>
      {list.heads.length > 0 && (
        <p className="mail-merge-chips">
          <span>{t('mail_merge_own_fields')}</span>
          {list.heads.map(head => (
            <code key={head}>{`{{${head}}}`}</code>
          ))}
        </p>
      )}
      <div role="status">
        {!own ? (
          <p className="mail-merge-warning">{t('mail_merge_own_none')}</p>
        ) : read && 'problem' in read ? (
          <p className="mail-merge-warning">{problems[read.problem]}</p>
        ) : (
          read &&
          read.document.unknown.length > 0 && (
            <p className="mail-merge-warning">
              {t('mail_merge_own_unknown', {
                fields: read.document.unknown
                  .slice(0, 4)
                  .map(field => `{{${field}}}`)
                  .join(', '),
              })}
            </p>
          )
        )}
      </div>
    </section>
  )
}

const MAX_LINES = 14

/** The lines with fields, as the person in `row` gets them */
export function OwnPreview({
  own,
  list,
  row,
}: {
  own: Own
  list: List
  row: string[]
}) {
  const { t } = useTranslation()
  const read = own && readOwn(own.source, list)
  if (!read || 'problem' in read) {
    return <p className="mail-merge-empty">{t('mail_merge_own_nothing')}</p>
  }
  const { lines } = read.document
  return (
    <div className="mail-merge-own">
      <h4>{t('mail_merge_own_lines', { name: own.name })}</h4>
      <ol>
        {lines.slice(0, MAX_LINES).map(({ number, text }) => {
          // the pieces between the values, split at a sign that no text has
          const pieces = withFields(
            text,
            list.heads,
            words => words,
            column => `\u0001${row[column] ?? ''}\u0001`
          ).split('\u0001')
          return (
            <li key={number} value={number}>
              {pieces.map((piece, i) =>
                i % 2 ? <mark key={i}>{piece}</mark> : piece
              )}
            </li>
          )
        })}
      </ol>
      {lines.length > MAX_LINES && (
        <p className="mail-merge-help">
          {t('mail_merge_own_more', { count: lines.length - MAX_LINES })}
        </p>
      )}
    </div>
  )
}
