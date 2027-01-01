import { PointerEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown,
  ArrowUp,
  CaretDown,
  CaretUp,
  Copy,
  DotsSixVertical,
  Trash,
  Warning,
} from '@phosphor-icons/react'
import {
  Advice,
  adviceFor,
  copyOf,
  Item,
  marksOf,
  marksText,
  moveItem,
} from '../paper'
import Field from './field'
import QuestionForm, { ProblemOf, useKindNames } from './question-form'
import Words from './words'

/** The questions and sections as cards. One of them is open at a time. */
export default function ItemList({
  items,
  openId,
  problemOf,
  isStrict,
  onOpen,
  onChange,
  onRemove,
}: {
  items: Item[]
  openId: string | null
  problemOf: ProblemOf
  isStrict: boolean
  onOpen: (id: string | null) => void
  onChange: (update: (items: Item[]) => Item[]) => void
  onRemove: (index: number) => void
}) {
  const { t } = useTranslation()
  const kindNames = useKindNames()
  const adviceTexts: Record<Advice, string> = {
    'no-text': t('question_paper_advice_text'),
    'few-options': t('question_paper_advice_options'),
    'no-right': t('question_paper_advice_right'),
    'same-options': t('question_paper_advice_same'),
    'no-blank': t('question_paper_advice_blank'),
  }
  const drag = useRef<{ id: string; y: number; on: boolean } | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)

  const endDrag = () => {
    drag.current = null
    setDragged(null)
  }
  const onPointerMove = (event: PointerEvent) => {
    const start = drag.current
    if (!start) return
    if (event.buttons === 0) {
      endDrag()
      return
    }
    if (!start.on) {
      if (Math.abs(event.clientY - start.y) < 5) return
      start.on = true
      setDragged(start.id)
      onOpen(null)
    }
    const over = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-item]')
    if (!over || over.dataset.item === start.id) return
    // past the middle of the other card, so that the two do not swap forever
    const { top, height } = over.getBoundingClientRect()
    const isBelow = event.clientY > top + height / 2
    onChange(items => {
      const from = items.findIndex(({ id }) => id === start.id)
      const to = items.findIndex(({ id }) => id === over.dataset.item)
      return from < to === isBelow ? moveItem(items, start.id, to) : items
    })
  }
  const step = (id: string, by: number, focus: string) => {
    onChange(items =>
      moveItem(items, id, items.findIndex(item => item.id === id) + by)
    )
    window.setTimeout(() => {
      const button = document.querySelector<HTMLButtonElement>(
        `[data-item="${id}"] [data-focus="${focus}"]`
      )
      button?.focus()
      button?.scrollIntoView?.({ block: 'nearest' })
    })
  }

  let number = 0
  return (
    <ol className="question-paper-items" data-dragging={dragged || undefined}>
      {items.map((item, index) => {
        const isSection = item.type === 'section'
        if (!isSection) number++
        const isOpen = item.id === openId
        const name = isSection
          ? t('question_paper_section_name', { name: item.title })
          : t('question_paper_question_number', { number })
        const advice = isSection ? null : adviceFor(item)
        return (
          <li
            key={item.id}
            data-item={item.id}
            data-section={isSection || undefined}
            data-open={isOpen || undefined}
            data-dragged={item.id === dragged || undefined}
          >
            <div className="question-paper-card-head">
              <button
                type="button"
                className="question-paper-handle"
                data-focus="handle"
                aria-label={t('question_paper_drag', { name })}
                title={t('question_paper_drag_help')}
                onPointerDown={event => {
                  if (event.button !== 0) return
                  event.currentTarget.setPointerCapture?.(event.pointerId)
                  drag.current = { id: item.id, y: event.clientY, on: false }
                }}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={event => {
                  const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
                  if (!by) return
                  event.preventDefault()
                  step(item.id, by, 'handle')
                }}
              >
                <DotsSixVertical aria-hidden weight="bold" />
              </button>
              <button
                type="button"
                className="question-paper-open"
                aria-expanded={isOpen}
                onClick={() => onOpen(isOpen ? null : item.id)}
              >
                {!isSection && (
                  <span className="question-paper-count">{number}</span>
                )}
                <span className="question-paper-snippet">
                  <span className="visually-hidden">{name}. </span>
                  {isSection ? (
                    <strong>{item.title || t('question_paper_section')}</strong>
                  ) : item.text.trim() ? (
                    <Words text={item.text} />
                  ) : (
                    <em>{t('question_paper_no_text_yet')}</em>
                  )}
                  {!isSection && !isOpen && (
                    <small>
                      {kindNames[item.kind]}
                      {advice && (
                        <span className="question-paper-advice">
                          <Warning aria-hidden weight="fill" />{' '}
                          {adviceTexts[advice]}
                        </span>
                      )}
                    </small>
                  )}
                </span>
                {!isSection && (
                  <span className="question-paper-chip">
                    {t('question_paper_marks_count', {
                      count: marksOf(item),
                      marks: marksText(marksOf(item)),
                    })}
                  </span>
                )}
                {isOpen ? <CaretUp aria-hidden /> : <CaretDown aria-hidden />}
              </button>
            </div>
            {isOpen && (
              <div className="question-paper-card-body">
                {isSection ? (
                  <div className="question-paper-form-fields">
                    <Field
                      label={t('question_paper_section_title')}
                      value={item.title}
                      problem={problemOf(item.id, 'title')}
                      isStrict={isStrict}
                      place={`${item.id}/title`}
                      onChange={title =>
                        onChange(items =>
                          items.map(other =>
                            other.id === item.id ? { ...item, title } : other
                          )
                        )
                      }
                    />
                    <Field
                      label={t('question_paper_section_note')}
                      value={item.note}
                      placeholder={t('question_paper_section_note_example')}
                      problem={problemOf(item.id, 'note')}
                      isStrict={isStrict}
                      place={`${item.id}/note`}
                      onChange={note =>
                        onChange(items =>
                          items.map(other =>
                            other.id === item.id ? { ...item, note } : other
                          )
                        )
                      }
                    />
                  </div>
                ) : (
                  <QuestionForm
                    question={item}
                    problemOf={problemOf}
                    isStrict={isStrict}
                    onChange={question =>
                      onChange(items =>
                        items.map(other =>
                          other.id === question.id ? question : other
                        )
                      )
                    }
                  />
                )}
                <div className="question-paper-card-actions">
                  {advice && (
                    <span className="question-paper-advice" role="status">
                      <Warning aria-hidden weight="fill" />{' '}
                      {adviceTexts[advice]}
                    </span>
                  )}
                  <button
                    type="button"
                    className="question-paper-icon"
                    data-focus="up"
                    aria-label={t('question_paper_up', { name })}
                    disabled={index === 0}
                    onClick={() => step(item.id, -1, 'up')}
                  >
                    <ArrowUp aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="question-paper-icon"
                    data-focus="down"
                    aria-label={t('question_paper_down', { name })}
                    disabled={index === items.length - 1}
                    onClick={() => step(item.id, 1, 'down')}
                  >
                    <ArrowDown aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="question-paper-icon"
                    aria-label={t('question_paper_copy', { name })}
                    title={t('question_paper_copy', { name })}
                    onClick={() => {
                      const copy = copyOf(item)
                      onChange(items => [
                        ...items.slice(0, index + 1),
                        copy,
                        ...items.slice(index + 1),
                      ])
                      onOpen(copy.id)
                    }}
                  >
                    <Copy aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="question-paper-icon"
                    aria-label={t('question_paper_remove', { name })}
                    title={t('question_paper_remove', { name })}
                    onClick={() => onRemove(index)}
                  >
                    <Trash aria-hidden />
                  </button>
                </div>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
