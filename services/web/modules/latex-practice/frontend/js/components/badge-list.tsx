import { FC } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import classNames from 'classnames'
import {
  Atom,
  CalendarCheck,
  Crown,
  Fire,
  Flame,
  GridNine,
  Infinity as InfinityIcon,
  Lightning,
  Medal,
  Pi,
  Plant,
  RocketLaunch,
  Sigma,
  Star,
  Target,
  Trophy,
  type Icon,
} from '@phosphor-icons/react'
import { BADGES, Progress } from '../progress'

type BadgeLook = {
  Icon: Icon
  colour: 'green' | 'blue' | 'yellow' | 'red'
  name: (t: TFunction) => string
  how: (t: TFunction) => string
}

const LOOKS: Record<string, BadgeLook> = {
  first: {
    Icon: Plant,
    colour: 'green',
    name: t => t('latex_practice_badge_first'),
    how: t => t('latex_practice_badge_solve_one'),
  },
  ten: {
    Icon: Star,
    colour: 'green',
    name: t => t('latex_practice_badge_ten'),
    how: t => t('latex_practice_badge_solve', { count: 10 }),
  },
  fifty: {
    Icon: Medal,
    colour: 'blue',
    name: t => t('latex_practice_badge_fifty'),
    how: t => t('latex_practice_badge_solve', { count: 50 }),
  },
  hundred: {
    Icon: Trophy,
    colour: 'yellow',
    name: t => t('latex_practice_badge_hundred'),
    how: t => t('latex_practice_badge_solve', { count: 100 }),
  },
  all: {
    Icon: Crown,
    colour: 'yellow',
    name: t => t('latex_practice_badge_all'),
    how: t => t('latex_practice_badge_all_how'),
  },
  three_stars: {
    Icon: Sigma,
    colour: 'blue',
    name: t => t('latex_practice_badge_three_stars'),
    how: t => t('latex_practice_badge_three_stars_how'),
  },
  greek: {
    Icon: Pi,
    colour: 'blue',
    name: t => t('latex_practice_badge_greek'),
    how: t => t('latex_practice_badge_greek_how'),
  },
  matrices: {
    Icon: GridNine,
    colour: 'green',
    name: t => t('latex_practice_badge_matrices'),
    how: t => t('latex_practice_badge_matrices_how'),
  },
  fields: {
    Icon: Atom,
    colour: 'red',
    name: t => t('latex_practice_badge_fields'),
    how: t => t('latex_practice_badge_fields_how'),
  },
  streak_3: {
    Icon: Flame,
    colour: 'yellow',
    name: t => t('latex_practice_badge_streak_3'),
    how: t => t('latex_practice_badge_streak', { count: 3 }),
  },
  streak_7: {
    Icon: Fire,
    colour: 'red',
    name: t => t('latex_practice_badge_streak_7'),
    how: t => t('latex_practice_badge_streak', { count: 7 }),
  },
  streak_30: {
    Icon: InfinityIcon,
    colour: 'red',
    name: t => t('latex_practice_badge_streak_30'),
    how: t => t('latex_practice_badge_streak', { count: 30 }),
  },
  perfect_day: {
    Icon: CalendarCheck,
    colour: 'green',
    name: t => t('latex_practice_badge_perfect_day'),
    how: t => t('latex_practice_badge_perfect_day_how'),
  },
  sprint_200: {
    Icon: Lightning,
    colour: 'yellow',
    name: t => t('latex_practice_badge_sprint_200'),
    how: t => t('latex_practice_badge_sprint', { points: 200 }),
  },
  sprint_600: {
    Icon: RocketLaunch,
    colour: 'red',
    name: t => t('latex_practice_badge_sprint_600'),
    how: t => t('latex_practice_badge_sprint', { points: 600 }),
  },
  combo_10: {
    Icon: Target,
    colour: 'blue',
    name: t => t('latex_practice_badge_combo_10'),
    how: t => t('latex_practice_badge_combo_10_how'),
  },
}

const BadgeIcon: FC<{ id: string; won: boolean; size: number }> = ({
  id,
  won,
  size,
}) => {
  const { Icon, colour } = LOOKS[id]
  return (
    <span
      aria-hidden="true"
      className={classNames(
        'latex-practice-medal',
        won ? `latex-practice-medal-${colour}` : 'latex-practice-medal-open'
      )}
    >
      <Icon size={size} weight={won ? 'fill' : 'regular'} />
    </span>
  )
}

export function BadgeList({ progress }: { progress: Progress }) {
  const { t } = useTranslation()
  return (
    <ul className="latex-practice-badges">
      {BADGES.map(({ id }) => {
        const won = Boolean(progress.badges[id])
        return (
          <li
            key={id}
            className={classNames('latex-practice-badge', {
              'latex-practice-badge-won': won,
            })}
          >
            <BadgeIcon id={id} won={won} size={26} />
            <strong>{LOOKS[id].name(t)}</strong>
            <span>{LOOKS[id].how(t)}</span>
            {won && (
              <span className="visually-hidden">
                {t('latex_practice_badge_won')}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The medals alone, for the start page */
export function BadgeRow({ progress }: { progress: Progress }) {
  return (
    <span className="latex-practice-badge-row" aria-hidden="true">
      {BADGES.map(({ id }) => (
        <BadgeIcon
          key={id}
          id={id}
          won={Boolean(progress.badges[id])}
          size={16}
        />
      ))}
    </span>
  )
}

export function NewBadge({ id }: { id: string }) {
  const { t } = useTranslation()
  return (
    <div className="latex-practice-new-badge" role="status">
      <BadgeIcon id={id} won size={26} />
      <div>
        <div className="latex-practice-new-badge-label">
          {t('latex_practice_new_badge')}
        </div>
        <strong>{LOOKS[id].name(t)}</strong>
      </div>
    </div>
  )
}
