import { useTranslation } from 'react-i18next'
import getMeta from '@/utils/meta'

export default function AdminSidebarNav() {
  const { t } = useTranslation()
  const nav = getMeta('ol-navbar')
  const path = window.location.pathname
  const item = (href: string, label: string, active: boolean, nested = false) => (
    <a
      className={`admin-shell-link${nested ? ' admin-shell-sub-link' : ''}${active ? ' active' : ''}`}
      href={href}
      aria-current={active ? 'page' : undefined}
    >
      {label}
    </a>
  )
  return (
    <>
      <nav className="admin-shell-nav" aria-label={t('admin_pages')}>
        {item('/admin', t('manage_site'), path === '/admin')}
        {item(
          '/admin/capacity',
          t('capacity_and_usage'),
          path === '/admin/capacity',
          true
        )}
        {item(
          '/admin/active-projects',
          t('active_projects'),
          path === '/admin/active-projects',
          true
        )}
        {nav.canDisplayAdminMenu &&
          item('/admin/user', t('manage_users'), path === '/admin/user')}
        {nav.canDisplayProjectUrlLookup &&
          item('/admin/project', t('manage_projects'), path === '/admin/project')}
      </nav>
      <div className="admin-shell-divider" role="separator" />
    </>
  )
}
