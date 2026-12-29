import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import Notification from '@/shared/components/notification'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { maxUploadSizeInMB } from '@/shared/utils/upload-refusal'
import getMeta from '@/utils/meta'
import WordImportReview from './word-import-review'
import {
  type ConvertResult,
  convertWordFile,
  discardImport,
  type WordImport,
} from '../util/word-import-api'
import '../../stylesheets/word-import.scss'

// The last four can't be imported, but choosing one says what to do instead
const ACCEPT = '.docx,.docm,.dotx,.dotm,.doc,.dot,.rtf,.odt'

type Stage =
  | { name: 'choose'; error?: string }
  | { name: 'converting' }
  | { name: 'review'; wordImport: WordImport }

type WordImportModalProps = {
  onHide: () => void
  openProject: (projectId: string) => void
}

// "Word document" in the New project menu (#92): choose a file, wait while it
// is converted, then see what was kept, changed and left out. Only then is a
// project made. Closing the dialog before that discards everything.
export default function WordImportModal({
  onHide,
  openProject,
}: WordImportModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const { maxUploadSize } = getMeta('ol-ExposedSettings')
  const [stage, setStage] = useState<Stage>({ name: 'choose' })
  const [file, setFile] = useState<File | null>(null)
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  // The import that waits on the server, discarded when the dialog closes
  const waiting = useRef<string | null>(null)
  const upload = useRef<AbortController | null>(null)

  const handleCreatingChange = useCallback((value: boolean) => {
    creatingRef.current = value
    setCreating(value)
  }, [])

  const release = useCallback((keepalive = false) => {
    upload.current?.abort()
    if (waiting.current) {
      discardImport(waiting.current, keepalive).catch(() => {})
      waiting.current = null
    }
  }, [])

  // Leaving the page with the dialog open discards the import too
  useEffect(() => () => release(true), [release])

  const reason = useCallback(
    (result: Extract<ConvertResult, { ok: false }>) => {
      switch (result.refusal) {
        case 'upload-blocked-by-network':
          return t('upload_blocked_by_network_filter')
        case 'upload-too-large':
          return t('upload_too_large_max_size', {
            size: maxUploadSizeInMB(maxUploadSize),
          })
        case 'rate-limit-hit':
          return t('too_many_requests')
        case 'not-logged-in':
          return t('session_error')
      }
      if (result.status === 0) return t('word_import_error_network')
      return result.message ?? t('word_import_error_failed')
    },
    [t, maxUploadSize]
  )

  async function convert(event: React.FormEvent) {
    event.preventDefault()
    if (!file) return
    if (file.size === 0) {
      return setStage({ name: 'choose', error: t('word_import_error_empty') })
    }
    if (maxUploadSize && file.size > maxUploadSize) {
      return setStage({
        name: 'choose',
        error: t('upload_too_large_max_size', {
          size: maxUploadSizeInMB(maxUploadSize),
        }),
      })
    }
    setStage({ name: 'converting' })
    const controller = new AbortController()
    upload.current = controller
    try {
      const result = await convertWordFile(file, controller.signal)
      if (controller.signal.aborted) {
        if (result.ok) discardImport(result.wordImport.id).catch(() => {})
        return
      }
      upload.current = null
      if (!result.ok) {
        return setStage({ name: 'choose', error: reason(result) })
      }
      waiting.current = result.wordImport.id
      setStage({ name: 'review', wordImport: result.wordImport })
    } catch {
      // aborted: the dialog is closing
    }
  }

  const close = () => {
    if (creatingRef.current) return
    release()
    onHide()
  }

  return (
    <OLModal
      show
      animation
      onHide={close}
      id="word-import-modal"
      backdrop="static"
      keyboard={!creating}
      themed={themed}
      size={stage.name === 'review' ? 'lg' : undefined}
    >
      <OLModalHeader closeButton={!creating}>
        <OLModalTitle as="h3">
          {stage.name === 'review'
            ? t('word_import_review_title')
            : t('import_word_document')}
        </OLModalTitle>
      </OLModalHeader>
      {stage.name === 'review' ? (
        <WordImportReview
          wordImport={stage.wordImport}
          onCancel={close}
          onCreatingChange={handleCreatingChange}
          onCreated={projectId => {
            waiting.current = null
            openProject(projectId)
          }}
          onExpired={() => {
            waiting.current = null
            setStage({ name: 'choose', error: t('word_import_error_expired') })
          }}
        />
      ) : (
        <>
          <OLModalBody>
            {stage.name === 'choose' ? (
              <form id="word-import-form" onSubmit={convert}>
                {stage.error && (
                  <Notification
                    type="error"
                    ariaLive="polite"
                    className="mb-3"
                    content={stage.error}
                  />
                )}
                <p>
                  {t('word_import_intro')}{' '}
                  <a
                    href="/learn#existing-work"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('how_this_works')}
                  </a>
                </p>
                <label htmlFor="word-import-file" className="form-label">
                  {t('word_import_choose_file')}
                </label>
                <input
                  id="word-import-file"
                  className="form-control"
                  type="file"
                  accept={ACCEPT}
                  aria-describedby="word-import-limits"
                  onChange={event => setFile(event.target.files?.[0] ?? null)}
                />
                <p id="word-import-limits" className="form-text">
                  {t('word_import_limits', {
                    size: maxUploadSizeInMB(maxUploadSize),
                  })}
                </p>
              </form>
            ) : (
              <div className="word-import-progress" role="status">
                <OLSpinner size="sm" />
                {t('word_import_converting', { name: file?.name })}
              </div>
            )}
          </OLModalBody>
          <OLModalFooter>
            <OLButton variant="secondary" onClick={close}>
              {t('cancel')}
            </OLButton>
            {stage.name === 'choose' && (
              <OLButton
                variant="primary"
                type="submit"
                form="word-import-form"
                disabled={!file}
              >
                {t('word_import_convert')}
              </OLButton>
            )}
          </OLModalFooter>
        </>
      )}
    </OLModal>
  )
}
