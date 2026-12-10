import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { OLModalBody, OLModalFooter } from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import {
  type ConversionJob,
  createProjectFromZip,
  discardConversion,
  originalUrl,
  previewUrl,
} from '../util/conversion-api'
import { readBytes, storedZip } from '../util/conversion-project-zip'
import { useConversionMessages } from '../util/conversion-messages'

type ConversionReviewProps = {
  job: ConversionJob
  file: Blob
  // both are called once the job is discarded on the server
  onCancelled: () => void
  onCreated: (projectId: string) => void
}

// The project's name: the file's name without its extension
export function projectName(fileName: string) {
  const base = fileName
    .replace(/^.*[\\/]/, '')
    .replace(/\.(pdf|png|jpe?g)$/i, '')
    .trim()
  return base.slice(0, 120) || 'Converted draft'
}

// The original beside the editable draft. Nothing is made until the user
// accepts: the draft and the original are then uploaded as a ZIP, as with
// "Upload a zipped project". Cancel discards the job; nothing is made.
export default function ConversionReview({
  job,
  file,
  onCancelled,
  onCreated,
}: ConversionReviewProps) {
  const { t } = useTranslation()
  const { uploadRefusal } = useConversionMessages()
  const [draft, setDraft] = useState(job.draft ?? '')
  const [busy, setBusy] = useState<'creating' | 'cancelling' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(
    null
  )
  const textarea = useRef<HTMLTextAreaElement>(null)
  const pages = job.pages ?? []

  async function cancel() {
    setBusy('cancelling')
    await discardConversion(job.id).catch(() => {})
    onCancelled()
  }

  async function accept() {
    setBusy('creating')
    setError(null)
    try {
      const zip = storedZip([
        { name: 'main.tex', data: new TextEncoder().encode(draft) },
        {
          name: job.original ?? 'original.pdf',
          data: await readBytes(file),
        },
      ])
      const result = await createProjectFromZip(projectName(job.fileName), zip)
      if (result.ok && result.data.project_id) {
        await discardConversion(job.id).catch(() => {})
        onCreated(result.data.project_id)
        return
      }
      setError(
        result.ok
          ? t('upload_failed')
          : (uploadRefusal(result) ?? result.error ?? t('upload_failed'))
      )
    } catch {
      setError(t('upload_failed'))
    }
    setBusy(null)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft)
      setCopyStatus('copied')
    } catch {
      textarea.current?.select()
      setCopyStatus('failed')
    }
  }

  return (
    <>
      <OLModalBody className="conversion-pilot-review">
        <p id="conversion-pilot-review-help">
          {t('conversion_pilot_review_intro')}
        </p>
        {error && (
          <Notification
            type="error"
            content={error}
            ariaLive="polite"
            className="mb-3"
          />
        )}
        <div className="conversion-pilot-columns">
          <section
            className="conversion-pilot-original"
            aria-labelledby="conversion-pilot-original-heading"
          >
            <h4 id="conversion-pilot-original-heading">
              {t('conversion_pilot_original')}
            </h4>
            <ol className="conversion-pilot-pages">
              {pages.map(page => (
                <li key={page.page} className="conversion-pilot-page">
                  <h5>{t('conversion_pilot_page', { page: page.page })}</h5>
                  {job.kind === 'image' ? (
                    <img
                      src={originalUrl(job.id)}
                      alt={t('conversion_pilot_photo_alt')}
                    />
                  ) : page.preview ? (
                    <img
                      src={previewUrl(job.id, page.page)}
                      width={page.preview.width}
                      height={page.preview.height}
                      loading="lazy"
                      alt={t('conversion_pilot_page_alt', { page: page.page })}
                    />
                  ) : (
                    <p className="conversion-pilot-quiet">
                      {t('conversion_pilot_no_preview')}
                    </p>
                  )}
                  {page.notices.length > 0 ? (
                    <ul
                      className="conversion-pilot-notices"
                      aria-label={t('conversion_pilot_page_notes', {
                        page: page.page,
                      })}
                    >
                      {page.notices.map((notice, index) => (
                        <li key={index}>{notice.message}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="conversion-pilot-quiet">
                      {t('conversion_pilot_no_notes')}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
          <section className="conversion-pilot-draft">
            <h4>
              <label htmlFor="conversion-pilot-draft-text">
                {t('conversion_pilot_draft')}
              </label>
            </h4>
            <textarea
              id="conversion-pilot-draft-text"
              ref={textarea}
              className="form-control"
              value={draft}
              onChange={event => {
                setDraft(event.target.value)
                setCopyStatus(null)
              }}
              aria-describedby="conversion-pilot-review-help"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              readOnly={busy !== null}
            />
          </section>
        </div>
      </OLModalBody>
      <OLModalFooter>
        <span className="conversion-pilot-status" role="status">
          {copyStatus === 'copied' && t('copied')}
          {copyStatus === 'failed' && t('conversion_pilot_copy_failed')}
        </span>
        <OLButton
          variant="secondary"
          onClick={cancel}
          disabled={busy !== null}
          isLoading={busy === 'cancelling'}
        >
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="secondary"
          onClick={copy}
          disabled={busy !== null}
        >
          {t('copy')}
        </OLButton>
        <OLButton
          variant="primary"
          onClick={accept}
          disabled={busy !== null || !draft.trim()}
          isLoading={busy === 'creating'}
          loadingLabel={t('conversion_pilot_creating')}
        >
          {t('conversion_pilot_accept')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}
