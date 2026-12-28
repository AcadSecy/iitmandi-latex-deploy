import { useTranslation } from 'react-i18next'
import { usePersistedResize } from '@/shared/hooks/use-resize'
import SidebarFilters from './sidebar-filters'
import CreateAccountButton from '../create-account-button'
import { useScrolled } from '@/features/project-list/components/sidebar/use-scroll'
import AdminSidebarNav from '../../../shared/admin-sidebar-nav'

function SidebarDsNav() {
  const { t } = useTranslation()
  const { mousePos, getHandleProps, getTargetProps } = usePersistedResize({
    name: 'users-and-projects-sidebar',
  })
  const { containerRef, scrolledDown } = useScrolled()
  return (
    <div
      className="user-list-sidebar-wrapper-react admin-shell-sidebar d-none d-md-flex"
      {...getTargetProps({
        style: {
          ...(mousePos?.x && { flexBasis: `${mousePos.x}px` }),
        },
      })}
    >
      <nav className="flex-grow flex-shrink" aria-label={t('user_categories')}>
        <AdminSidebarNav />
        <CreateAccountButton
          id="create-account-button-sidebar"
          className={scrolledDown ? 'show-shadow' : undefined}
        />
        <div
          className="user-list-sidebar-scroll"
          ref={containerRef}
          data-testid="user-list-sidebar-scroll"
        >
          <SidebarFilters />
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
