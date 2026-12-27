import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import Notification from '@/shared/components/notification'
import { FullSizeLoadingSpinner } from '@/shared/components/loading-spinner'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import useAsync from '@/shared/hooks/use-async'
import { debugConsole } from '@/utils/debugging'
import { GetProjectsResponseBody } from '../../../../../../types/project/dashboard/api'
import { getProjects } from '../../util/api'
import { findExistingProjects, ProjectZip } from '../../util/project-zips'

export type ImportSelection = {
  zips: ProjectZip[]
  copyZips?: ReadonlySet<ProjectZip>
}

type ExistingProjectsModalProps = {
  zips: ProjectZip[]
  onHide: () => void
  // Called with the projects to import. Must be stable.
  onChoose: (selection: ImportSelection) => void
}

// Lists the projects of a download that the user already has here, by name, and
// skips them unless the user wants a second copy. Goes straight on when there
// are none.
function ExistingProjectsModal({
  zips,
  onHide,
  onChoose,
}: ExistingProjectsModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const { data, isError, isLoading, runAsync } =
    useAsync<GetProjectsResponseBody>()
  // The projects to import although they exist
  const [again, setAgain] = useState<ReadonlySet<ProjectZip>>(new Set())
  // Keeps the modal mounted while retrying so focus stays on "Try again"
  const [retrying, setRetrying] = useState(false)

  // Asks the server: the list on the page is as old as the page
  const load = useCallback(() => {
    runAsync(getProjects({ by: 'lastUpdated', order: 'desc' })).catch(
      debugConsole.error
    )
  }, [runAsync])

  const retry = () => {
    if (isLoading) return
    setRetrying(true)
    load()
  }

  useEffect(load, [load])

  const existing = data && findExistingProjects(zips, data.projects)
  const noneExist = existing?.every(project => !project)

  useEffect(() => {
    if (noneExist) onChoose({ zips })
  }, [noneExist, onChoose, zips])

  if ((!isError && !retrying && !existing) || noneExist) {
    return <FullSizeLoadingSpinner delay={500} />
  }

  const chosen = existing
    ? zips.filter((zip, index) => !existing[index] || again.has(zip))
    : []
  const duplicates = existing ? zips.filter((_, index) => existing[index]) : []

  const setSkipped = (changed: ProjectZip[], skipped: boolean) =>
    setAgain(current => {
      const next = new Set(current)
      for (const zip of changed) {
        if (skipped) next.delete(zip)
        else next.add(zip)
      }
      return next
    })

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="existing-projects-modal"
      backdrop="static"
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>{t('import_projects_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {existing ? (
          <>
            <p>{t('import_projects_existing')}</p>
            {duplicates.length > 1 && (
              <OLFormCheckbox
                id="skip-all-existing-projects"
                className="mb-2"
                label={t('import_projects_skip_all')}
                checked={again.size === 0}
                onChange={event => setSkipped(duplicates, event.target.checked)}
              />
            )}
            <ul className="list-unstyled">
              {zips.map((zip, index) => {
                const project = existing[index]
                return project ? (
                  // Two projects can have the same name
                  <li
                    key={index}
                    className="d-flex flex-wrap align-items-baseline gap-2"
                  >
                    <OLFormCheckbox
                      id={`skip-existing-project-${index}`}
                      className="form-checkbox mw-100"
                      style={{ minWidth: 0 }}
                      label={
                        <span className="text-break" translate="no">
                          {zip.name}
                        </span>
                      }
                      checked={!again.has(zip)}
                      onChange={event =>
                        setSkipped([zip], event.target.checked)
                      }
                    />
                    <a
                      className="small flex-shrink-0"
                      href={`/project/${project.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${t('open_project')}: ${project.name}`}
                    >
                      {t('open_project')}
                    </a>
                  </li>
                ) : null
              })}
            </ul>
            <p className="mb-0" aria-live="polite">
              {t('import_projects_count', {
                selected: chosen.length,
                total: zips.length,
              })}
            </p>
          </>
        ) : (
          <Notification
            type="error"
            content={t('import_projects_check_failed')}
            ariaLive="polite"
          />
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onHide}>
          {t('cancel')}
        </OLButton>
        {existing ? (
          <OLButton
            variant="primary"
            disabled={chosen.length === 0}
            onClick={() => onChoose({ zips: chosen, copyZips: again })}
          >
            {t('import')}
          </OLButton>
        ) : (
          <OLButton variant="primary" onClick={retry} aria-busy={isLoading}>
            {t('reconnect')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

export default ExistingProjectsModal
