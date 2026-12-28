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
import { FetchError } from '@/infrastructure/fetch-json'
import getMeta from '@/utils/meta'
import ConversionReview from './conversion-review'
import ConversionWordResult from './conversion-word-result'
import {
  type ConversionJob,
  type ConversionProgress,
  type ConversionTarget,
  discardConversion,
  getConversion,
  startConversion,
} from '../util/conversion-api'
import { sizeInMB, useConversionMessages } from '../util/conversion-messages'
import '../../stylesheets/conversion-pilot.scss'

const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'
const TYPES = /\.(pdf|png|jpe?g)$/i

type Stage =
  | { name: 'choose'; error?: string }
  | { name: 'uploading' }
  | { name: 'converting'; job: ConversionJob }
  | { name: 'review'; job: ConversionJob }

type ConversionModalProps = {
  onHide: () => void
  openProject: (projectId: string) => void
  pollInterval?: number
  target?: ConversionTarget
}

// How far the conversion is. Not announced: it changes every few seconds.
function ConversionSteps({ progress }: { progress: ConversionProgress }) {
  const { t } = useTranslation()
  const { step, done, total } = progress
  let text
  if (step === 'reading') {
    const page = Math.min(done + 1, total)
    text = t('conversion_pilot_progress_reading', { page, total })
  } else if (step === 'previews') {
    text = t('conversion_pilot_progress_previews', { done, total })
  } else if (step === 'word') {
    text = t('pdf_to_word_progress')
  } else {
    text = t('conversion_pilot_progress_formulas')
  }
  return <p className="conversion-pilot-quiet conversion-pilot-step">{text}</p>
}

// "PDF to LaTeX (pilot)" in the New project menu (#143, #144): upload a file,
// wait for the draft, then review it beside the original. Closing the dialog
// at any point discards the job on the server; nothing is kept or made.
// "PDF to Word" is the same dialog with a download at its end.
export default function ConversionModal({
  onHide,
  openProject,
  pollInterval = 1000,
  target = 'latex',
}: ConversionModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const settings = getMeta('ol-ExposedSettings').conversionPilot
  const { problem, uploadRefusal } = useConversionMessages()
  const [stage, setStage] = useState<Stage>({ name: 'choose' })
  const [file, setFile] = useState<File | null>(null)
  // The job held on the server, discarded when the dialog closes
  const heldJob = useRef<string | null>(null)
  const upload = useRef<AbortController | null>(null)

  const release = useCallback((keepalive = false) => {
    upload.current?.abort()
    if (heldJob.current) {
      discardConversion(heldJob.current, keepalive).catch(() => {})
      heldJob.current = null
    }
  }, [])

  // Leaving the page with the dialog open discards the job too
  useEffect(() => () => release(true), [release])

  const close = useCallback(() => {
    release()
    onHide()
  }, [release, onHide])

  const fail = useCallback((message: string) => {
    heldJob.current = null
    setStage({ name: 'choose', error: message })
  }, [])

  async function convert(event: React.FormEvent) {
    event.preventDefault()
    if (!file) return
    if (!TYPES.test(file.name)) {
      return fail(problem('unsupported-type'))
    }
    if (settings && file.size > settings.maxBytes) {
      return fail(problem('too-large'))
    }
    setStage({ name: 'uploading' })
    upload.current = new AbortController()
    try {
      const result = await startConversion(file, target, upload.current.signal)
      if (!result.ok) {
        return fail(uploadRefusal(result) ?? problem(result.error))
      }
      heldJob.current = result.data.job.id
      setStage({ name: 'converting', job: result.data.job })
    } catch {
      // aborted: the dialog is closing
    } finally {
      upload.current = null
    }
  }

  // Ask for the job's state until it has finished
  const converting = stage.name === 'converting' ? stage.job.id : null
  useEffect(() => {
    if (!converting) return
    let active = true
    let timer: number
    const poll = () => {
      getConversion(converting)
        .then(({ job }) => {
          if (!active) return
          if (job.status === 'running') {
            setStage({ name: 'converting', job })
            timer = window.setTimeout(poll, pollInterval)
          } else if (job.status === 'done') {
            setStage({ name: 'review', job })
          } else {
            // refused, failed or unavailable: the server kept nothing
            heldJob.current = null
            setStage({ name: 'choose', error: problem(job.code) })
          }
        })
        .catch(error => {
          if (!active) return
          const expired =
            error instanceof FetchError && error.response?.status === 404
          if (!expired) release()
          fail(problem(expired ? 'not-found' : undefined))
        })
    }
    timer = window.setTimeout(poll, pollInterval)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [converting, pollInterval, problem, fail, release])

  const toWord = target === 'word'
  const reviewing = stage.name === 'review' && !toWord

  return (
    <OLModal
      show
      animation
      onHide={close}
      id="conversion-pilot-modal"
      backdrop="static"
      themed={themed}
      size={reviewing ? 'lg' : undefined}
      dialogClassName={reviewing ? 'conversion-pilot-dialog' : undefined}
    >
      <OLModalHeader>
        <OLModalTitle as="h3">
          {toWord ? t('pdf_to_word_title') : t('conversion_pilot_title')}
        </OLModalTitle>
      </OLModalHeader>
      {stage.name === 'review' && toWord ? (
        <ConversionWordResult job={stage.job} onClose={close} />
      ) : stage.name === 'review' ? (
        <ConversionReview
          job={stage.job}
          file={file!}
          onCancelled={() => {
            heldJob.current = null
            onHide()
          }}
          onCreated={projectId => {
            heldJob.current = null
            openProject(projectId)
          }}
        />
      ) : (
        <>
          <OLModalBody>
            {stage.name === 'choose' ? (
              <form id="conversion-pilot-form" onSubmit={convert}>
                {stage.error && (
                  <Notification
                    type="error"
                    ariaLive="polite"
                    className="mb-3"
                    content={
                      <>
                        {stage.error}{' '}
                        {toWord
                          ? t('pdf_to_word_nothing_kept')
                          : t('conversion_pilot_nothing_kept')}
                      </>
                    }
                  />
                )}
                <p>
                  {toWord
                    ? t('pdf_to_word_intro')
                    : t('conversion_pilot_intro')}
                </p>
                <p>
                  {toWord
                    ? t('pdf_to_word_what_to_expect')
                    : t('conversion_pilot_what_to_expect')}
                </p>
                {toWord && (
                  <p>
                    <a
                      href="/learn#pdf-to-word"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t('how_this_works')}
                    </a>
                  </p>
                )}
                <label htmlFor="conversion-pilot-file" className="form-label">
                  {t('conversion_pilot_choose_file')}
                </label>
                <input
                  id="conversion-pilot-file"
                  className="form-control"
                  type="file"
                  accept={ACCEPT}
                  aria-describedby="conversion-pilot-limits"
                  onChange={event => setFile(event.target.files?.[0] ?? null)}
                />
                <p
                  id="conversion-pilot-limits"
                  className="form-text conversion-pilot-quiet"
                >
                  {t('conversion_pilot_limits', {
                    size: sizeInMB(settings?.maxBytes ?? 0),
                    pages: settings?.maxPages,
                  })}{' '}
                  {toWord
                    ? t('pdf_to_word_kept')
                    : t('conversion_pilot_kept_while_reviewing')}
                </p>
              </form>
            ) : (
              <>
                <div className="conversion-pilot-progress" role="status">
                  <OLSpinner size="sm" />
                  {stage.name === 'uploading'
                    ? t('conversion_pilot_uploading', { name: file?.name })
                    : t('conversion_pilot_converting', { name: file?.name })}
                </div>
                {stage.name === 'converting' && stage.job.progress && (
                  <ConversionSteps progress={stage.job.progress} />
                )}
              </>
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
                form="conversion-pilot-form"
                disabled={!file}
              >
                {t('conversion_pilot_convert')}
              </OLButton>
            )}
          </OLModalFooter>
        </>
      )}
    </OLModal>
  )
}
