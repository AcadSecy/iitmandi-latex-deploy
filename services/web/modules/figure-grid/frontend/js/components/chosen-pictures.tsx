import { PointerEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, DotsSixVertical, X } from '@phosphor-icons/react'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import { captionProblem } from '../grid-code'
import PictureView, { Shown } from './picture-view'

export type Chosen = Shown & { caption: string }

/** The pictures of the figure in their order, each with its caption */
export default function ChosenPictures({
  chosen,
  onMove,
  onRemove,
  onCaption,
  onRatio,
}: {
  chosen: Chosen[]
  onMove: (from: number, to: number) => void
  onRemove: (index: number) => void
  onCaption: (index: number, caption: string) => void
  onRatio: (path: string, ratio: number) => void
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLOListElement>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  const move = (from: number, to: number) => {
    onMove(from, to)
    setMessage(
      t('figure_grid_moved', {
        name: chosen[from].picture.name,
        place: to + 1,
        count: chosen.length,
      })
    )
  }

  const onPointerMove = (event: PointerEvent, path: string) => {
    if (dragged !== path || !list.current) return
    const from = chosen.findIndex(({ picture }) => picture.path === path)
    const items = [...list.current.children]
    const to = items.findIndex((item, index) => {
      const { top, height } = item.getBoundingClientRect()
      const middle = top + height / 2
      // past the middle of a neighbour, so that it does not jump to and fro
      return index < from ? event.clientY < middle : false
    })
    if (to !== -1) {
      move(from, to)
      return
    }
    for (let index = items.length - 1; index > from; index--) {
      const { top, height } = items[index].getBoundingClientRect()
      if (event.clientY > top + height / 2) {
        move(from, index)
        return
      }
    }
  }

  return (
    <>
      <ol className="figure-grid-chosen" ref={list}>
        {chosen.map(({ picture, url, caption }, index) => {
          const letter = 'abcdef'[index]
          const wrong = captionProblem(caption)
          const { name, path } = picture
          return (
            <li key={path} data-dragged={dragged === path}>
              <span
                className="figure-grid-handle"
                title={t('figure_grid_drag')}
                onPointerDown={event => {
                  if (event.button !== 0) return
                  event.currentTarget.setPointerCapture?.(event.pointerId)
                  setDragged(path)
                }}
                onPointerMove={event => onPointerMove(event, path)}
                onPointerUp={() => setDragged(null)}
                onPointerCancel={() => setDragged(null)}
                data-testid={`figure-grid-handle-${index}`}
              >
                <DotsSixVertical aria-hidden="true" />
                <span className="figure-grid-small">
                  <PictureView picture={picture} url={url} onRatio={onRatio} />
                </span>
              </span>
              <span className="figure-grid-field">
                <label htmlFor={`figure-grid-caption-${index}`}>
                  <span className="visually-hidden">
                    {t('figure_grid_caption_of')}{' '}
                  </span>
                  ({letter}) {name}
                </label>
                <OLFormControl
                  id={`figure-grid-caption-${index}`}
                  value={caption}
                  autoComplete="off"
                  placeholder={t('figure_grid_caption')}
                  isInvalid={wrong}
                  onChange={event => onCaption(index, event.target.value)}
                />
                {wrong && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('figure_grid_math')}
                  </OLFormFeedback>
                )}
              </span>
              <span className="figure-grid-buttons">
                <button
                  type="button"
                  aria-label={t('figure_grid_earlier', { name })}
                  aria-disabled={index === 0}
                  onClick={() => index > 0 && move(index, index - 1)}
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={t('figure_grid_later', { name })}
                  aria-disabled={index === chosen.length - 1}
                  onClick={() =>
                    index < chosen.length - 1 && move(index, index + 1)
                  }
                >
                  <ArrowDown aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={t('figure_grid_remove', { name })}
                  onClick={() => onRemove(index)}
                >
                  <X aria-hidden="true" />
                </button>
              </span>
            </li>
          )
        })}
      </ol>
      <div role="status" className="visually-hidden">
        {message}
      </div>
    </>
  )
}
