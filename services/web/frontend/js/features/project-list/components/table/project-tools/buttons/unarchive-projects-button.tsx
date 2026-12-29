import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import useIsMounted from '../../../../../../shared/hooks/use-is-mounted'
import { ProjectActionErrorsModal } from '../../../modals/projects-action-modal'
import { useProjectListContext } from '../../../../context/project-list-context'
import { unarchiveProject } from '../../../../util/api'

function UnarchiveProjectsButton() {
  const { selectedProjects, toggleSelectedProject, updateProjectViewData } =
    useProjectListContext()
  const { t } = useTranslation()
  const isMounted = useIsMounted()
  const [errors, setErrors] = useState<
    Array<{ projectName: string; error: Error }>
  >([])
  const [isProcessing, setIsProcessing] = useState(false)

  const handleUnarchiveProjects = async () => {
    const failed: Array<{ projectName: string; error: Error }> = []
    setIsProcessing(true)
    setErrors([])
    for (const project of selectedProjects) {
      try {
        await unarchiveProject(project.id)
        toggleSelectedProject(project.id, false)
        updateProjectViewData({ ...project, archived: false })
      } catch (error) {
        failed.push({ projectName: project.name, error: error as Error })
      }
    }
    if (isMounted.current) {
      setIsProcessing(false)
      setErrors(failed)
    }
  }

  return (
    <>
      <OLButton
        variant="secondary"
        onClick={handleUnarchiveProjects}
        disabled={isProcessing}
      >
        {t('untrash')}
      </OLButton>
      <ProjectActionErrorsModal errors={errors} onClose={() => setErrors([])} />
    </>
  )
}

export default memo(UnarchiveProjectsButton)
