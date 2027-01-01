import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowLeft, ArrowUp, Warning } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormText from '@/shared/components/ol/ol-form-text'
import { LatexLine } from '../../../../revision-cards/frontend/js/components/latex-content'
import type { Macro } from '../../../../revision-cards/frontend/js/macros'
import { change, Deck, isFull, move, Slide, typedToLatex } from '../deck'
import { editableNames, editableText } from '../editable-text'
import type { Details } from '../report'
import SlidePicture, { SlideLook } from './slide-picture'

/** A field for words that end up in LaTeX, with formulas between $ signs */
function WordsField({
  label,
  tex,
  macros,
  names = false,
  onChange,
}: {
  label: string
  tex: string
  macros: Macro[]
  /** One person in each line */
  names?: boolean
  onChange: (tex: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [typed, setTyped] = useState(() =>
    names ? editableNames(tex, macros) : editableText(tex, macros)
  )
  const toLatex = (text: string) => {
    if (!names) return typedToLatex(text)
    const lines = text
      .split('\n')
      .filter(line => line.trim())
      .map(typedToLatex)
    return lines.includes(null)
      ? null
      : lines.join(tex.includes('\\\\') ? '\\\\ ' : ' \\and ')
  }
  const wrong = toLatex(typed) === null
  return (
    <OLFormGroup controlId={id}>
      <OLFormLabel>{label}</OLFormLabel>
      <OLFormControl
        {...(names ? { as: 'textarea' as const, rows: 2 } : { type: 'text' })}
        autoComplete="off"
        value={typed}
        isInvalid={wrong}
        aria-describedby={`${id}-problem`}
        onChange={event => {
          const text = event.target.value
          setTyped(text)
          const latex = toLatex(text)
          if (latex !== null) onChange(latex)
        }}
      />
      <div id={`${id}-problem`} role="status">
        {wrong && (
          <OLFormFeedback type="invalid" className="d-block">
            {t('slides_maker_dollars')}
          </OLFormFeedback>
        )}
      </div>
    </OLFormGroup>
  )
}

/** The chosen slide in large, and what can be changed on it */
export default function SlideEditor({
  deck,
  slide,
  look,
  onChange,
  onBack,
}: {
  deck: Deck
  slide: Slide
  look: SlideLook
  onChange: (update: (deck: Deck) => Deck) => void
  /** Back to all slides, on a phone */
  onBack: () => void
}) {
  const { t } = useTranslation()
  const { macros } = look
  const index = deck.slides.findIndex(({ id }) => id === slide.id)
  const edit = (update: (slide: Slide) => Slide) =>
    onChange(deck => change(deck, slide.id, update))
  const editDetails = (details: Partial<Details>) =>
    onChange(deck => ({ ...deck, details: { ...deck.details, ...details } }))
  const shift = (by: number) => {
    // past slides that are left out, to the next one that shows
    let to = index + by
    if (slide.on) while (deck.slides[to] && !deck.slides[to].on) to += by
    if (deck.slides[to]) onChange(deck => move(deck, slide.id, to))
  }
  const [announced, setAnnounced] = useState('')
  useEffect(() => setAnnounced(''), [slide.id])

  return (
    <section
      className="slides-maker-editor"
      aria-label={t('slides_maker_this_slide')}
    >
      <div className="slides-maker-back">
        <OLButton variant="link" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden /> {t('slides_maker_all_slides')}
        </OLButton>
      </div>
      <SlidePicture slide={slide} look={look} />

      <div className="slides-maker-actions">
        <label className="slides-maker-use">
          <input
            type="checkbox"
            checked={slide.on}
            onChange={() => edit(slide => ({ ...slide, on: !slide.on }))}
          />
          {t('slides_maker_use')}
        </label>
        <OLButton
          variant="secondary"
          size="sm"
          disabled={index <= 0}
          onClick={() => {
            shift(-1)
            setAnnounced(t('slides_maker_moved'))
          }}
        >
          <ArrowUp size={16} aria-hidden /> {t('slides_maker_earlier')}
        </OLButton>
        <OLButton
          variant="secondary"
          size="sm"
          disabled={index >= deck.slides.length - 1}
          onClick={() => {
            shift(1)
            setAnnounced(t('slides_maker_moved'))
          }}
        >
          <ArrowDown size={16} aria-hidden /> {t('slides_maker_later')}
        </OLButton>
        <span className="visually-hidden" role="status">
          {announced}
        </span>
      </div>

      <WordsField
        key={slide.id}
        label={
          slide.kind === 'end'
            ? t('slides_maker_last_words')
            : t('slides_maker_title')
        }
        tex={slide.title}
        macros={macros}
        onChange={title => edit(slide => ({ ...slide, title }))}
      />
      {slide.kind === 'title' && (
        <>
          <WordsField
            names
            label={t('slides_maker_author')}
            tex={deck.details.author}
            macros={macros}
            onChange={author => editDetails({ author })}
          />
          <WordsField
            label={t('slides_maker_date')}
            tex={deck.details.date}
            macros={macros}
            onChange={date => editDetails({ date })}
          />
        </>
      )}
      {(slide.kind === 'points' || slide.kind === 'list') && (
        <fieldset className="slides-maker-lines">
          <legend>{t('slides_maker_sentences')}</legend>
          {slide.lines.map((line, number) => (
            <label key={number}>
              <input
                type="checkbox"
                checked={line.on}
                onChange={() =>
                  edit(slide =>
                    slide.kind === 'points' || slide.kind === 'list'
                      ? {
                          ...slide,
                          lines: slide.lines.map((line, i) =>
                            i === number ? { ...line, on: !line.on } : line
                          ),
                        }
                      : slide
                  )
                }
              />
              <span>
                <LatexLine tex={line.tex} macros={macros} />
              </span>
            </label>
          ))}
          <div role="status">
            {isFull(slide) && (
              <p className="slides-maker-warning">
                <Warning size={18} aria-hidden /> {t('slides_maker_full')}
              </p>
            )}
          </div>
          <OLFormText>{t('slides_maker_your_words')}</OLFormText>
        </fieldset>
      )}
    </section>
  )
}
