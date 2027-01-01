import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Check, Finding } from './findings'

/** The sentences for the findings and the checks */
export function useWords() {
  const { t } = useTranslation()
  return useMemo(() => {
    const groups: Record<Check, string> = {
      pdf: t('submit_check_group_pdf'),
      settings: t('submit_check_group_settings'),
      template: t('submit_check_group_template'),
      notes: t('submit_check_group_notes'),
      questions: t('submit_check_group_questions'),
      pictures: t('submit_check_group_pictures'),
      title: t('submit_check_group_title'),
      abstract: t('submit_check_group_abstract'),
      sections: t('submit_check_group_sections'),
      labels: t('submit_check_group_labels'),
      figures: t('submit_check_group_figures'),
      wide: t('submit_check_group_wide'),
      pages: t('submit_check_group_pages'),
    }
    const hints: Partial<Record<Check, string>> = {
      settings: t('submit_check_hint_settings'),
      template: t('submit_check_hint_template'),
      notes: t('submit_check_hint_notes'),
      questions: t('submit_check_hint_questions'),
      pictures: t('submit_check_hint_pictures'),
      sections: t('submit_check_hint_sections'),
      labels: t('submit_check_hint_labels'),
      figures: t('submit_check_hint_figures'),
      wide: t('submit_check_hint_wide'),
    }
    const clear: Record<Check, string> = {
      pdf: t('submit_check_clear_pdf'),
      settings: t('submit_check_clear_settings'),
      template: t('submit_check_clear_template'),
      notes: t('submit_check_clear_notes'),
      questions: t('submit_check_clear_questions'),
      pictures: t('submit_check_clear_pictures'),
      title: t('submit_check_clear_title_page'),
      abstract: t('submit_check_clear_abstract'),
      sections: t('submit_check_clear_sections'),
      labels: t('submit_check_clear_labels'),
      figures: t('submit_check_clear_figures'),
      wide: t('submit_check_clear_wide'),
      pages: t('submit_check_clear_pages'),
    }

    const sentence = ({ reason, values, quote }: Finding): string => {
      const count = Number(values.count ?? values.times ?? 1)
      switch (reason) {
        case 'pdf-none':
          return t('submit_check_pdf_none')
        case 'pdf-failed':
          return t('submit_check_pdf_failed')
        case 'pdf-old':
          return t('submit_check_pdf_old')
        case 'pdf-partial':
          return t('submit_check_pdf_partial')
        case 'pdf-chapter':
          return t('submit_check_pdf_chapter')
        case 'pdf-draft':
          return t('submit_check_pdf_draft')
        case 'pdf-errors':
          return t('submit_check_pdf_errors', { count })
        case 'includeonly':
          return t('submit_check_includeonly')
        case 'draft':
          return t('submit_check_draft')
        case 'watermark':
          return t('submit_check_watermark')
        case 'marks':
          return t('submit_check_marks')
        case 'template':
          return ''
        case 'filler':
          return t('submit_check_filler')
        case 'number':
          return t('submit_check_number')
        case 'comment':
          return t('submit_check_comment')
        case 'todo':
          return t('submit_check_todo')
        case 'todo-list':
          return t('submit_check_todo_list')
        case 'missing-figure':
          return t('submit_check_missing_figure')
        case 'reference':
          return t('submit_check_reference', { count })
        case 'citation':
          return t('submit_check_citation', { count })
        case 'typed-question':
          return t('submit_check_typed_question')
        case 'picture':
          return t('submit_check_picture')
        case 'picture-case':
          return t('submit_check_picture_case', { file: values.file })
        case 'part':
          return t('submit_check_part')
        case 'no-title':
          return t('submit_check_no_title')
        case 'no-author':
          return t('submit_check_no_author')
        case 'no-abstract':
          return t('submit_check_no_abstract')
        case 'empty-abstract':
          return t('submit_check_empty_abstract')
        case 'long-abstract':
          return t('submit_check_long_abstract', {
            words: values.words,
            over: values.over,
            limit: values.limit,
          })
        case 'empty-section':
          return t('submit_check_empty_section')
        case 'label-twice':
          return values.file
            ? t('submit_check_label_twice', {
                file: values.file,
                line: values.line,
              })
            : t('submit_check_label_twice_unknown')
        case 'no-caption':
          return t('submit_check_no_caption')
        case 'no-mention':
          return t('submit_check_no_mention')
        case 'no-caption-mention':
          return t('submit_check_no_caption_mention')
        case 'no-label':
          return t('submit_check_no_label')
        case 'wide':
          return t('submit_check_wide', { mm: values.mm })
        case 'wide-references':
          return t('submit_check_wide_references', { mm: values.mm })
        case 'wide-contents':
          return t('submit_check_wide_contents', { mm: values.mm })
        case 'tall':
          return t('submit_check_tall', { mm: values.mm })
        case 'too-many-pages':
          return t('submit_check_too_many_pages', {
            pages: values.pages,
            over: values.over,
            limit: values.limit,
          })
        default:
          return quote
      }
    }
    /** "Figure: The valley of the Beas" */
    const quoteOf = ({ quote, values }: Finding) => {
      const kind =
        values.kind === 'figure'
          ? t('submit_check_figure')
          : values.kind === 'table'
            ? t('submit_check_table')
            : ''
      if (!kind) return quote
      return quote ? `${kind}: ${quote}` : kind
    }
    return { groups, hints, clear, sentence, quoteOf }
  }, [t])
}
