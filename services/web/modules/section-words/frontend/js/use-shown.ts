import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Part } from './count-sections'
import { dateOf, limitState, type Limit } from './progress'

/** How numbers, dates, parts and limits are written */
export function useShown() {
  const { t } = useTranslation()
  return useMemo(() => {
    const numbers = new Intl.NumberFormat()
    const shares = new Intl.NumberFormat(undefined, {
      style: 'percent',
      maximumFractionDigits: 0,
    })
    const short = new Intl.DateTimeFormat(undefined, {
      day: 'numeric',
      month: 'short',
    })
    const long = new Intl.DateTimeFormat(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    const number = (n: number) => numbers.format(n)
    return {
      number,
      share: (share: number) =>
        share > 0 && share < 0.005
          ? `< ${shares.format(0.01)}`
          : shares.format(share),
      date: (day: string, withYear = false) =>
        (withYear ? long : short).format(dateOf(day)),
      partName: ({ type, title }: Part) => {
        if (title) return title
        switch (type) {
          case 'front':
            return t('section_words_front')
          case 'abstract':
            return t('abstract')
          case 'acknowledgements':
            return t('section_words_acknowledgements')
          case 'rest':
            return t('section_words_rest')
          default:
            return t('section_words_untitled')
        }
      },
      limit: ({ kind, words }: Limit) =>
        kind === 'max'
          ? t('section_words_at_most_words', { words: number(words) })
          : t('section_words_at_least_words', { words: number(words) }),
      limitResult: (limit: Limit, words: number) => {
        const { state, difference } = limitState(limit, words)
        const shown = { words: number(difference) }
        if (state === 'over') return t('section_words_over', shown)
        if (state === 'open') return t('section_words_to_write', shown)
        return limit.kind === 'max'
          ? t('section_words_allowed', shown)
          : t('section_words_reached')
      },
    }
  }, [t])
}
