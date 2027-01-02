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
import { retryImport } from '@/utils/retry-import'
import { ProjectZip } from '../../util/project-zips'
import ExistingProjectsModal, {
  ImportSelection,
} from './existing-projects-modal'
import ImportProjectsModal from './import-projects-modal'

const UploadProjectForm = lazy(() =>
  retryImport(() => import('./upload-project-form'))
)

// Overleaf's own instructions, for when its menus change
const OVERLEAF_DOWNLOAD_HELP_URL =
  'https://docs.overleaf.com/managing-projects-and-files/downloading-a-project'

type ImportFromOverleafModalProps = {
  onHide: () => void
  openProject: (projectId: string) => void
}

// Shows the download steps next to the upload box. A download of several
// projects goes through the existing-project review before the batch import.
function ImportFromOverleafModal({
  onHide,
  openProject,
}: ImportFromOverleafModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const maxSize = maxUploadSizeInMB(getMeta('ol-ExposedSettings').maxUploadSize)
  const [download, setDownload] = useState<{
    file: Blob
    zips: ProjectZip[]
  } | null>(null)
  const [selection, setSelection] = useState<ImportSelection | null>(null)

  if (download && selection) {
    return (
      <ImportProjectsModal
        file={download.file}
        {...selection}
        onHide={onHide}
      />
    )
  }
  if (download) {
    return (
      <ExistingProjectsModal
        zips={download.zips}
        onHide={onHide}
        onChoose={setSelection}
      />
    )
  }

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="import-from-overleaf-modal"
      size="lg"
      backdrop="static"
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>{t('import_from_overleaf_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <p>{t('import_from_overleaf_intro')}</p>
        <div className="import-from-overleaf">
          <div>
            <h3 className="import-from-overleaf-heading">
              {t('import_from_overleaf_one_project')}
            </h3>
            <p>
              <Trans
                i18nKey="import_from_overleaf_step_download"
                components={[<strong />]} // eslint-disable-line react/jsx-key
              />
            </p>
            <h3 className="import-from-overleaf-heading">
              {t('import_from_overleaf_several_projects')}
            </h3>
            <p>
              <Trans
                i18nKey="import_from_overleaf_projects_page"
                components={[<strong />]} // eslint-disable-line react/jsx-key
              />
            </p>
            <p className="small mb-0">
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
          </div>
          <div>
            <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
              <UploadProjectForm
                openProject={openProject}
                onProjectZips={(file, zips) => setDownload({ file, zips })}
              />
            </Suspense>
          </div>
        </div>
        <p className="small mt-3 mb-0">
          {maxSize ? (
            <span>
              {t('import_from_overleaf_size_limit', { size: maxSize })}{' '}
            </span>
          ) : null}
          <span>{t('import_from_overleaf_files_only')}</span>
        </p>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onHide}>
          {t('cancel')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default ImportFromOverleafModal
