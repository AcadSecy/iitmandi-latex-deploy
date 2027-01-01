import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { ArrowRight, Check, CheckCircle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { COMMANDS, CommandName } from '../content/commands'
import { CHAPTERS, Level, LEVELS } from '../content/formulas'
import { chapterName, commandNote, levelName } from '../content/texts'
import {
  chapterSolved,
  levelSolved,
  levelStars,
  nextLevel,
  Progress,
} from '../progress'
import FormulaPlay from './formula-play'
import { MathView } from './math-view'
import Stars from './stars'

/** The path of all levels */
export function LearnPath({
  progress,
  onOpen,
}: {
  progress: Progress
  onOpen: (level: Level) => void
}) {
  const { t } = useTranslation()
  const next = nextLevel(progress)
  return (
    <ol className="latex-practice-path">
      {CHAPTERS.map((chapter, i) => {
        const total = chapter.levels.reduce(
          (sum, { formulas }) => sum + formulas.length,
          0
        )
        const done = chapterSolved(progress, chapter) === total
        return (
          <li
            key={chapter.id}
            className={classNames('latex-practice-chapter', {
              'latex-practice-chapter-done': done,
            })}
          >
            <span className="latex-practice-step" aria-hidden="true">
              {done ? <Check size={16} weight="bold" /> : i + 1}
            </span>
            <h3>{chapterName(t, chapter)}</h3>
            <div className="latex-practice-levels">
              {chapter.levels.map(level => {
                const solved = levelSolved(progress, level)
                return (
                  <button
                    key={level.id}
                    type="button"
                    onClick={() => onOpen(level)}
                    className={classNames('latex-practice-level', {
                      'latex-practice-level-next': level === next,
                    })}
                  >
                    <span className="latex-practice-level-name">
                      {levelName(t, level)}
                    </span>
                    <span className="latex-practice-level-state">
                      {solved === level.formulas.length ? (
                        <Stars stars={levelStars(progress, level)} />
                      ) : (
                        t('latex_practice_so_many_solved', {
                          solved,
                          total: level.formulas.length,
                        })
                      )}
                    </span>
                    <span
                      className="latex-practice-level-bar"
                      aria-hidden="true"
                      style={{
                        transform: `scaleX(${solved / level.formulas.length})`,
                      }}
                    />
                  </button>
                )
              })}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** The commands that a level is the first to use, at most four */
function newCommands(level: Level): CommandName[] {
  const known = new Set(
    LEVELS.slice(0, LEVELS.indexOf(level)).flatMap(({ formulas }) =>
      formulas.flatMap(({ commands }) => commands)
    )
  )
  const all = [
    ...new Set(level.formulas.flatMap(({ commands }) => commands.slice(0, 2))),
  ]
  const fresh = all.filter(name => !known.has(name))
  return (fresh.length ? fresh : all).slice(0, 4)
}

/** A level: its new commands, its formulas one after the other, its stars */
export function LevelPlay({
  level,
  progress,
  onSolved,
  onOpen,
  onPath,
  onCheer,
}: {
  level: Level
  progress: Progress
  onSolved: (formulaId: string, marks: number) => void
  onOpen: (level: Level) => void
  onPath: () => void
  /** The level is finished */
  onCheer: () => void
}) {
  const { t } = useTranslation()
  const lesson = useMemo(() => newCommands(level), [level])
  // what is still open, or all of it to play it again
  const [queue] = useState(() => {
    const open = level.formulas.filter(({ id }) => !progress.solved[id])
    return open.length ? open : level.formulas
  })
  const [at, setAt] = useState(-1)

  if (at === -1) {
    return (
      <div className="latex-practice-lesson">
        <p>{t('latex_practice_new_here')}</p>
        <ul>
          {lesson.map(name => (
            <li key={name}>
              <span className="latex-practice-lesson-example">
                <MathView tex={COMMANDS[name].example} />
              </span>
              <span className="latex-practice-lesson-text">
                <code>{COMMANDS[name].example}</code>
                <span>{commandNote(t, name)}</span>
              </span>
            </li>
          ))}
        </ul>
        <OLButton
          variant="primary"
          size="lg"
          onClick={() => setAt(0)}
          trailingIcon={<ArrowRight weight="bold" size={18} />}
        >
          {t('latex_practice_start_level')}
        </OLButton>
      </div>
    )
  }

  if (at < queue.length) {
    const formula = queue[at]
    const goOn = () => {
      if (
        at === queue.length - 1 &&
        level.formulas.every(({ id }) => progress.solved[id])
      ) {
        onCheer()
      }
      setAt(at + 1)
    }
    return (
      <FormulaPlay
        formula={formula}
        onSolved={marks => onSolved(formula.id, marks)}
        onSkip={goOn}
        onNext={goOn}
        nextLabel={
          at === queue.length - 1
            ? t('latex_practice_finish')
            : t('latex_practice_next')
        }
        top={
          <div className="latex-practice-dots">
            <span className="visually-hidden">
              {t('latex_practice_formula_of', {
                number: level.formulas.indexOf(formula) + 1,
                total: level.formulas.length,
              })}
            </span>
            {level.formulas.map(({ id }) => (
              <span
                key={id}
                aria-hidden="true"
                className={classNames('latex-practice-dot', {
                  'latex-practice-dot-done': progress.solved[id],
                  'latex-practice-dot-now': id === formula.id,
                })}
              />
            ))}
          </div>
        }
      />
    )
  }

  const solved = levelSolved(progress, level)
  const stars = levelStars(progress, level)
  const following = LEVELS[LEVELS.indexOf(level) + 1]
  return (
    <div className="latex-practice-end">
      {stars ? (
        <Stars stars={stars} size={48} />
      ) : (
        <CheckCircle
          size={56}
          weight="duotone"
          className="latex-practice-end-icon"
        />
      )}
      <h3 tabIndex={-1} ref={element => element?.focus()}>
        {stars
          ? t('latex_practice_level_done')
          : t('latex_practice_so_many_solved', {
              solved,
              total: level.formulas.length,
            })}
      </h3>
      <p>
        {stars === 3
          ? t('latex_practice_level_perfect')
          : stars
            ? t('latex_practice_level_more_stars')
            : t('latex_practice_level_open')}
      </p>
      <div className="latex-practice-end-actions">
        <OLButton variant="secondary" onClick={onPath}>
          {t('latex_practice_all_levels')}
        </OLButton>
        {stars > 0 && following ? (
          <OLButton
            variant="primary"
            onClick={() => onOpen(following)}
            trailingIcon={<ArrowRight weight="bold" size={16} />}
          >
            {levelName(t, following)}
          </OLButton>
        ) : (
          <OLButton variant="primary" onClick={() => onOpen(level)}>
            {t('latex_practice_again')}
          </OLButton>
        )}
      </div>
    </div>
  )
}
