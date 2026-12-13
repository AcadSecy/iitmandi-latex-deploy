import { useTranslation } from 'react-i18next'
import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'
import type { TidyResult } from '../bib-format'
import type { BibParseError } from '../bib-parser'

export const TIDY_BIB_DONE_TOAST = 'bib-tidy:done'
export const TIDY_BIB_FAILED_TOAST = 'bib-tidy:failed'

// at most this many keys are named in the summary
const MAX_KEYS = 10

export type TidyBibSummary = {
  changed: boolean
  entries: number
  duplicatesRemoved: number
  duplicateKeys: string[]
}

export function TidyBibSummaryMessage({
  changed,
  entries,
  duplicatesRemoved,
  duplicateKeys,
}: TidyBibSummary) {
  const { t } = useTranslation()
  const parts = [
    changed
      ? t('bib_tidy_sorted_entries', { count: entries })
      : t('bib_tidy_already_tidy', { count: entries }),
  ]
  if (duplicatesRemoved > 0) {
    parts.push(t('bib_tidy_removed_duplicates', { count: duplicatesRemoved }))
  }
  if (duplicateKeys.length > 0) {
    const named = duplicateKeys.slice(0, MAX_KEYS)
    if (duplicateKeys.length > MAX_KEYS) named.push('…')
    parts.push(
      t('bib_tidy_keys_used_more_than_once', {
        count: duplicateKeys.length,
        keys: named.join(', '),
      })
    )
  }
  return <span>{parts.join(', ')}</span>
}

export function TidyBibFailedMessage({
  line,
  reason,
}: {
  line: number
  reason: string
}) {
  const { t } = useTranslation()
  return (
    <>
      <p>
        <b>{t('bib_tidy_failed', { line })}</b>
      </p>
      {reason}
    </>
  )
}

const asNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0

const asStrings = (value: unknown) =>
  Array.isArray(value) ? value.filter(v => typeof v === 'string') : []

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: TIDY_BIB_DONE_TOAST,
    generator: ({ changed, entries, duplicatesRemoved, duplicateKeys }) => {
      const keys = asStrings(duplicateKeys)
      return {
        content: (
          <TidyBibSummaryMessage
            changed={changed === true}
            entries={asNumber(entries)}
            duplicatesRemoved={asNumber(duplicatesRemoved)}
            duplicateKeys={keys}
          />
        ),
        // keys used twice need the author's attention
        type: keys.length > 0 ? 'warning' : 'success',
        autoHide: true,
        delay: keys.length > 0 ? 15000 : 6000,
        isDismissible: true,
      }
    },
  },
  {
    key: TIDY_BIB_FAILED_TOAST,
    generator: ({ line, reason }) => ({
      content: (
        <TidyBibFailedMessage
          line={asNumber(line)}
          reason={typeof reason === 'string' ? reason : ''}
        />
      ),
      type: 'error',
      autoHide: false,
      isDismissible: true,
    }),
  },
]

export default generators

export function showTidyBibSummary(result: TidyResult) {
  const detail: TidyBibSummary & { key: string } = {
    key: TIDY_BIB_DONE_TOAST,
    changed: result.changed,
    entries: result.entries,
    duplicatesRemoved: result.duplicatesRemoved,
    duplicateKeys: result.duplicateKeys.map(({ key }) => key),
  }
  window.dispatchEvent(new CustomEvent('ide:show-toast', { detail }))
}

export function showTidyBibFailed(
  error: Pick<BibParseError, 'line' | 'reason'>
) {
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', {
      detail: {
        key: TIDY_BIB_FAILED_TOAST,
        line: error.line,
        reason: error.reason,
      },
    })
  )
}
