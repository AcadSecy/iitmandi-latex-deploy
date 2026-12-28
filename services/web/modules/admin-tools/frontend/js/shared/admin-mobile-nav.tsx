import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import getMeta from '@/utils/meta'

export default function AdminMobileNav() {
  const { t } = useTranslation()
  const nav = getMeta('ol-navbar')
  const path = window.location.pathname
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    navRef.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [path])
  const item = (href: string, label: string) => (
    <a
      className={`admin-shell-link${path === href ? ' active' : ''}`}
      href={href}
      aria-current={path === href ? 'page' : undefined}
    >
      {label}
    </a>
  )
  return (
    <nav ref={navRef} className="admin-mobile-nav d-md-none" aria-label={t('admin_pages')}>
      {item('/admin', t('manage_site'))}
      {item('/admin/capacity', t('capacity_short'))}
      {item('/admin/active-projects', t('active_projects'))}
      {nav.canDisplayAdminMenu && item('/admin/user', t('manage_users'))}
      {nav.canDisplayProjectUrlLookup &&
        item('/admin/project', t('manage_projects'))}
    </nav>
  )
}
