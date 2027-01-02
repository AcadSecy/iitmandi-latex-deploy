import { useId, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Lightbulb, WarningCircle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import type { PreviewPath } from '../../../../../types/preview-path'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { PlaceButton } from '../../../../todo-list/frontend/js/components/reader-window'
import { adviceFor, type Advice, type Description } from '../description'
import type { Picture } from '../pictures'
import Thumbnail from './thumbnail'

export default function PictureCard({
  picture,
  preview,
  text,
  canEdit,
  busy,
  onText,
  onSave,
  onOpen,
}: {
  picture: Picture
  preview: PreviewPath | null
  /** what stands in the field now */
  text: string
  canEdit: boolean
  busy: boolean
  onText: (text: string) => void
  onSave: (description: Description) => void
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { kind, name, number, caption, words, description } = picture
  const saved =
    description && description !== 'decoration' ? description.alt : ''
  const wanted = text.replace(/\s+/g, ' ').trim()
  const isChanged = wanted !== saved
  const title = number
    ? t('picture_desc_figure', { number })
    : kind === 'drawing'
      ? t('picture_desc_drawing')
      : (name.split('/').at(-1) ?? name)
  const adviceWords: Record<Advice, string> = {
    backslash: t('picture_desc_advice_backslash'),
    caption: t('picture_desc_advice_caption'),
    file: t('picture_desc_advice_file'),
    'image-of': t('picture_desc_advice_image_of'),
    short: t('picture_desc_advice_short'),
    long: t('picture_desc_advice_long'),
    formula: t('picture_desc_advice_formula'),
  }
  const advice = adviceFor(text, picture)
  const canSave =
    isChanged && !busy && !advice.includes('backslash') && wanted !== ''
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      if (canSave) onSave({ alt: wanted })
    }
  }

  return (
    <li
      className="picture-desc-card"
      data-done={description !== null || undefined}
    >
      <div className="picture-desc-picture">
        <Thumbnail picture={picture} preview={preview} />
      </div>
      <div className="picture-desc-about">
        <div className="picture-desc-title">
          <h3>{title}</h3>
          {description !== null && (
            <span className="picture-desc-done">
              <CheckCircle size={16} weight="fill" aria-hidden />
              {description === 'decoration'
                ? t('picture_desc_is_decoration')
                : t('picture_desc_has')}
            </span>
          )}
          <PlaceButton place={picture} onOpen={onOpen} />
        </div>
        {caption && <p className="picture-desc-caption">{caption}</p>}
        {words.length > 0 && (
          <p className="picture-desc-words">
            {t('picture_desc_words', { words: words.join(', ') })}
          </p>
        )}
        {canEdit ? (
          <>
            <OLFormControl
              as="textarea"
              rows={2}
              aria-label={t('picture_desc_of', { title })}
              aria-describedby={`${id}-advice`}
              placeholder={
                description === 'decoration'
                  ? t('picture_desc_placeholder_decoration')
                  : t('picture_desc_placeholder')
              }
              value={text}
              maxLength={1000}
              onChange={event => onText(event.target.value)}
              onKeyDown={onKeyDown}
            />
            <ul id={`${id}-advice`} className="picture-desc-advice">
              {advice.map(kind => (
                <li key={kind} data-stop={kind === 'backslash' || undefined}>
                  {kind === 'backslash' ? (
                    <WarningCircle size={16} aria-hidden />
                  ) : (
                    <Lightbulb size={16} aria-hidden />
                  )}
                  {adviceWords[kind]}
                </li>
              ))}
            </ul>
            <div className="picture-desc-buttons">
              <OLButton
                variant="primary"
                size="sm"
                disabled={!canSave}
                onClick={() => onSave({ alt: wanted })}
              >
                {saved ? t('picture_desc_save_change') : t('picture_desc_save')}
              </OLButton>
              {description !== 'decoration' && !wanted && !saved && (
                <OLButton
                  variant="link"
                  size="sm"
                  disabled={busy}
                  onClick={() => onSave('decoration')}
                >
                  {t('picture_desc_decoration')}
                </OLButton>
              )}
              {description !== null && !isChanged && (
                <OLButton
                  variant="link"
                  size="sm"
                  disabled={busy}
                  onClick={() => onSave(null)}
                >
                  {description === 'decoration'
                    ? t('picture_desc_no_decoration')
                    : t('picture_desc_remove')}
                </OLButton>
              )}
            </div>
          </>
        ) : (
          saved && <blockquote>{saved}</blockquote>
        )}
      </div>
    </li>
  )
}
