import {
  FormEvent,
  Fragment,
  ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLForm from '@/shared/components/ol/ol-form'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormText from '@/shared/components/ol/ol-form-text'
import Notification from '@/shared/components/notification'
import { FetchError } from '@/infrastructure/fetch-json'
import {
  deleteSnippet,
  getLimits,
  getSnippets,
  loadSnippets,
  saveSnippet,
  subscribe,
} from '../snippet-store'
import type { UserSnippet } from '../snippet-template'

type Draft = { id?: string; name: string; body: string }

// What went wrong, from the code the server refused a snippet with
function useErrorText() {
  const { t } = useTranslation()
  const limits = getLimits()
  return (error: unknown) => {
    const code = error instanceof FetchError ? error.data?.error : null
    switch (code) {
      case 'name_required':
        return t('my_snippets_error_name_required')
      case 'name_too_long':
        return t('my_snippets_error_name_too_long', {
          max: limits?.maxNameLength,
        })
      case 'name_invalid':
        return t('my_snippets_error_name_invalid')
      case 'command_name_invalid':
        return t('my_snippets_error_command_name_invalid')
      case 'name_taken':
        return t('my_snippets_error_name_taken')
      case 'body_required':
        return t('my_snippets_error_body_required')
      case 'body_too_long':
        return t('my_snippets_error_body_too_long', {
          max: limits?.maxBodyLength,
        })
      case 'too_many_snippets':
        return t('my_snippets_error_too_many_snippets', {
          max: limits?.maxSnippets,
        })
      case 'not_found':
        return t('my_snippets_error_not_found')
      default:
        return t('my_snippets_error_failed')
    }
  }
}

// The first line of a snippet, as a reminder of what it holds
const preview = (body: string) => {
  const line = body.split('\n').find(line => line.trim()) ?? ''
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

export default function MySnippetsModal({
  onHide,
  onInsert,
}: {
  onHide: () => void
  // absent when the open file cannot take a snippet
  onInsert?: (snippet: UserSnippet) => void
}) {
  const { t } = useTranslation()
  const snippets = useSyncExternalStore(subscribe, getSnippets)
  const limits = getLimits()
  const [loadFailed, setLoadFailed] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  useEffect(() => {
    loadSnippets().catch(() => setLoadFailed(true))
  }, [])

  const errorText = useErrorText()

  const edit = (next: Draft | null) => {
    setDraft(next)
    setError(null)
    setConfirmDelete(null)
  }

  const save = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!draft || busy) return
    setBusy(true)
    setError(null)
    try {
      await saveSnippet({ name: draft.name, body: draft.body }, draft.id)
      setDraft(null)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setBusy(true)
    setError(null)
    try {
      await deleteSnippet(id)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
      setConfirmDelete(null)
    }
  }

  let body: ReactNode
  if (draft) {
    body = (
      <OLForm id="my-snippet-form" onSubmit={save}>
        <OLFormGroup controlId="my-snippet-name">
          <OLFormLabel>{t('name')}</OLFormLabel>
          <OLFormControl
            value={draft.name}
            maxLength={limits?.maxNameLength}
            autoFocus
            onChange={event => setDraft({ ...draft, name: event.target.value })}
          />
          <OLFormText>{t('my_snippets_name_help')}</OLFormText>
        </OLFormGroup>
        <OLFormGroup controlId="my-snippet-body">
          <OLFormLabel>{t('my_snippets_body')}</OLFormLabel>
          <OLFormControl
            as="textarea"
            rows={8}
            className="font-monospace"
            spellCheck={false}
            value={draft.body}
            maxLength={limits?.maxBodyLength}
            onChange={event => setDraft({ ...draft, body: event.target.value })}
          />
          <OLFormText>{t('my_snippets_body_help')}</OLFormText>
        </OLFormGroup>
      </OLForm>
    )
  } else if (snippets.length === 0) {
    body = !loadFailed && <p className="mb-0">{t('my_snippets_none')}</p>
  } else {
    body = (
      <>
        <ul className="list-unstyled mb-0" aria-label={t('my_snippets')}>
          {snippets.map(snippet => (
            <li
              key={snippet.id}
              className="d-flex align-items-center gap-2 py-2 border-bottom"
            >
              <div className="flex-grow-1 overflow-hidden">
                <div className="fw-bold text-truncate">{snippet.name}</div>
                <code className="text-muted d-block text-truncate">
                  {preview(snippet.body)}
                </code>
              </div>
              {confirmDelete === snippet.id ? (
                <>
                  <span>{t('my_snippets_delete_confirm')}</span>
                  <OLButton
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => remove(snippet.id)}
                    aria-label={`${t('delete')} ${snippet.name}`}
                  >
                    {t('delete')}
                  </OLButton>
                  <OLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmDelete(null)}
                  >
                    {t('my_snippets_keep')}
                  </OLButton>
                </>
              ) : (
                <>
                  {onInsert && (
                    <OLButton
                      variant="primary"
                      size="sm"
                      onClick={() => onInsert(snippet)}
                      aria-label={`${t('insert')} ${snippet.name}`}
                    >
                      {t('insert')}
                    </OLButton>
                  )}
                  <OLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => edit({ ...snippet })}
                    aria-label={`${t('edit')} ${snippet.name}`}
                  >
                    {t('edit')}
                  </OLButton>
                  <OLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmDelete(snippet.id)}
                    aria-label={`${t('delete')} ${snippet.name}`}
                  >
                    {t('delete')}
                  </OLButton>
                </>
              )}
            </li>
          ))}
        </ul>
        {limits && (
          <p className="text-muted small mt-2 mb-0">
            {t('my_snippets_count', {
              count: snippets.length,
              max: limits.maxSnippets,
            })}
          </p>
        )}
      </>
    )
  }

  return (
    <OLModal show onHide={onHide} size="lg" returnFocusOnDeactivate={false}>
      <OLModalHeader>
        <OLModalTitle>
          {draft
            ? draft.id
              ? t('my_snippets_edit')
              : t('my_snippets_new')
            : t('my_snippets')}
        </OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {loadFailed && (
          <Notification
            type="error"
            content={t('my_snippets_load_failed')}
            className="mb-3"
          />
        )}
        {error && (
          <Notification type="error" content={error} className="mb-3" />
        )}
        {body}
      </OLModalBody>
      <OLModalFooter>
        {/* keyed, so that the button clicked to start a new snippet is not
            reused as the Save button and the same click does not submit */}
        {draft ? (
          <Fragment key="draft">
            <OLButton variant="secondary" onClick={() => edit(null)}>
              {t('cancel')}
            </OLButton>
            <OLButton
              variant="primary"
              type="submit"
              form="my-snippet-form"
              disabled={busy}
            >
              {t('save')}
            </OLButton>
          </Fragment>
        ) : (
          <Fragment key="list">
            <OLButton variant="secondary" onClick={onHide}>
              {t('close')}
            </OLButton>
            {!loadFailed && (
              <OLButton
                variant="primary"
                onClick={() => edit({ name: '', body: '' })}
              >
                {t('my_snippets_new')}
              </OLButton>
            )}
          </Fragment>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
