import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  CalendarBlank,
  CaretRight,
  Fire,
  Lightning,
  Path,
} from '@phosphor-icons/react'
import classNames from 'classnames'
import {
  OLModal,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import { FORMULAS, Level } from '../content/formulas'
import { levelName } from '../content/texts'
import { DAILY_COUNT, dateKey, dayNumber } from '../daily'
import {
  BADGES,
  currentStreak,
  dailyResult,
  isDailyDone,
  nextLevel,
  solvedCount,
  withDailyMarks,
  withSolved,
  withSprint,
} from '../progress'
import { BadgeList, BadgeRow, NewBadge } from './badge-list'
import Confetti from './confetti'
import Daily from './daily'
import { LearnPath, LevelPlay } from './learn'
import { MathView } from './math-view'
import Sprint from './sprint'
import { useProgress } from './use-progress'
import { useVisibleHeight } from './use-visible-height'
import '../../stylesheets/latex-practice.scss'

type Screen =
  | { name: 'home' }
  | { name: 'learn' }
  | { name: 'level'; level: Level; turn: number }
  | { name: 'sprint' }
  | { name: 'daily'; date: string }
  | { name: 'badges' }

const BADGE_SHOWN = 4000

const SHOWN_ON_HOME = 'e^{i\\pi} + 1 = 0'

/**
 * A game to learn LaTeX formulas: a formula is shown, and the player writes it
 * until their version looks the same. All progress stays in the browser.
 */
export default function LatexPracticeModal({ onHide }: { onHide: () => void }) {
  const { t } = useTranslation()
  const { progress, add, won, forgetWon } = useProgress()
  const [screen, setScreen] = useState<Screen>({ name: 'home' })
  const [burst, setBurst] = useState({ count: 0, big: false })
  const [body, setBody] = useState<HTMLDivElement | null>(null)
  useVisibleHeight(body)

  const cheer = useCallback(
    (big: boolean) => setBurst(({ count }) => ({ count: count + 1, big })),
    []
  )

  useEffect(() => {
    if (!won.length) return
    const timer = window.setTimeout(forgetWon, BADGE_SHOWN)
    return () => window.clearTimeout(timer)
  }, [won, forgetWon])

  useEffect(() => {
    body?.scrollTo?.(0, 0)
  }, [body, screen])

  const solved = useCallback(
    (formulaId: string, marks: number) => {
      add(progress =>
        withSolved(progress, formulaId, marks, dateKey(new Date()))
      )
      cheer(false)
    },
    [add, cheer]
  )

  const today = dateKey(new Date())
  const day = dailyResult(progress, today)
  const streak = currentStreak(progress, today)
  const count = solvedCount(progress)
  const next = nextLevel(progress)
  const back = () =>
    setScreen(screen.name === 'level' ? { name: 'learn' } : { name: 'home' })
  const openLevel = (level: Level) =>
    setScreen(screen => ({
      name: 'level',
      level,
      turn: screen.name === 'level' ? screen.turn + 1 : 0,
    }))

  const title = {
    home: t('latex_practice_title'),
    learn: t('latex_practice_learn'),
    level: screen.name === 'level' ? levelName(t, screen.level) : '',
    sprint: t('latex_practice_sprint'),
    daily: t('latex_practice_daily_number', { day: dayNumber(today) }),
    badges: t('latex_practice_badges'),
  }[screen.name]

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onHide}
      onEscapeKeyDown={(event: KeyboardEvent) => {
        // Escape goes one step back first
        if (screen.name === 'home') return
        event.preventDefault()
        back()
      }}
      backdrop="static"
      initialFocus={false}
      className="latex-practice"
      data-testid="latex-practice-modal"
    >
      <OLModalHeader>
        {screen.name !== 'home' && (
          <button
            type="button"
            className="latex-practice-back"
            aria-label={t('back')}
            onClick={back}
          >
            <ArrowLeft size={20} weight="bold" aria-hidden="true" />
          </button>
        )}
        <OLModalTitle>{title}</OLModalTitle>
        {streak > 0 && (
          <span
            className="latex-practice-streak"
            title={t('latex_practice_streak', { days: streak })}
          >
            <Fire size={18} weight="fill" aria-hidden="true" />
            <span className="visually-hidden">
              {t('latex_practice_streak', { days: streak })}
            </span>
            <span aria-hidden="true">{streak}</span>
          </span>
        )}
      </OLModalHeader>
      <div
        ref={setBody}
        className={`modal-body latex-practice-body latex-practice-body-${screen.name}`}
      >
        {screen.name === 'home' && (
          <div className="latex-practice-home">
            <div className="latex-practice-hero">
              <div className="latex-practice-hero-math">
                <MathView tex={SHOWN_ON_HOME} />
              </div>
              <code aria-hidden="true">{SHOWN_ON_HOME}</code>
              <p>{t('latex_practice_intro')}</p>
            </div>
            <div className="latex-practice-modes">
              <ModeCard
                look="daily"
                icon={<CalendarBlank size={26} weight="duotone" />}
                title={t('latex_practice_daily')}
                text={t('latex_practice_daily_text')}
                state={
                  isDailyDone(day)
                    ? t('latex_practice_daily_see_result')
                    : day.marks.length
                      ? t('latex_practice_so_many_played', {
                          played: day.marks.length,
                          total: DAILY_COUNT,
                        })
                      : t('latex_practice_daily_number', {
                          day: dayNumber(today),
                        })
                }
                onClick={() => setScreen({ name: 'daily', date: today })}
              />
              <ModeCard
                look="learn"
                icon={<Path size={26} weight="duotone" />}
                title={t('latex_practice_learn')}
                text={t('latex_practice_learn_text')}
                state={
                  next
                    ? t('latex_practice_next_level', {
                        level: levelName(t, next),
                      })
                    : t('latex_practice_learn_all_done')
                }
                onClick={() => setScreen({ name: 'learn' })}
              />
              <ModeCard
                look="sprint"
                icon={<Lightning size={26} weight="duotone" />}
                title={t('latex_practice_sprint')}
                text={t('latex_practice_sprint_text')}
                state={
                  progress.sprint.best
                    ? t('latex_practice_best_score', {
                        points: progress.sprint.best,
                      })
                    : t('latex_practice_sprint_no_score')
                }
                onClick={() => setScreen({ name: 'sprint' })}
              />
            </div>
            <div className="latex-practice-total">
              <span>
                {t('latex_practice_formulas_solved', {
                  solved: count,
                  total: FORMULAS.length,
                })}
              </span>
              <span className="latex-practice-total-bar" aria-hidden="true">
                <span
                  style={{ transform: `scaleX(${count / FORMULAS.length})` }}
                />
              </span>
            </div>
            <button
              type="button"
              className="latex-practice-badges-button"
              onClick={() => setScreen({ name: 'badges' })}
            >
              <span>
                {t('latex_practice_badges_won', {
                  won: Object.keys(progress.badges).length,
                  total: BADGES.length,
                })}
              </span>
              <BadgeRow progress={progress} />
              <CaretRight size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
        )}
        {screen.name === 'learn' && (
          <LearnPath progress={progress} onOpen={openLevel} />
        )}
        {screen.name === 'level' && (
          <LevelPlay
            key={`${screen.level.id} ${screen.turn}`}
            level={screen.level}
            progress={progress}
            onSolved={solved}
            onOpen={openLevel}
            onPath={() => setScreen({ name: 'learn' })}
            onCheer={() => cheer(true)}
          />
        )}
        {screen.name === 'sprint' && (
          <Sprint
            progress={progress}
            // there is no hint in the sprint
            onSolved={id => solved(id, 3)}
            onFinished={(points, combo, isBest) => {
              add(progress =>
                withSprint(progress, points, combo, dateKey(new Date()))
              )
              if (isBest) cheer(true)
            }}
          />
        )}
        {screen.name === 'daily' && (
          <Daily
            date={screen.date}
            progress={progress}
            onMarks={(id, marks, seconds) => {
              add(progress =>
                withDailyMarks(progress, screen.date, marks, seconds)
              )
              if (marks) solved(id, marks)
            }}
            onCheer={() => cheer(true)}
          />
        )}
        {screen.name === 'badges' && <BadgeList progress={progress} />}
      </div>
      {won.length > 0 && <NewBadge id={won[won.length - 1]} />}
      <Confetti burst={burst.count} big={burst.big} />
    </OLModal>
  )
}

function ModeCard({
  look,
  icon,
  title,
  text,
  state,
  onClick,
}: {
  look: 'daily' | 'learn' | 'sprint'
  icon: React.ReactNode
  title: string
  text: string
  state: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={classNames(
        'latex-practice-mode',
        `latex-practice-mode-${look}`
      )}
    >
      <span className="latex-practice-mode-icon" aria-hidden="true">
        {icon}
      </span>
      <strong>{title}</strong>
      <span className="latex-practice-mode-text">{text}</span>
      <span className="latex-practice-mode-state">{state}</span>
    </button>
  )
}
