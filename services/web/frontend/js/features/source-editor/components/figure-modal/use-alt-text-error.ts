import { useTranslation } from 'react-i18next'
import { altTextProblem } from '../../utils/figure-modal-alt-text'

/** Why the alt text can't be inserted, as a message, or null if it can */
export function useAltTextError(altText: string) {
  const { t } = useTranslation()
  switch (altTextProblem(altText)) {
    case 'unbalanced-braces':
      return t('figure_alt_text_unbalanced_braces')
    case 'trailing-backslash':
      return t('figure_alt_text_trailing_backslash')
    default:
      return null
  }
}
