import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import { debugConsole } from '@/utils/debugging'
import {
  sum,
  WORD_KINDS,
  type SectionCount,
  type WordKind,
} from '../count-sections'
import {
  dayOf,
  goalState,
  isShown,
  KINDS_KEY,
  loadProgress,
  makeRows,
  matchLimits,
  readKinds,
  record,
  saveProgress,
  type Progress,
} from '../progress'
import { tableText } from '../table-text'
import { useShown } from '../use-shown'
import GoalPanel from './goal-panel'
import LastDays from './last-days'
import PartsTable from './parts-table'
import '../../stylesheets/section-words.scss'

const COPIED_MS = 2500

type SectionWordsModalProps = {
  projectId: string
  projectName: string
  /** null when the project has no main file */
  load: (signal: AbortSignal) => Promise<SectionCount | null>
  openPlace: (path: string, line: number) => void
  onClose: () => void
  now?: () => Date
}

export default function SectionWordsModal({
  projectId,
  projectName,
  load,
  openPlace,
  onClose,
  now = () => new Date(),
}: SectionWordsModalProps) {
  const { t } = useTranslation()
  // What is open inside, which Escape closes first
  const [editing, setEditing] = useState<number | 'goal' | null>(null)
  const [today] = useState(() => dayOf(now()))
  const [count, setCount] = useState<SectionCount | null | undefined>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(1)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [firstCount, setFirstCount] = useState(false)
  const [notSaved, setNotSaved] = useState(false)

  // Counted once for each time that the window is opened
  const loadRef = useRef(load)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    loadRef.current(controller.signal).then(
      result => {
        if (controller.signal.aborted) return
        if (result && sum(result.total) > 0) {
          const stored = loadProgress(projectId, result.rootPath)
          const next = {
            ...stored,
            days: record(stored.days, today, result.total),
          }
          setFirstCount(stored.days.length === 0)
          setProgress(next)
          setNotSaved(!saveProgress(projectId, result.rootPath, next))
        }
        setCount(result)
      },
      error => {
        if (controller.signal.aborted) return
        debugConsole.error(error)
        setFailed(true)
      }
    )
    return () => controller.abort()
  }, [attempt, projectId, today])

  const change = useCallback(
    (part: Partial<Progress>) => {
      if (!count || !progress) return
      const next = { ...progress, ...part }
      setProgress(next)
      setNotSaved(!saveProgress(projectId, count.rootPath, next))
    },
    [count, progress, projectId]
  )

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      onEscapeKeyDown={event => {
        if (editing === null) return
        event.preventDefault()
        setEditing(null)
      }}
      id="section-words-modal"
      className="section-words"
    >
      <OLModalHeader>
        <OLModalTitle>{t('section_words_title')}</OLModalTitle>
      </OLModalHeader>
      {count && progress ? (
        <Counted
          count={count}
          progress={progress}
          projectName={projectName}
          today={today}
          firstCount={firstCount}
          notSaved={notSaved}
          editing={editing}
          setEditing={setEditing}
          change={change}
          openPlace={openPlace}
          onClose={onClose}
        />
      ) : (
        <>
          <OLModalBody>
            <div className="section-words-wait">
              {failed ? (
                <>
                  <Notification
                    type="error"
                    content={t('section_words_failed')}
                  />
                  <OLButton
                    variant="secondary"
                    onClick={() => setAttempt(n => n + 1)}
                  >
                    {t('section_words_try_again')}
                  </OLButton>
                </>
              ) : count === undefined ? (
                <LoadingSpinner loadingText={t('section_words_loading')} />
              ) : (
                <p>
                  {count
                    ? t('section_words_empty')
                    : t('section_words_no_main_file')}
                </p>
              )}
            </div>
          </OLModalBody>
          <OLModalFooter>
            <OLButton variant="secondary" onClick={onClose}>
              {t('close')}
            </OLButton>
          </OLModalFooter>
        </>
      )}
    </OLModal>
  )
}

function Counted({
  count,
  progress,
  projectName,
  today,
  firstCount,
  notSaved,
  editing,
  setEditing,
  change,
  openPlace,
  onClose,
}: {
  count: SectionCount
  progress: Progress
  projectName: string
  today: string
  firstCount: boolean
  notSaved: boolean
  editing: number | 'goal' | null
  setEditing: (editing: number | 'goal' | null) => void
  change: (part: Partial<Progress>) => void
  openPlace: (path: string, line: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const shown = useShown()
  const [stored, setStored] = usePersistedState<WordKind[]>(KINDS_KEY, ['text'])
  const kinds = useMemo(() => readKinds(stored), [stored])
  const [copied, setCopied] = useState(false)
  const [textToCopy, setTextToCopy] = useState<string | null>(null)

  const total = sum(count.total, kinds)
  const rows = useMemo(() => makeRows(count.parts, kinds), [count, kinds])
  const limits = useMemo(
    () => matchLimits(count.parts, progress.limits),
    [count, progress.limits]
  )
  const thisMorning = progress.days.at(-1)
  const goal =
    progress.goal &&
    goalState(
      progress.goal,
      total,
      thisMorning ? sum(thisMorning.start, kinds) : total,
      today
    )

  const kindNames: Record<WordKind, string> = {
    text: t('main_text'),
    headers: t('headers'),
    abstract: t('abstract'),
    captions: t('captions'),
    footnotes: t('footnotes'),
    other: t('other'),
  }
  const chosen = kinds.map(kind => kindNames[kind]).join(', ')

  const makeText = () =>
    tableText({
      heading: [
        `${t('section_words_title')}: ${projectName}`,
        [
          shown.date(today, true),
          t('section_words_total', {
            count: total,
            total: shown.number(total),
          }) + (chosen ? ` (${chosen})` : ''),
        ].join(', '),
      ],
      rows: rows.filter(isShown),
      nameOf: row => shown.partName(row.part),
      detailOf: row => {
        const limit = limits.get(rows.indexOf(row))
        return [
          t('section_words_total', {
            count: row.words,
            total: shown.number(row.words),
          }),
          row.inTotal
            ? total > 0 && shown.share(row.words / total)
            : t('section_words_not_in_total'),
          limit &&
            `${shown.limit(limit)} (${shown.limitResult(limit, row.words)})`,
        ]
          .filter(Boolean)
          .join(', ')
      },
      ending:
        progress.goal && goal
          ? [
              [
                progress.goal.due
                  ? t('section_words_text_goal_due', {
                      goal: shown.number(progress.goal.words),
                      date: shown.date(progress.goal.due, true),
                    })
                  : t('section_words_text_goal', {
                      goal: shown.number(progress.goal.words),
                    }),
                goal.done
                  ? t('section_words_reached')
                  : t('section_words_goal_left', {
                      count: goal.left,
                      left: shown.number(goal.left),
                    }),
              ].join(', '),
            ]
          : [],
    })

  const timer = useRef<number>()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    const text = makeText()
    try {
      await navigator.clipboard.writeText(text)
      setTextToCopy(null)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), COPIED_MS)
    } catch {
      setTextToCopy(text)
    }
  }

  return (
    <>
      <OLModalBody>
        {notSaved && (
          <Notification
            type="warning"
            className="section-words-note"
            content={t('section_words_not_saved')}
          />
        )}
        {textToCopy !== null && (
          <div className="section-words-copy-text">
            <p role="alert">{t('section_words_copy_failed')}</p>
            <textarea
              readOnly
              rows={8}
              value={textToCopy}
              aria-label={t('section_words_copy_label')}
              ref={element => element?.select()}
            />
          </div>
        )}
        <div className="section-words-summary">
          <section>
            <p className="section-words-total">
              <strong>{shown.number(total)}</strong>{' '}
              {t('section_words_total', { count: total, total: '' }).trim()}
            </p>
            <GoalPanel
              goal={progress.goal}
              state={goal}
              total={total}
              addedToday={
                thisMorning ? total - sum(thisMorning.start, kinds) : 0
              }
              today={today}
              editing={editing === 'goal'}
              setEditing={open => setEditing(open ? 'goal' : null)}
              onChange={goal => change({ goal })}
            />
          </section>
          <LastDays
            days={progress.days}
            today={today}
            kinds={kinds}
            firstCount={firstCount}
          />
        </div>
        <details className="section-words-kinds">
          <summary>
            {t('section_words_counts')}:{' '}
            <span>{chosen || t('section_words_nothing_counts')}</span>
          </summary>
          <div>
            {WORD_KINDS.map(kind => (
              <label key={kind}>
                <input
                  type="checkbox"
                  checked={kinds.includes(kind)}
                  onChange={event => {
                    const { checked } = event.target
                    setStored(
                      WORD_KINDS.filter(item =>
                        item === kind ? checked : kinds.includes(item)
                      )
                    )
                  }}
                />
                {kindNames[kind]}
                <span>{shown.number(count.total[kind])}</span>
              </label>
            ))}
          </div>
          <p>{t('section_words_counts_hint')}</p>
        </details>
        <PartsTable
          rows={rows}
          total={total}
          limits={limits}
          savedLimits={progress.limits}
          editing={typeof editing === 'number' ? editing : null}
          setEditing={setEditing}
          onChange={limits => change({ limits })}
          openPlace={openPlace}
        />
        <p className="section-words-hint">{t('section_words_private')}</p>
      </OLModalBody>
      <OLModalFooter>
        <OLButton
          variant="secondary"
          onClick={copy}
          leadingIcon={copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        >
          <span aria-live="polite">
            {copied ? t('section_words_copied') : t('section_words_copy')}
          </span>
        </OLButton>
        <OLButton variant="primary" onClick={onClose}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}
