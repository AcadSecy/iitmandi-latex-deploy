import { lazy, Suspense, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { FullSizeLoadingSpinner } from '@/shared/components/loading-spinner'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { maxUploadSizeInMB } from '@/shared/utils/upload-refusal'
import getMeta from '@/utils/meta'
import { ProjectZip } from '../../util/project-zips'
import ExistingProjectsModal from './existing-projects-modal'
import ImportProjectsModal from './import-projects-modal'

const UploadProjectModal = lazy(() => import('./upload-project-modal'))

// Overleaf's own instructions, for when its menus change
const OVERLEAF_DOWNLOAD_HELP_URL =
  'https://docs.overleaf.com/managing-projects-and-files/downloading-a-project'

type ImportFromOverleafModalProps = {
  onHide: () => void
  openProject: (projectId: string) => void
}

// Explains how to download a project from overleaf.com as a .zip file, then
// hands over to the Upload Zipped Project dialog. When the file is a download
// of several projects, ExistingProjectsModal asks about those the user already
// has, and ImportProjectsModal imports the rest. Nothing is fetched from
// Overleaf: the user downloads the file and uploads it here.
function ImportFromOverleafModal({
  onHide,
  openProject,
}: ImportFromOverleafModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const [showUpload, setShowUpload] = useState(false)
  const [download, setDownload] = useState<{
    file: Blob
    zips: ProjectZip[]
  } | null>(null)
  const [chosenZips, setChosenZips] = useState<ProjectZip[] | null>(null)
  const maxSize = maxUploadSizeInMB(getMeta('ol-ExposedSettings').maxUploadSize)

  if (download && chosenZips) {
    return (
      <ImportProjectsModal
        file={download.file}
        zips={chosenZips}
        onHide={onHide}
      />
    )
  }

  if (download) {
    return (
      <ExistingProjectsModal
        zips={download.zips}
        onHide={onHide}
        onChoose={setChosenZips}
      />
    )
  }

  if (showUpload) {
    return (
      <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
        <UploadProjectModal
          onHide={onHide}
          openProject={openProject}
          onProjectZips={(file, zips) => setDownload({ file, zips })}
        />
      </Suspense>
    )
  }

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="import-from-overleaf-modal"
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>{t('import_from_overleaf_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <p>{t('import_from_overleaf_intro')}</p>
        <ol>
          <li>{t('import_from_overleaf_step_open')}</li>
          <li>
            <Trans
              i18nKey="import_from_overleaf_step_download"
              components={[<strong />]} // eslint-disable-line react/jsx-key
            />
          </li>
          <li>
            <Trans
              i18nKey="import_from_overleaf_step_upload"
              components={[<strong />]} // eslint-disable-line react/jsx-key
            />
          </li>
        </ol>
        {maxSize ? (
          <p>{t('import_from_overleaf_size_limit', { size: maxSize })}</p>
        ) : null}
        <p>
          <Trans
            i18nKey="import_from_overleaf_projects_page"
            components={[<strong />]} // eslint-disable-line react/jsx-key
          />
        </p>
        <p>{t('import_from_overleaf_files_only')}</p>
        <p className="mb-0">
          <Trans
            i18nKey="import_from_overleaf_help"
            components={[
              // eslint-disable-next-line jsx-a11y/anchor-has-content, react/jsx-key
              <a
                href={OVERLEAF_DOWNLOAD_HELP_URL}
                target="_blank"
                rel="noopener noreferrer"
              />,
            ]}
          />
        </p>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onHide}>
          {t('cancel')}
        </OLButton>
        <OLButton variant="primary" onClick={() => setShowUpload(true)}>
          {t('upload_zip_file')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default ImportFromOverleafModal
