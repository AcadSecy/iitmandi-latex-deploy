import { useTranslation } from 'react-i18next'
import { usePersistedResize } from '@/shared/hooks/use-resize'
import SidebarFilters from './sidebar-filters'
import { useUserIdentityContext } from '../../../user-list/context/user-identity-context'
import { useProjectListContext } from '../../context/project-list-context'
import { useScrolled } from '@/features/project-list/components/sidebar/use-scroll'
import AdminSidebarNav from '../../../shared/admin-sidebar-nav'

function SidebarDsNav() {
  const { t } = useTranslation()
  const { mousePos, getHandleProps, getTargetProps } = usePersistedResize({
    name: 'users-and-projects-sidebar',
  })
  const { containerRef } = useScrolled()

  const { getUserNameById } = useUserIdentityContext()
  const { projectsOwnerId } = useProjectListContext()

  const ownerName = projectsOwnerId ? getUserNameById(projectsOwnerId) : null
  const handleBack = () => {
    if (history.length > 1) {
      history.back()
    } else {
      history.replaceState({ type: 'users' }, '')
    }
  }

  return (
    <div
      className="project-list-sidebar-wrapper-react admin-shell-sidebar d-none d-md-flex"
      {...getTargetProps({
        style: {
          ...(mousePos?.x && { flexBasis: `${mousePos.x}px` }),
        },
      })}
    >
      <nav
        className="flex-grow flex-shrink"
        aria-label={t('project_categories_tags')}
      >
        <AdminSidebarNav />
        {ownerName && (
          <div className="ps-3 fs-5 fw-bold" translate="no">
            {ownerName}
          </div>
        )}
        <div
          className="project-list-sidebar-scroll"
          ref={containerRef}
          data-testid="project-list-sidebar-scroll"
        >
          <SidebarFilters />
          {projectsOwnerId && (
            <ul className="list-unstyled project-list-filters">
              <li>
                <button type="button" onClick={handleBack}>
                  {t('back_to_user_list')}
                </button>
              </li>
              <li aria-hidden="true">
                <hr />
              </li>
            </ul>
          )}
        </div>
      </nav>
      <div className="admin-shell-sidebar-footer">
        <a className="admin-shell-link" href="/user/settings">
          {t('account_settings')}
        </a>
      </div>
      <div
        {...getHandleProps({
          style: {
            position: 'absolute',
            zIndex: 1,
            top: 0,
            right: '-2px',
            height: '100%',
            width: '4px',
          },
        })}
      />
    </div>
  )
}

export default SidebarDsNav
