import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Finding, Kind } from '../checks'

/** What each check is called, and what each finding says */
export function useWords() {
  const { t } = useTranslation()
  return useMemo(() => {
    const kinds: Record<Kind, { name: string; about: string }> = {
      broken: {
        name: t('reference_check_broken'),
        about: t('reference_check_broken_about'),
      },
      'not-in-bib': {
        name: t('reference_check_not_in_bib'),
        about: t('reference_check_not_in_bib_about'),
      },
      'same-key': {
        name: t('reference_check_same_key'),
        about: t('reference_check_same_key_about'),
      },
      type: {
        name: t('reference_check_type'),
        about: t('reference_check_type_about'),
      },
      missing: {
        name: t('reference_check_missing'),
        about: t('reference_check_missing_about'),
      },
      names: {
        name: t('reference_check_names'),
        about: t('reference_check_names_about'),
      },
      year: {
        name: t('reference_check_year'),
        about: t('reference_check_year_about'),
      },
      pages: {
        name: t('reference_check_pages'),
        about: t('reference_check_pages_about'),
      },
      twice: {
        name: t('reference_check_twice'),
        about: t('reference_check_twice_about'),
      },
      shouting: {
        name: t('reference_check_shouting'),
        about: t('reference_check_shouting_about'),
      },
      small: {
        name: t('reference_check_small'),
        about: t('reference_check_small_about'),
      },
      'never-cited': {
        name: t('reference_check_never_cited'),
        about: t('reference_check_never_cited_about'),
      },
      nice: {
        name: t('reference_check_nice'),
        about: t('reference_check_nice_about'),
      },
    }
    const fields: Record<string, string> = {
      author: t('reference_check_field_author'),
      'author|editor': t('reference_check_field_author_or_editor'),
      title: t('reference_check_field_title'),
      'journal|journaltitle': t('reference_check_field_journal'),
      'year|date': t('reference_check_field_year'),
      'year|date|urldate': t('reference_check_field_year'),
      volume: t('reference_check_field_volume'),
      publisher: t('reference_check_field_publisher'),
      booktitle: t('reference_check_field_booktitle'),
      pages: t('reference_check_field_pages'),
      'pages|eid|number|doi': t('reference_check_field_pages'),
      'pages|doi|eid': t('reference_check_field_pages'),
      'chapter|pages|booktitle': t('reference_check_field_chapter'),
      'school|institution': t('reference_check_field_school'),
      institution: t('reference_check_field_institution'),
      number: t('reference_check_field_number'),
      'number|url': t('reference_check_field_number'),
      url: t('reference_check_field_url'),
      'url|howpublished|doi|note|eprint': t('reference_check_field_url'),
      note: t('reference_check_field_note'),
      'organization|author': t('reference_check_field_organization'),
      'author|editor|organization': t('reference_check_field_organization'),
      'author|editor|organization|howpublished|publisher|url': t(
        'reference_check_field_anyone'
      ),
    }
    const reasons: Record<NonNullable<Finding['why']>, string> = {
      doi: t('reference_check_why_doi'),
      title: t('reference_check_why_title'),
      future: t('reference_check_why_future'),
      old: t('reference_check_why_old'),
      'no-year': t('reference_check_why_no_year'),
      backwards: t('reference_check_why_backwards'),
      short: t('reference_check_why_short'),
      sign: t('reference_check_why_sign'),
      half: t('reference_check_why_half'),
    }
    const say = (finding: Finding) => {
      const { kind, fields: missing, others, why, now, better, words } = finding
      if (missing) {
        return t('reference_check_say_missing', {
          fields: missing.map(names => fields[names] ?? names).join(', '),
        })
      }
      if (kind === 'not-in-bib') {
        const other = others?.[0]
        if (!other) return t('reference_check_say_not_in_bib')
        return other.key === finding.key
          ? t('reference_check_say_other_file', { file: other.place.path })
          : t('reference_check_say_meant', { key: other.key })
      }
      if (kind === 'same-key') {
        return t('reference_check_say_same_key', {
          place: `${others![0].place.path}:${others![0].place.line}`,
        })
      }
      if (kind === 'type') {
        return better
          ? t('reference_check_say_type', { now, better: `@${better}` })
          : t('reference_check_say_type_unknown', { now })
      }
      if (kind === 'small') {
        return t('reference_check_say_small', { words: words!.join(', ') })
      }
      if (kind === 'names' && !better) return t('reference_check_say_names')
      if (kind === 'year') return `${reasons[why!]} (${now})`
      return why ? reasons[why] : ''
    }
    return { kinds, say }
  }, [t])
}
