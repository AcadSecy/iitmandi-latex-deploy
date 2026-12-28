import type {
  FooterItem,
  FooterMetadata,
} from '@/shared/components/types/footer-metadata'
import OLRow from '@/shared/components/ol/ol-row'
import LanguagePicker from '@/shared/components/language-picker'
import getMeta from '@/utils/meta.ts'
import React from 'react'

function FooterItemLi({
  text,
  translatedText,
  url: href,
  class: className,
  label,
}: FooterItem) {
  const textToDisplay = translatedText || text
  const hasMarkup = /<[^>]+>/.test(textToDisplay)

  if (!href) {
    return hasMarkup ? (
      <li dangerouslySetInnerHTML={{ __html: textToDisplay }} />
    ) : (
      <li>{textToDisplay}</li>
    )
  }

  const linkProps = {
    href,
    className,
    'aria-label': label,
  }

  return (
    <li>
      {hasMarkup ? (
        <a {...linkProps} dangerouslySetInnerHTML={{ __html: textToDisplay }} />
      ) : (
        <a {...linkProps}>{textToDisplay}</a>
      )}
    </li>
  )
}

function Separator() {
  return (
    <li aria-hidden="true" className="text-muted">
      <strong>|</strong>
    </li>
  )
}

function ThinFooter({
  showPoweredBy,
  subdomainLang,
  leftItems,
  rightItems,
}: FooterMetadata) {
  const { appName } = getMeta('ol-ExposedSettings')
  const showLanguagePicker = Boolean(
    subdomainLang && Object.keys(subdomainLang).length > 1
  )

  const hasCustomLeftNav = Boolean(leftItems && leftItems.length > 0)

  return (
    <footer className="site-footer">
      <div className="site-footer-content d-print-none">
        <OLRow>
          <ul className="site-footer-items col-lg-9">
            {showPoweredBy ? (
              <>
                <li>{appName}</li>
                {showLanguagePicker || hasCustomLeftNav ? <Separator /> : null}
              </>
            ) : null}
            {showLanguagePicker ? (
              <>
                <li>
                  <LanguagePicker showHeader />
                </li>
                {hasCustomLeftNav ? <Separator /> : null}
              </>
            ) : null}
            {leftItems?.map(item => (
              <FooterItemLi key={item.text} {...item} />
            ))}
          </ul>
          <ul className="site-footer-items col-lg-3 text-end">
            {/* AGPL: every user must be able to get the source */}
            <li>
              <a href="/license">License and source code</a>
            </li>
            {rightItems?.map(item => (
              <FooterItemLi key={item.text} {...item} />
            ))}
          </ul>
        </OLRow>
      </div>
    </footer>
  )
}

export default ThinFooter
