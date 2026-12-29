import { render } from '@testing-library/react'
import { expect } from 'chai'
import ThinFooter from '../../../../frontend/js/shared/components/footer/thin-footer'

describe('<ThinFooter />', function () {
  let originalSettings: Record<string, unknown>

  beforeEach(function () {
    originalSettings = window.metaAttributesCache.get('ol-ExposedSettings')
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', originalSettings)
  })

  it('renders raw HTML image tags in footer items without a URL', function () {
    const { container } = render(
      <ThinFooter
        showThinFooter
        showPoweredBy={false}
        subdomainLang={{}}
        translatedLanguages={{}}
        leftItems={[{ text: '<img src="/test-logo.png" alt="Logo" />' }]}
        rightItems={[]}
      />
    )

    expect(container.querySelector('footer.site-footer img[alt="Logo"]')).to
      .exist
  })

  it('renders raw HTML inside a footer link when URL is provided', function () {
    const { container } = render(
      <ThinFooter
        showThinFooter
        showPoweredBy={false}
        subdomainLang={{}}
        translatedLanguages={{}}
        leftItems={[
          {
            text: '<img src="/test-logo.png" alt="Logo" />',
            url: '/foo',
          },
        ]}
        rightItems={[]}
      />
    )

    expect(
      container.querySelector(
        'footer.site-footer a[href="/foo"] img[alt="Logo"]'
      )
    ).to.exist
  })

  it('links to the license and source page, even without the app name', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalSettings,
      appName: '',
    })

    const { container } = render(
      <ThinFooter
        showThinFooter
        showPoweredBy={false}
        subdomainLang={{}}
        translatedLanguages={{}}
        leftItems={[]}
        rightItems={[]}
      />
    )

    const link = container.querySelector(
      'footer.site-footer a[href="/license"]'
    )
    expect(link).to.exist
    expect(link?.textContent).to.equal('License and source code')
  })
})
