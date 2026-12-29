import { useTranslation } from 'react-i18next'
import {
  ShareProjectContextValue,
  useShareProjectContext,
} from '@/features/share-project-modal/components/share-project-modal'

function ErrorMessage({ error }: Pick<ShareProjectContextValue, 'error'>) {
  const { t } = useTranslation()
  const { errorEmail } = useShareProjectContext()
  switch (error) {
    case 'cannot_invite_non_user':
      return <>{t('cannot_invite_non_user')}</>

    case 'cannot_verify_user_not_robot':
      return <>{t('cannot_verify_user_not_robot')}</>

    case 'cannot_invite_self':
      return <>{t('cannot_invite_self')}</>

    case 'invalid_email':
      return (
        <>
          {errorEmail
            ? t('email_address_named_is_invalid', { email: errorEmail })
            : t('invalid_email')}
        </>
      )

    case 'incomplete_email':
      return <>{t('enter_a_full_email_address')}</>

    case 'too_many_requests':
      return <>{t('too_many_requests')}</>

    case 'invite_expired':
      return <>{t('invite_expired')}</>

    case 'invite_resend_limit_hit':
      return <>{t('invite_resend_limit_hit')}</>

    default:
      return <>{t('generic_something_went_wrong')}</>
  }
}

export default ErrorMessage
