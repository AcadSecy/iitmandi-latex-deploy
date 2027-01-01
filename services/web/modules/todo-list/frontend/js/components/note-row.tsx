import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Highlighter, ImageSquare, User } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import type { Note } from '../notes'
import { PlaceButton } from './reader-window'

/** One note: a circle to tick, what it says, and the way to its place */
export default function NoteRow({
  note,
  isOpenFile,
  canEdit,
  asks,
  busy,
  onTick,
  onConfirm,
  onCancel,
  onOpen,
}: {
  note: Note
  isOpenFile: boolean
  canEdit: boolean
  /** whether it shows what would go */
  asks: boolean
  busy: boolean
  onTick: () => void
  onConfirm: () => void
  onCancel: () => void
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  const { kind, word, person, text, path } = note
  const said = text || t('todo_list_no_words')
  const ask = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // the next thing to press is under the hand already
    if (asks) ask.current?.querySelector('button')?.focus()
  }, [asks])
  const isPrinted = kind === 'text'
  const canTick = canEdit && !isPrinted
  const tickLabel = isOpenFile
    ? t('todo_list_tick', { note: said })
    : t('todo_list_tick_elsewhere', { file: path, note: said })
  return (
    <li className="todo-list-row" data-asks={asks || undefined}>
      {canTick ? (
        <button
          type="button"
          className="todo-list-tick"
          aria-label={tickLabel}
          title={isOpenFile ? t('todo_list_done') : tickLabel}
          aria-expanded={isOpenFile ? asks : undefined}
          disabled={busy}
          onClick={() => (isOpenFile ? onTick() : onOpen(note))}
        >
          <span>
            <Check size={14} weight="bold" aria-hidden />
          </span>
        </button>
      ) : (
        <span className="todo-list-dot" aria-hidden />
      )}
      <div className="todo-list-what">
        <p>
          <span className="todo-list-word" data-word={word}>
            {kind === 'highlight' ? (
              <Highlighter size={14} aria-hidden />
            ) : kind === 'figure' ? (
              <ImageSquare size={14} aria-hidden />
            ) : null}
            {kind === 'highlight'
              ? t('todo_list_highlight')
              : kind === 'figure'
                ? t('todo_list_figure')
                : word}
          </span>
          {person && (
            <span className="todo-list-person">
              <User size={12} aria-hidden />
              {person}
            </span>
          )}
          <span className="todo-list-text" data-empty={!text || undefined}>
            {said}
          </span>
        </p>
        {isPrinted && (
          <p className="todo-list-hint">{t('todo_list_printed')}</p>
        )}
        {asks && (
          <div className="todo-list-ask" ref={ask}>
            <p>
              {kind === 'highlight'
                ? t('todo_list_ask_highlight')
                : t('todo_list_ask', { file: path })}
            </p>
            <pre>{note.source}</pre>
            <div>
              <OLButton
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={onConfirm}
              >
                {kind === 'highlight'
                  ? t('todo_list_unmark')
                  : t('todo_list_delete')}
              </OLButton>
              <OLButton variant="secondary" size="sm" onClick={onCancel}>
                {t('todo_list_keep')}
              </OLButton>
            </div>
          </div>
        )}
      </div>
      <PlaceButton place={note} onOpen={onOpen} />
    </li>
  )
}
