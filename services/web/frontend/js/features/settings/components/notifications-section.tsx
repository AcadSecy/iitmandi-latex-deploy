import { useTranslation } from 'react-i18next'

function NotificationsSection() {
  const { t } = useTranslation()

  return (
    <>
      <h2 className="h3">{t('email_preferences')}</h2>
      <a href="/user/notification-preferences">
        {t('manage_email_preferences')}
      </a>
    </>
  )
}

export default NotificationsSection
