const PAGE_VARIANTS = [
  { name: 'project list', className: 'project-ds-nav-page website-redesign' },
  {
    name: 'project trash',
    className: 'project-ds-nav-page website-redesign ds-nav-hides-top-navbar',
  },
  {
    name: 'admin user list',
    className: 'user-ds-nav-page website-redesign red-nav-bar-for-admins',
  },
] as const

describe('DS nav navbar logo', function () {
  function mountNavbar(pageClassName: string) {
    cy.mount(
      <div className={pageClassName}>
        <nav
          aria-label="Primary"
          className="navbar navbar-expand-lg navbar-default navbar-main"
        >
          <div className="navbar-container container-fluid">
            <div className="navbar-header">
              <a href="/" aria-label="IIT Mandi LaTeX" className="navbar-brand">
                <div className="navbar-logo" />
              </a>
            </div>
          </div>
        </nav>
      </div>
    )
  }

  for (const variant of PAGE_VARIANTS) {
    for (const width of [768, 1440]) {
      it(`keeps the logo inside the navbar on ${variant.name} at ${width}px`, function () {
        cy.viewport(width, 900)
        mountNavbar(variant.className)

        cy.findByRole('navigation', { name: 'Primary' }).then(navbar => {
          const navbarRect = navbar[0].getBoundingClientRect()
          const logo = navbar.find('.navbar-logo')[0]
          expect(logo).to.exist
          const logoRect = logo.getBoundingClientRect()

          expect(logoRect.height).to.be.greaterThan(0)
          expect(logoRect.top).to.be.at.least(navbarRect.top)
          expect(logoRect.bottom).to.be.at.most(navbarRect.bottom)
          expect(getComputedStyle(logo).left).to.equal('12px')
        })
      })
    }

    it(`keeps the logo inside the navbar without md offset on ${variant.name} at 390px`, function () {
      cy.viewport(390, 844)
      mountNavbar(variant.className)

      cy.findByRole('navigation', { name: 'Primary' }).then(navbar => {
        const navbarRect = navbar[0].getBoundingClientRect()
        const logo = navbar.find('.navbar-logo')[0]
        expect(logo).to.exist
        const logoRect = logo.getBoundingClientRect()

        expect(logoRect.height).to.be.greaterThan(0)
        expect(logoRect.top).to.be.at.least(navbarRect.top)
        expect(logoRect.bottom).to.be.at.most(navbarRect.bottom)
        expect(getComputedStyle(logo).position).to.equal('static')
      })
    })
  }
})
