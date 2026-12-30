import SecuritySection from '@/features/settings/components/security-section'
import { ElementType, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import getMeta from '../../../utils/meta'
import EmailsSection from './emails-section'
import AccountInfoSection from './account-info-section'
import ManagedAccountAlert from './managed-account-alert'
import PasswordSection from './password-section'
import LinkingSection from './linking-section'
import BetaProgramSection from './beta-program-section'
import LabsProgramSection from './labs-program-section'
import SessionsSection from './sessions-section'
import NewsletterSection from './newsletter-section'
import LeaveSection from './leave-section'
import * as eventTracking from '../../../infrastructure/event-tracking'
import { UserProvider } from '../../../shared/context/user-context'
import { SSOProvider } from '../context/sso-context'
import useWaitForI18n from '../../../shared/hooks/use-wait-for-i18n'
import { I18nLoadError } from '@/shared/components/i18n-load-error'
import useScrollToIdOnLoad from '../../../shared/hooks/use-scroll-to-id-on-load'
import { SSOAlert } from './emails/sso-alert'
import OLRow from '@/shared/components/ol/ol-row'
import OLCol from '@/shared/components/ol/ol-col'
import OLPageContentCard from '@/shared/components/ol/ol-page-content-card'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import NotificationsSection from './notifications-section'
import importOverleafModules from '../../../../macros/import-overleaf-module.macro'

// Extra sections from modules, e.g. storage use (modules/storage-quota)
const settingsEntries = importOverleafModules('settingsEntries') as {
  import: { default: ElementType }
  path: string
}[]

function SettingsPageRoot() {
  const { isReady, error } = useWaitForI18n()
  useScrollToIdOnLoad()

  useEffect(() => {
    eventTracking.sendMB('settings-view')
  }, [])

  return (
    <div className="container">
      {error ? <I18nLoadError /> : isReady ? <SettingsPageContent /> : null}
    </div>
  )
}

const sectionClass = 'border rounded mb-3 p-3'

function SettingsPageContent() {
  const { t } = useTranslation()
  const { isOverleaf, labsEnabled } = getMeta('ol-ExposedSettings')
  const inNotificationsSplitTest = isSplitTestEnabled('email-notifications')
  return (
    <UserProvider>
      <OLPageContentCard className="account-settings-card">
        <div className="page-header">
          <h1>{t('account_settings')}</h1>
        </div>
        <div>
          <ManagedAccountAlert />
          <EmailsSection />
          <SSOAlert />
          <OLRow>
            <OLCol lg={8}>
              <div className={sectionClass}>
                <AccountInfoSection />
              </div>
            </OLCol>
            <OLCol lg={4}>
              <div className={sectionClass}>
                <PasswordSection />
              </div>
              <div className={sectionClass}>
                <SessionsSection />
              </div>
            </OLCol>
          </OLRow>
          <SecuritySection />
          <SSOProvider>
            <LinkingSection />
          </SSOProvider>
          {isOverleaf ? (
            <>
              <BetaProgramSection />
              <hr />
            </>
          ) : null}
          {labsEnabled ? (
            <>
              <LabsProgramSection />
            </>
          ) : null}
          {settingsEntries.map(({ import: { default: Entry }, path }) => (
            <Entry key={path} />
          ))}
          {isOverleaf ? (
            <>
              <hr />
              {inNotificationsSplitTest ? (
                <NotificationsSection />
              ) : (
                <NewsletterSection />
              )}
              <hr />
              <LeaveSection />
            </>
          ) : null}
        </div>
      </OLPageContentCard>
    </UserProvider>
  )
}

export default SettingsPageRoot
