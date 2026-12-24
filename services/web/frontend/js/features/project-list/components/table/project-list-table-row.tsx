import { memo, useCallback, MouseEvent } from 'react'
import classNames from 'classnames'
import InlineTags from './cells/inline-tags'
import OwnerCell from './cells/owner-cell'
import LastUpdatedCell from './cells/last-updated-cell'
import ActionsCell from './cells/actions-cell'
import ActionsDropdown from '../dropdown/actions-dropdown'
import { getOwnerName } from '../../util/project'
import { Project } from '../../../../../../types/project/dashboard/api'
import { ProjectCheckbox } from './project-checkbox'
import { ProjectListOwnerName } from '@/features/project-list/components/table/project-list-owner-name'
import { useLocation } from '@/shared/hooks/use-location'

// Clicks on these keep their own behaviour instead of opening the project
const INTERACTIVE =
  'a, button, input, label, select, textarea, [role="button"], [role="checkbox"], [role="menu"], [role="menuitem"], .dropdown-menu'

type ProjectListTableRowProps = {
  project: Project
  selected: boolean
}
function ProjectListTableRow({ project, selected }: ProjectListTableRowProps) {
  const ownerName = getOwnerName(project)
  const { assign } = useLocation()
  const projectUrl = `/project/${project.id}`

  // A click anywhere in the row opens the project, like a click on its name.
  // The name stays the row's only link, for keyboards and screen readers.
  const openFromRow = useCallback(
    (event: MouseEvent<HTMLTableRowElement>, newTab: boolean) => {
      const target = event.target as HTMLElement
      if (
        event.defaultPrevented ||
        // React passes on clicks from dialogs and menus that the row's
        // buttons open elsewhere in the page; only clicks in the row count
        !event.currentTarget.contains(target) ||
        target.closest(INTERACTIVE)
      ) {
        return
      }
      // Selecting text in the row, to copy a name, does not open the project
      if (window.getSelection()?.toString()) {
        return
      }
      if (newTab) {
        window.open(projectUrl, '_blank', 'noopener')
      } else {
        assign(projectUrl)
      }
    },
    [assign, projectUrl]
  )

  const handleClick = useCallback(
    (event: MouseEvent<HTMLTableRowElement>) =>
      openFromRow(event, event.ctrlKey || event.metaKey || event.shiftKey),
    [openFromRow]
  )

  const handleAuxClick = useCallback(
    (event: MouseEvent<HTMLTableRowElement>) => {
      if (event.button === 1) {
        openFromRow(event, true)
      }
    },
    [openFromRow]
  )

  return (
    <tr
      className={classNames('project-list-row', {
        'table-active': selected,
      })}
      data-project-id={project.id}
      onClick={handleClick}
      onAuxClick={handleAuxClick}
    >
      <td className="dash-cell-checkbox d-none d-md-table-cell">
        <ProjectCheckbox projectId={project.id} projectName={project.name} />
      </td>
      <td className="dash-cell-name">
        <a href={projectUrl} translate="no">
          {project.name}
        </a>{' '}
        <InlineTags className="d-none d-md-inline" projectId={project.id} />
      </td>
      <td className="dash-cell-date-owner pb-0 d-md-none">
        <LastUpdatedCell project={project} />
        {ownerName ? <ProjectListOwnerName ownerName={ownerName} /> : null}
      </td>
      <td className="dash-cell-owner d-none d-md-table-cell">
        <OwnerCell project={project} />
      </td>
      <td className="dash-cell-date d-none d-md-table-cell">
        <LastUpdatedCell project={project} />
      </td>
      <td className="dash-cell-tag pt-0 d-md-none">
        <InlineTags projectId={project.id} />
      </td>
      <td className="dash-cell-actions">
        <div className="d-none d-lg-block">
          <ActionsCell project={project} />
        </div>
        <div className="d-lg-none">
          <ActionsDropdown project={project} />
        </div>
      </td>
    </tr>
  )
}
export default memo(ProjectListTableRow)
