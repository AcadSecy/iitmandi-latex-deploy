import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowCounterClockwise,
  ArrowRight,
  Check as CheckMark,
  CheckCircle,
  Columns,
  FilePdf,
  Files,
  Gear,
  HourglassMedium,
  ImageBroken,
  ImageSquare,
  ListDashes,
  NotePencil,
  Question,
  Stamp,
  Tag,
  TextAlignLeft,
  TextT,
  type Icon,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import {
  CHECKS,
  type Check,
  type Finding,
  type Result,
  type Summary,
} from '../findings'
import { useWords } from '../use-words'

const ICONS: Record<Check, Icon> = {
  pdf: FilePdf,
  settings: Gear,
  template: Stamp,
  notes: NotePencil,
  questions: Question,
  pictures: ImageBroken,
  title: TextT,
  abstract: TextAlignLeft,
  sections: ListDashes,
  labels: Tag,
  figures: ImageSquare,
  wide: Columns,
  pages: Files,
}

// So many at once; the others come with a button
const SHOWN = 6

type Props = {
  result: Result
  summary: Summary
  compiling: boolean
  onCompile: () => void
  onOpen: (place: Place) => void
  onFine: (id: string, isFine: boolean) => void
}

export default function FindingList({
  result,
  summary,
  compiling,
  onCompile,
  onOpen,
  onFine,
}: Props) {
  const { t } = useTranslation()
  const { groups, hints, clear, sentence, quoteOf } = useWords()
  const [whole, setWhole] = useState<ReadonlySet<Check>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)

  const nameOf = (finding: Finding) => quoteOf(finding) || sentence(finding)

  // The line with the focus goes away: on to the next one
  const markFine = (finding: Finding) => {
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[data-fine]') ?? []
    )
    const index = buttons.findIndex(b => b.dataset.fine === finding.id)
    const next = buttons[index + 1] ?? buttons[index - 1]
    const target =
      next ?? listRef.current?.querySelector<HTMLElement>('summary')
    onFine(finding.id, true)
    target?.focus()
  }

  const open = CHECKS.map(check => ({
    check,
    items: summary.open.filter(finding => finding.check === check),
  })).filter(group => group.items.length > 0)
  const waiting = CHECKS.filter(check => result.states[check] === 'wait')
  const isClear = (check: Check) =>
    result.states[check] === 'clear' ||
    (result.states[check] === 'look' &&
      !summary.open.some(finding => finding.check === check))
  const cleared = CHECKS.filter(isClear)

  return (
    <div className="submit-check-list" ref={listRef}>
      {open.map(({ check, items }) => {
        const GroupIcon = ICONS[check]
        const shown = whole.has(check) ? items : items.slice(0, SHOWN)
        return (
          <section key={check} aria-labelledby={`submit-check-${check}`}>
            <header>
              <GroupIcon aria-hidden size={20} />
              <h4 id={`submit-check-${check}`}>{groups[check]}</h4>
              {items.length > 1 && (
                <span className="submit-check-count">{items.length}</span>
              )}
              {hints[check] && <p>{hints[check]}</p>}
            </header>
            <ul>
              {shown.map(finding => (
                <Row
                  key={finding.id}
                  finding={finding}
                  quote={quoteOf(finding)}
                  text={sentence(finding)}
                  name={nameOf(finding)}
                  compiling={compiling}
                  onCompile={onCompile}
                  onOpen={onOpen}
                  onFine={() => markFine(finding)}
                />
              ))}
            </ul>
            {shown.length < items.length && (
              <OLButton
                variant="link"
                size="sm"
                onClick={() => setWhole(new Set([...whole, check]))}
              >
                {t('submit_check_show_all', {
                  count: items.length - shown.length,
                })}
              </OLButton>
            )}
          </section>
        )
      })}

      {summary.fine.length > 0 && (
        <details className="submit-check-more">
          <summary>
            {t('submit_check_fine_title')}
            <span className="submit-check-count">{summary.fine.length}</span>
          </summary>
          <ul>
            {summary.fine.map(finding => (
              <li key={finding.id} className="submit-check-fine">
                <CheckMark aria-hidden size={16} />
                <span>{nameOf(finding)}</span>
                <OLButton
                  variant="ghost"
                  size="sm"
                  leadingIcon={<ArrowCounterClockwise aria-hidden />}
                  aria-label={t('submit_check_undo_about', {
                    name: nameOf(finding),
                  })}
                  onClick={() => onFine(finding.id, false)}
                >
                  {t('submit_check_undo')}
                </OLButton>
              </li>
            ))}
          </ul>
        </details>
      )}

      {waiting.length > 0 && (
        <div className="submit-check-more">
          <h4>{t('submit_check_waiting_list')}</h4>
          <ul className="submit-check-clear">
            {waiting.map(check => (
              <li key={check} className="is-waiting">
                <HourglassMedium aria-hidden size={18} />
                {groups[check]}
              </li>
            ))}
          </ul>
        </div>
      )}

      {cleared.length > 0 && (
        <div className="submit-check-more">
          <h4>{t('submit_check_clear_list')}</h4>
          <ul className="submit-check-clear">
            {cleared.map(check => (
              <li key={check}>
                <CheckCircle aria-hidden size={18} weight="fill" />
                {clear[check]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Row({
  finding,
  quote,
  text,
  name,
  compiling,
  onCompile,
  onOpen,
  onFine,
}: {
  finding: Finding
  quote: string
  text: string
  name: string
  compiling: boolean
  onCompile: () => void
  onOpen: (place: Place) => void
  onFine: () => void
}) {
  const { t } = useTranslation()
  const { place } = finding
  const content = (
    <>
      {quote && <span className="submit-check-quote">{quote}</span>}
      {text && <span className="submit-check-text">{text}</span>}
    </>
  )
  return (
    <li className="submit-check-row">
      {place ? (
        <button
          type="button"
          className="submit-check-open"
          title={t('submit_check_open_place', {
            file: place.path,
            line: place.line,
          })}
          onClick={() => onOpen(place)}
        >
          {content}
          <span className="submit-check-place">
            {t('submit_check_place', { file: place.path, line: place.line })}
            <ArrowRight aria-hidden size={14} />
          </span>
        </button>
      ) : (
        <div className="submit-check-open">{content}</div>
      )}
      {finding.check === 'pdf' && finding.reason !== 'pdf-errors' && (
        <OLButton
          variant="secondary"
          size="sm"
          disabled={compiling}
          onClick={() => onCompile()}
        >
          {t('recompile')}
        </OLButton>
      )}
      {finding.canBeFine && (
        <OLButton
          variant="ghost"
          size="sm"
          leadingIcon={<CheckMark aria-hidden />}
          data-fine={finding.id}
          aria-label={t('submit_check_is_fine_about', { name })}
          onClick={onFine}
        >
          {t('submit_check_is_fine')}
        </OLButton>
      )}
    </li>
  )
}
