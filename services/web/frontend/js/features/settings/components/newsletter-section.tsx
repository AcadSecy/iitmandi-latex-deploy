import { useTranslation } from 'react-i18next'

function NewsletterSection() {
  const { t } = useTranslation()

  return (
    <>
      <h2 className="h3">{t('newsletter')}</h2>
      <a href="/user/email-preferences">{t('manage_newsletter')}</a>
    </>
  )
}

export default NewsletterSection
