import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

/** The name of a kind of card; one that only the notes know keeps its name */
export function useKindName() {
  const { t } = useTranslation()
  return useCallback(
    (kind: string) => {
      switch (kind) {
        case 'definition':
          return t('revision_cards_definition')
        case 'theorem':
          return t('revision_cards_theorem')
        case 'lemma':
          return t('revision_cards_lemma')
        case 'corollary':
          return t('revision_cards_corollary')
        case 'proposition':
          return t('revision_cards_proposition')
        case 'example':
          return t('revision_cards_example')
        case 'remark':
          return t('revision_cards_remark')
        case 'block':
          return t('revision_cards_block')
        case 'term':
          return t('revision_cards_term')
        case 'equation':
          return t('revision_cards_equation')
        default:
          return kind
      }
    },
    [t]
  )
}
