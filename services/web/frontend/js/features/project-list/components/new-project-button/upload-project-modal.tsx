import { useState } from 'react'
import { Dashboard } from '@uppy/react'
import { useTranslation } from 'react-i18next'
import Notification from '@/shared/components/notification'
import { useProjectUploader } from '../../hooks/use-project-uploader'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useActiveOverallTheme } from '@/shared/hooks/use-active-overall-theme'
import {
  getUploadRefusal,
  getUploadRequest,
  maxUploadSizeInMB,
} from '@/shared/utils/upload-refusal'
import getMeta from '@/utils/meta'
import GoogleDriveUploadButton from '@/shared/components/google-drive-upload-button'
import { ZIP_MIME_TYPES } from '@/shared/utils/google-drive-picker'
import { ProjectZip, readProjectZips } from '../../util/project-zips'

import '@uppy/core/dist/style.css'
import '@uppy/dashboard/dist/style.css'

// Limits on a download of several projects. Its projects are uploaded one at a
// time, and each must also be under the limit on a single upload.
const MAX_PROJECTS = 100
const MAX_TOTAL_UPLOADS = 10

function UploadProjectModal({
  onHide,
  openProject,
  onProjectZips,
}: {
  onHide: () => void
  openProject: (id: string) => void
  // Takes over when the file is a download of several projects
  onProjectZips?: (file: Blob, zips: ProjectZip[]) => void
}) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const uppyTheme = useActiveOverallTheme('themed-modals')

  // The server explains a refused upload (for example, a full storage quota)
  // in the error field, already translated. A proxy in front of it refuses
  // with an HTML page instead: 413 when the file is too large, 403 when its
  // security filter matched the file.
  const [error, setError] = useState<string | null>(null)
  const maxSizeMB = maxUploadSizeInMB(
    getMeta('ol-ExposedSettings').maxUploadSize
  )

  const { maxUploadSize } = getMeta('ol-ExposedSettings')
  const maxTotalSize = maxUploadSize * MAX_TOTAL_UPLOADS

  const uploadTooLargeText = () =>
    t('upload_too_large_max_size', { size: maxUploadSizeInMB(maxUploadSize) })

  const isSingleProject = async (file: Blob) => {
    const zips = await readProjectZips(file).catch(() => null)
    if (!zips) {
      if (maxUploadSize && file.size > maxUploadSize) {
        setError(uploadTooLargeText())
        return false
      }
      return true
    }
    const totalSize = zips.reduce((total, zip) => total + zip.size, 0)
    if (zips.length > MAX_PROJECTS) {
      setError(t('import_projects_too_many', { max: MAX_PROJECTS }))
    } else if (maxTotalSize && totalSize > maxTotalSize) {
      setError(
        t('import_projects_too_large', {
          size: maxUploadSizeInMB(maxTotalSize),
        })
      )
    } else {
      onProjectZips?.(file, zips)
    }
    return false
  }

  const uppy = useProjectUploader({
    endpoint: '/project/new/upload',
    allowedFileTypes: ['.zip'],
    onSuccess: openProject,
    onError: (response, uploadError) => {
      const refusal = getUploadRefusal(
        response?.status,
        getUploadRequest(uploadError)
      )
      switch (refusal) {
        case 'upload-blocked-by-network':
          setError(t('upload_blocked_by_network_filter'))
          return
        case 'upload-too-large':
          setError(uploadTooLargeText())
          return
      }
      const message = response?.body?.error
      setError(
        typeof message === 'string' && message ? message : t('upload_failed')
      )
    },
    onFileAdded: () => setError(null),
    ...(onProjectZips && {
      maxFileSize: maxTotalSize,
      shouldUpload: isSingleProject,
    }),
  })

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="upload-project-modal"
      backdrop="static"
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>{t('upload_zipped_project')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {error && (
          <Notification
            type="error"
            content={error}
            ariaLive="polite"
            className="mb-3"
          />
        )}
        <Dashboard
          uppy={uppy}
          proudlyDisplayPoweredByUppy={false}
          showLinkToFileUploadResult={false}
          hideUploadButton
          showSelectedFiles={false}
          height={300}
          note={
            maxSizeMB
              ? t('maximum_file_size_mb', { size: maxSizeMB })
              : undefined
          }
          locale={{
            strings: {
              browseFiles: 'Select a .zip file',
              dropPasteFiles: '%{browseFiles} or \n\n drag a .zip file',
            },
          }}
          className="project-list-upload-project-modal-uppy-dashboard"
          theme={uppyTheme}
        />
        <GoogleDriveUploadButton
          uppy={uppy}
          mimeTypes={ZIP_MIME_TYPES}
          className="mt-3"
        />
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onHide}>
          {t('cancel')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default UploadProjectModal
