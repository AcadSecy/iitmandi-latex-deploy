import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useLocation } from '@/shared/hooks/use-location'
import { maxUploadSizeInMB } from '@/shared/utils/upload-refusal'
import getMeta from '@/utils/meta'
import {
  ImportFailure,
  ImportResult,
  importProjectZips,
} from '../../util/import-project-zips'
import { ProjectZip } from '../../util/project-zips'
import ImportProjectsShare from './import-projects-share'

type ImportProjectsModalProps = {
  file: Blob
  zips: ProjectZip[]
  onHide: () => void
}

// Creates a project from each .zip in a download of several projects, one
// after the other, and shows how each one went.
function ImportProjectsModal({ file, zips, onHide }: ImportProjectsModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const location = useLocation()
  const [results, setResults] = useState<ImportResult[]>(() =>
    zips.map(() => ({ status: 'waiting' }))
  )
  const [sendingInvites, setSendingInvites] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    importProjectZips(
      file,
      zips,
      (index, result) =>
        setResults(current =>
          current.map((previous, i) => (i === index ? result : previous))
        ),
      controller.signal
    )
    return () => controller.abort()
  }, [file, zips])

  const createdProjects = useMemo(
    () =>
      results.flatMap((result, index) =>
        result.status === 'created'
          ? [{ id: result.projectId, name: zips[index].name }]
          : []
      ),
    [results, zips]
  )
  const createdCount = createdProjects.length
  const finished = results.every(
    result => result.status === 'created' || result.status === 'failed'
  )

  const handleHide = () => {
    if (sendingInvites) {
      return
    }
    // The project list is loaded with the page. A project whose upload is
    // cancelled may still be created.
    if (
      results.some(
        ({ status }) => status === 'created' || status === 'importing'
      )
    ) {
      location.reload()
    }
    onHide()
  }

  const failureText = (failure: ImportFailure) => {
    switch (failure) {
      case 'invalid-zip':
        return t('invalid_zip_file')
      case 'not-logged-in':
        return t('session_ended')
      case 'upload-blocked-by-network':
        return t('upload_blocked_by_network_filter')
      case 'upload-too-large':
        return t('upload_too_large_max_size', {
          size: maxUploadSizeInMB(getMeta('ol-ExposedSettings').maxUploadSize),
        })
      case 'rate-limit-hit':
        return t('too_many_requests')
      case 'upload-failed':
        return t('upload_failed')
    }
  }

  const resultText = (result: ImportResult) => {
    switch (result.status) {
      case 'waiting':
        return t('import_projects_waiting')
      case 'importing':
        return t('importing')
      case 'rate-limited':
        return t('import_projects_rate_limited')
      case 'created':
        return t('created')
      case 'failed':
        return result.message ?? failureText(result.failure)
    }
  }

  return (
    <OLModal
      show
      animation
      size={finished && createdCount > 0 ? 'lg' : undefined}
      onHide={handleHide}
      id="import-projects-modal"
      backdrop="static"
      keyboard={finished && !sendingInvites}
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>{t('import_projects_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <p>
          {t('import_projects_summary', {
            created: createdCount,
            total: zips.length,
          })}
        </p>
        {finished ? null : <p>{t('import_projects_keep_open')}</p>}
        <ul className="mb-0" aria-live="polite">
          {results.map((result, index) => (
            // Two projects can have the same name
            <li key={index} className="text-break" aria-atomic="true">
              {result.status === 'created' ? (
                <a
                  href={`/project/${result.projectId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  translate="no"
                >
                  {zips[index].name}
                </a>
              ) : (
                <span translate="no">{zips[index].name}</span>
              )}
              {': '}
              <span
                className={
                  result.status === 'failed' ? 'text-danger' : undefined
                }
              >
                {resultText(result)}
              </span>
            </li>
          ))}
        </ul>
        {finished && createdCount > 0 && (
          <ImportProjectsShare
            createdProjects={createdProjects}
            onSendingChange={setSendingInvites}
          />
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton
          variant={finished ? 'primary' : 'secondary'}
          disabled={sendingInvites}
          onClick={handleHide}
        >
          {finished ? t('done') : t('cancel')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default ImportProjectsModal
