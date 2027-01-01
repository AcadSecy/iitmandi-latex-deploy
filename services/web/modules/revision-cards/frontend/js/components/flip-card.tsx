import { MouseEvent, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowSquareOut, BookmarkSimple } from '@phosphor-icons/react'
import type { Card } from '../cards'
import type { Macro } from '../macros'
import { TOP_BOX } from '../study'
import { useKindName } from './kind-name'
import { LatexLine, LatexText } from './latex-content'

const CONTROLS = 'a, button, summary, input'

export default function FlipCard({
  card,
  macros,
  box,
  flipped,
  comesFrom,
  cardsBehind,
  onFlip,
  onShowInNotes,
}: {
  card: Card
  macros: Macro[]
  box: number
  flipped: boolean
  comesFrom: string
  cardsBehind: number
  onFlip: () => void
  onShowInNotes: () => void
}) {
  const { t } = useTranslation()
  const kindName = useKindName()
  const question = useRef<HTMLDivElement>(null)
  const answer = useRef<HTMLDivElement>(null)

  // Reads the side on show to a screen reader, and keeps Space from pressing
  // the button that brought it
  useEffect(() => {
    const side = flipped ? answer.current : question.current
    side?.focus({ preventScroll: true })
  }, [flipped])

  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(CONTROLS)) {
      return
    }
    // the end of a selection is not a click on the card
    if (window.getSelection()?.toString()) return
    onFlip()
  }

  const kind = <span className="revision-card-kind">{kindName(card.kind)}</span>
  const heading = card.heading && (
    <span className="revision-card-heading">
      <BookmarkSimple size={16} aria-hidden />
      <span>
        <LatexLine tex={card.heading} macros={macros} />
      </span>
    </span>
  )
  const boxes = (
    <span
      className="revision-card-box"
      role="img"
      aria-label={t('revision_cards_box', { box, boxes: TOP_BOX })}
      title={t('revision_cards_box', { box, boxes: TOP_BOX })}
    >
      {Array.from({ length: TOP_BOX }, (_, index) => (
        <span key={index} data-full={index < box} />
      ))}
    </span>
  )

  return (
    // The buttons below and the keys do the same as a click on the card
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className="revision-card"
      data-kind={card.kind}
      data-flipped={flipped}
      data-from={comesFrom}
      data-behind={cardsBehind}
      onClick={onClick}
    >
      <div className="revision-card-turn">
        <div
          ref={question}
          className="revision-card-side revision-card-question"
          role="group"
          aria-label={t('revision_cards_question_side')}
          aria-hidden={flipped}
          tabIndex={-1}
        >
          <div className="revision-card-top">
            {kind}
            {heading}
          </div>
          <div className="revision-card-body">
            {card.title && (
              <div className="revision-card-title">
                <LatexLine tex={card.title} macros={macros} />
              </div>
            )}
            {card.prompt && (
              <div
                className={
                  card.title ? 'revision-card-hint' : 'revision-card-prompt'
                }
              >
                <LatexText
                  tex={card.promptIsCut ? `${card.prompt} \\dots` : card.prompt}
                  macros={macros}
                />
              </div>
            )}
            {!card.title && !card.prompt && (
              <div className="revision-card-title">
                {card.heading ? (
                  <LatexLine tex={card.heading} macros={macros} />
                ) : (
                  kindName(card.kind)
                )}
              </div>
            )}
          </div>
          <div className="revision-card-bottom">{boxes}</div>
        </div>

        <div
          ref={answer}
          className="revision-card-side revision-card-answer"
          role="group"
          aria-label={t('revision_cards_answer_side')}
          aria-hidden={!flipped}
          tabIndex={-1}
        >
          <div className="revision-card-top">
            {kind}
            {card.title && (
              <span className="revision-card-name">
                <LatexLine tex={card.title} macros={macros} />
              </span>
            )}
          </div>
          <div className="revision-card-body">
            <LatexText tex={card.statement} macros={macros} />
            {card.extra && (
              <details className="revision-card-extra">
                <summary>
                  {card.extra.type === 'proof'
                    ? t('revision_cards_proof')
                    : t('revision_cards_solution')}
                </summary>
                <LatexText tex={card.extra.text} macros={macros} />
              </details>
            )}
          </div>
          <div className="revision-card-bottom">
            <button
              type="button"
              className="revision-card-source"
              title={`${card.path}:${card.line}`}
              onClick={onShowInNotes}
            >
              <ArrowSquareOut size={16} aria-hidden />
              {t('revision_cards_show_in_notes')}
            </button>
            {boxes}
          </div>
        </div>
      </div>
    </div>
  )
}
