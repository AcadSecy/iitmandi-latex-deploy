import { describe, expect, it } from 'vitest'
import path from 'node:path'
import pug from 'pug'

describe('admin shell view', () => {
  it('renders shared navigation and marks the current section', () => {
    const locals = {
      hasAdminAccess: () => true,
      hasAdminCapability: () => true,
      hasFeature: () => false,
      canRedirectToAdminDomain: () => false,
      getSessionUser: () => ({}),
      settings: {
        adminPrivilegeAvailable: true,
        appName: 'Test',
        nav: {},
        i18n: { subdomainLang: {} },
      },
      nav: {
        header_extras: [],
        left_footer: [],
        right_footer: [],
      },
      isWebsiteRedesign: true,
      translate: key => key,
    }
    const html = pug.render(
      `include modules/admin-tools/app/views/_admin-shell.pug\n+admin-shell('capacity')`,
      {
        ...locals,
        basedir: path.resolve('.'),
        filename: path.resolve('admin-shell-test.pug'),
      }
    )
    expect(html).toContain('href="/admin/capacity" aria-current="page"')
    expect(html).toContain('href="/admin/user"')
    expect(html).toContain('href="/admin/project"')
    expect(html).toContain('class="admin-shell-sidebar-footer"')
    expect(html).toContain('class="admin-shell-link" href="/user/settings"')
    expect(html).toContain('class="admin-shell-main"')
  })
})
