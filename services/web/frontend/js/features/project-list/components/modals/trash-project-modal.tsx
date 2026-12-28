import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import getMeta from '@/utils/meta'
import ProjectsActionModal from './projects-action-modal'
import ProjectsList from './projects-list'

type TrashProjectPropsModalProps = Pick<
  React.ComponentProps<typeof ProjectsActionModal>,
  'projects' | 'actionHandler' | 'showModal' | 'handleCloseModal'
>

function TrashProjectModal({
  projects,
  actionHandler,
  showModal,
  handleCloseModal,
}: TrashProjectPropsModalProps) {
  const { t } = useTranslation()
  const [projectsToDisplay, setProjectsToDisplay] = useState<typeof projects>(
    []
  )

  useEffect(() => {
    if (showModal) {
      setProjectsToDisplay(displayProjects => {
        return displayProjects.length ? displayProjects : projects
      })
    } else {
      setProjectsToDisplay([])
    }
  }, [showModal, projects])

  const rawDays = getMeta('ol-ExposedSettings')?.trashRetentionDays
  const retentionDays =
    typeof rawDays === 'number' && Number.isFinite(rawDays) && rawDays > 0
      ? rawDays
      : 0
  const listedProjects = projectsToDisplay.length ? projectsToDisplay : projects
  const hasOwned = listedProjects.some(
    project => project.accessLevel === 'owner'
  )
  const hasNotOwned = listedProjects.some(
    project => project.accessLevel !== 'owner'
  )
  const showRetentionWarning = retentionDays > 0 && hasOwned

  return (
    <ProjectsActionModal
      action="trash"
      actionHandler={actionHandler}
      title={t('trash_projects')}
      showModal={showModal}
      handleCloseModal={handleCloseModal}
      projects={projects}
    >
      <p>{t('about_to_trash_projects')}</p>
      <ProjectsList projects={projects} projectsToDisplay={projectsToDisplay} />
      <p>
        {showRetentionWarning
          ? `${t('trashing_owned_projects_retention_warning', {
              count: retentionDays,
            })}${
              hasNotOwned
                ? ` ${t('trashing_other_projects_wont_affect_collaborators')}`
                : ''
            }`
          : t('trashing_projects_wont_affect_collaborators')}{' '}
        <a href="/learn#projects" target="_blank" rel="noopener noreferrer">
          {t('find_out_more_nt')}
        </a>
      </p>
    </ProjectsActionModal>
  )
}

export default TrashProjectModal
