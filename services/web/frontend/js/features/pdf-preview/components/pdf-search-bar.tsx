import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  CaretDown,
  CaretUp,
  MagnifyingGlass,
  TextAa,
  X,
} from '@phosphor-icons/react'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import type PdfSearch from '../util/pdf-search'
import usePdfSearch from '../hooks/use-pdf-search'

type PdfSearchBarProps = {
  id: string
  search: PdfSearch
  opening: number
  onClose: () => void
}

/** The small bar over the PDF: a word, where it is, and the ways to go on */
export default function PdfSearchBar({
  id,
  search,
  opening,
  onClose,
}: PdfSearchBarProps) {
  const { t } = useTranslation()
  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { options, setOptions, result } = usePdfSearch(search)
  const { state, current, total, page } = result
  const isEmpty = !options.query.trim()
  const nothing = state === 'none' && !isEmpty

  // The menu or dialog that opened the bar may give the focus back to where it
  // was: take it once more after that.
  useEffect(() => {
    const focus = () => {
      inputRef.current?.focus({ preventScroll: true })
      inputRef.current?.select()
    }
    focus()
    const timers = [150, 400].map(delay =>
      window.setTimeout(() => {
        if (!barRef.current?.contains(document.activeElement)) {
          focus()
        }
      }, delay)
    )
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [opening])

  let status = ''
  if (!isEmpty) {
    if (nothing) {
      status = t('pdf_search_none')
    } else if (total > 0) {
      status = t('pdf_search_count', { current, total })
    } else if (state === 'searching') {
      status = t('pdf_search_searching')
    }
  }
  const spoken =
    !nothing && total > 0 && page !== null
      ? t('pdf_search_announce', { current, total, page })
      : status
  const announcement = useSettled(isEmpty ? '' : spoken, 600)

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  const handleInputKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      search.step(event.shiftKey)
    }
  }

  return (
    /* eslint-disable-next-line jsx-a11y/no-static-element-interactions */
    <div
      id={id}
      ref={barRef}
      className="pdf-search-bar"
      role="search"
      aria-label={t('pdf_search_open')}
      onKeyDown={handleKeyDown}
    >
      <div className={classNames('pdf-search-field', { nothing })}>
        <MagnifyingGlass size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={200}
          value={options.query}
          placeholder={t('pdf_search_placeholder')}
          aria-label={t('pdf_search_placeholder')}
          aria-invalid={nothing || undefined}
          onChange={event =>
            setOptions({ ...options, query: event.target.value })
          }
          onKeyDown={handleInputKeyDown}
        />
        <span className="pdf-search-status" aria-hidden="true">
          {status}
        </span>
      </div>
      <div className="pdf-search-buttons">
        <SearchButton
          id={`${id}-previous`}
          label={t('pdf_search_previous')}
          shortcut="Shift+Enter"
          disabled={total === 0 || isEmpty}
          onClick={() => search.step(true)}
        >
          <CaretUp size={18} />
        </SearchButton>
        <SearchButton
          id={`${id}-next`}
          label={t('pdf_search_next')}
          shortcut="Enter"
          disabled={total === 0 || isEmpty}
          onClick={() => search.step()}
        >
          <CaretDown size={18} />
        </SearchButton>
        <span className="pdf-search-divider" />
        <SearchButton
          id={`${id}-case`}
          label={t('pdf_search_match_case')}
          pressed={options.matchCase}
          onClick={() =>
            setOptions({ ...options, matchCase: !options.matchCase })
          }
        >
          <TextAa size={20} />
        </SearchButton>
        <SearchButton
          id={`${id}-words`}
          label={t('pdf_search_whole_words')}
          pressed={options.wholeWords}
          onClick={() =>
            setOptions({ ...options, wholeWords: !options.wholeWords })
          }
        >
          <span className="pdf-search-whole-word">ab</span>
        </SearchButton>
        <span className="pdf-search-divider" />
        <SearchButton
          id={`${id}-close`}
          label={t('pdf_search_close')}
          shortcut="Esc"
          onClick={onClose}
        >
          <X size={18} />
        </SearchButton>
      </div>
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </div>
  )
}

function SearchButton({
  id,
  label,
  shortcut,
  pressed,
  disabled,
  onClick,
  children,
}: {
  id: string
  label: string
  shortcut?: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <OLTooltip
      id={id}
      description={
        <>
          <div>{label}</div>
          {shortcut && <div>{shortcut}</div>}
        </>
      }
      overlayProps={{ placement: 'bottom' }}
    >
      {/* a tooltip takes the focus from what it stands on once that is pressed */}
      <span className="d-inline-flex">
        <button
          type="button"
          className="pdf-search-button"
          aria-label={label}
          aria-pressed={pressed}
          // not "disabled", which would throw the focus out of the bar
          aria-disabled={disabled || undefined}
          onClick={disabled ? undefined : onClick}
        >
          {children}
        </button>
      </span>
    </OLTooltip>
  )
}

/** A text once it has stopped changing, so that a screen reader says it once */
function useSettled(text: string, delay: number) {
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(text), delay)
    return () => window.clearTimeout(timer)
  }, [delay, text])
  return settled
}
