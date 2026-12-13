import { ChangeEvent, memo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useProjectListContext } from '@/features/project-list/context/project-list-context'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'

export const ProjectCheckbox = memo<{ projectId: string; projectName: string }>(
  ({ projectId, projectName }) => {
    const { t } = useTranslation()
    const { selectedProjectIds, setProjectSelected } = useProjectListContext()

    const handleCheckboxChange = useCallback(
      (event: ChangeEvent<HTMLInputElement>) => {
        // React reports a checkbox change with the click that made it, which
        // says whether Shift was held
        const extendRange = Boolean(
          (event.nativeEvent as Partial<MouseEvent>).shiftKey
        )
        setProjectSelected(projectId, event.target.checked, extendRange)
        if (extendRange) {
          // Shift-click also selects the page text between the two clicks
          window.getSelection()?.removeAllRanges()
        }
      },
      [projectId, setProjectSelected]
    )

    return (
      <OLFormCheckbox
        autoComplete="off"
        onChange={handleCheckboxChange}
        checked={selectedProjectIds.has(projectId)}
        aria-label={t('select_project', { project: projectName })}
        data-project-id={projectId}
      />
    )
  }
)

ProjectCheckbox.displayName = 'ProjectCheckbox'
