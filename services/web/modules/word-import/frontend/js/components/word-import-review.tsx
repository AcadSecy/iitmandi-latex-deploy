import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { OLModalBody, OLModalFooter } from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import { FetchError } from '@/infrastructure/fetch-json'
import {
  createProject,
  projectName,
  type WordImport,
  type WordImportItem,
} from '../util/word-import-api'

type WordImportReviewProps = {
  wordImport: WordImport
  onCancel: () => void
  onCreatingChange?: (creating: boolean) => void
  onCreated: (projectId: string) => void
  onExpired: () => void
}

// What became of the Word file, before anything is added to the account
export default function WordImportReview({
  wordImport,
  onCancel,
  onCreatingChange,
  onCreated,
  onExpired,
}: WordImportReviewProps) {
  const { t } = useTranslation()
  const { id, fileName, counts, items } = wordImport
  const [name, setName] = useState(
    () => projectName(fileName) || t('word_document')
  )
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const [error, setError] = useState<string | null>(null)

  const kept = useMemo(
    () =>
      [
        { label: t('word_import_headings'), count: counts.headings },
        { label: t('word_import_lists'), count: counts.lists },
        { label: t('word_import_tables'), count: counts.tables },
        { label: t('word_import_pictures'), count: counts.pictures },
        { label: t('word_import_drawings'), count: counts.drawings },
        { label: t('word_import_charts'), count: counts.charts },
        { label: t('word_import_equations'), count: counts.equations },
        { label: t('word_import_footnotes'), count: counts.footnotes },
        { label: t('word_import_citations'), count: counts.citations },
      ].filter(({ count }) => count > 0),
    [t, counts]
  )
  const groups = [
    { kind: 'left-out', title: t('word_import_left_out') },
    { kind: 'check', title: t('word_import_please_check') },
    { kind: 'changed', title: t('word_import_changed') },
  ]
    .map(group => ({
      ...group,
      items: items.filter(item => item.kind === group.kind),
    }))
    .filter(group => group.items.length > 0)

  async function create(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim() || creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    onCreatingChange?.(true)
    setError(null)
    try {
      const { project_id: projectId } = await createProject(id, name.trim())
      onCreatingChange?.(false)
      onCreated(projectId)
    } catch (err) {
      creatingRef.current = false
      onCreatingChange?.(false)
      if (err instanceof FetchError && err.response?.status === 404) {
        return onExpired()
      }
      setError(
        (err instanceof FetchError &&
          typeof err.data?.error === 'string' &&
          err.data.error) ||
          t('upload_failed')
      )
      setCreating(false)
    }
  }

  return (
    <>
      <OLModalBody>
        <form id="word-import-create" onSubmit={create}>
          {error && (
            <Notification
              type="error"
              content={error}
              ariaLive="polite"
              className="mb-3"
            />
          )}
          <p>{t('word_import_review_intro', { name: fileName })}</p>
          <label htmlFor="word-import-name" className="form-label">
            {t('project_name')}
          </label>
          <input
            id="word-import-name"
            className="form-control mb-3"
            type="text"
            value={name}
            maxLength={150}
            required
            onChange={event => setName(event.target.value)}
          />
          {kept.length > 0 && (
            <section aria-labelledby="word-import-kept">
              <h4 id="word-import-kept">{t('word_import_kept')}</h4>
              <dl className="word-import-counts">
                {kept.map(({ label, count }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{count}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {groups.map(group => (
            <section
              key={group.kind}
              aria-labelledby={`word-import-${group.kind}`}
            >
              <h4 id={`word-import-${group.kind}`}>{group.title}</h4>
              <ul className="word-import-items">
                {group.items.map(item => (
                  <Item key={item.text} item={item} />
                ))}
              </ul>
            </section>
          ))}
          {groups.length === 0 && <p>{t('word_import_nothing_left_out')}</p>}
          <p className="form-text">{t('word_import_notes_file')}</p>
        </form>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel} disabled={creating}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form="word-import-create"
          disabled={!name.trim() || creating}
          isLoading={creating}
        >
          {t('word_import_create')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}

function Item({ item }: { item: WordImportItem }) {
  return (
    <li>
      {item.text}
      {item.details.length > 0 && (
        <ul>
          {item.details.map((detail, index) => (
            <li key={index}>{detail}</li>
          ))}
        </ul>
      )}
    </li>
  )
}
