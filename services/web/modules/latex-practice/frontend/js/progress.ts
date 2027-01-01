import { DAILY_COUNT, dayNumber, MAX_MARKS } from './daily'
import {
  CHAPTERS,
  Chapter,
  formulaById,
  FORMULAS,
  Level,
  LEVELS,
} from './content/formulas'

/** The marks for the five formulas of a day, as far as it has been played */
export type DailyResult = { date: string; marks: number[]; seconds: number }

export type Progress = {
  /** The best marks for each formula, 1 to 3 */
  solved: Record<string, number>
  streak: { last: string; days: number; best: number }
  daily: DailyResult | null
  /** Days with full marks */
  perfectDays: number
  sprint: { best: number; runs: number; combo: number }
  /** When each badge was won */
  badges: Record<string, string>
}

export const noProgress = (): Progress => ({
  solved: {},
  streak: { last: '', days: 0, best: 0 },
  daily: null,
  perfectDays: 0,
  sprint: { best: 0, runs: 0, combo: 0 },
  badges: {},
})

const count = (value: unknown, max = 1e6) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(0, Math.floor(value)))
    : 0
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

/** What was stored, with everything that does not fit left out */
export function readProgress(stored: unknown): Progress {
  const from = record(stored)
  const streak = record(from.streak)
  const sprint = record(from.sprint)
  const daily = record(from.daily)
  return {
    solved: Object.fromEntries(
      Object.entries(record(from.solved))
        .filter(([id]) => formulaById.has(id))
        .map(([id, marks]) => [id, count(marks, MAX_MARKS)] as const)
        .filter(([, marks]) => marks > 0)
    ),
    streak: isDate(streak.last)
      ? {
          last: streak.last,
          days: count(streak.days),
          best: count(streak.best),
        }
      : noProgress().streak,
    daily:
      isDate(daily.date) && Array.isArray(daily.marks)
        ? {
            date: daily.date,
            marks: daily.marks
              .slice(0, DAILY_COUNT)
              .map(marks => count(marks, MAX_MARKS)),
            seconds: count(daily.seconds),
          }
        : null,
    perfectDays: count(from.perfectDays),
    sprint: {
      best: count(sprint.best),
      runs: count(sprint.runs),
      combo: count(sprint.combo),
    },
    badges: Object.fromEntries(
      Object.entries(record(from.badges)).filter(
        (entry): entry is [string, string] =>
          BADGES.some(badge => badge.id === entry[0]) && isDate(entry[1])
      )
    ),
  }
}

/** The days in a row until today, or until yesterday if today is still open */
export function currentStreak({ streak }: Progress, today: string) {
  if (!streak.last) return 0
  const since = dayNumber(today) - dayNumber(streak.last)
  // a clock that was set back does not take the streak away
  return since <= 1 ? streak.days : 0
}

export const solvedCount = (progress: Progress) =>
  Object.keys(progress.solved).length

const isDone = (progress: Progress, { formulas }: Level) =>
  formulas.every(({ id }) => progress.solved[id])

/** 0 to 3 stars: all solved, most of it without help, all without help */
export function levelStars(progress: Progress, level: Level) {
  if (!isDone(progress, level)) return 0
  const marks = level.formulas.reduce(
    (sum, { id }) => sum + progress.solved[id],
    0
  )
  const most = level.formulas.length * MAX_MARKS
  return marks === most ? 3 : marks >= most * 0.8 ? 2 : 1
}

export const levelSolved = (progress: Progress, { formulas }: Level) =>
  formulas.filter(({ id }) => progress.solved[id]).length

/** The first level that is not finished */
export const nextLevel = (progress: Progress) =>
  LEVELS.find(level => !isDone(progress, level))

const chapterDone = (progress: Progress, chapterId: string) =>
  CHAPTERS.find(({ id }) => id === chapterId)!.levels.every(level =>
    isDone(progress, level)
  )

type Badge = { id: string; isWon: (progress: Progress) => boolean }

export const BADGES: Badge[] = [
  { id: 'first', isWon: progress => solvedCount(progress) >= 1 },
  { id: 'ten', isWon: progress => solvedCount(progress) >= 10 },
  { id: 'fifty', isWon: progress => solvedCount(progress) >= 50 },
  { id: 'hundred', isWon: progress => solvedCount(progress) >= 100 },
  { id: 'all', isWon: progress => solvedCount(progress) >= FORMULAS.length },
  {
    id: 'three_stars',
    isWon: progress =>
      LEVELS.some(level => levelStars(progress, level) === MAX_MARKS),
  },
  { id: 'greek', isWon: progress => chapterDone(progress, 'greek') },
  { id: 'matrices', isWon: progress => chapterDone(progress, 'matrices') },
  { id: 'fields', isWon: progress => chapterDone(progress, 'fields') },
  { id: 'streak_3', isWon: ({ streak }) => streak.best >= 3 },
  { id: 'streak_7', isWon: ({ streak }) => streak.best >= 7 },
  { id: 'streak_30', isWon: ({ streak }) => streak.best >= 30 },
  { id: 'perfect_day', isWon: ({ perfectDays }) => perfectDays >= 1 },
  { id: 'sprint_200', isWon: ({ sprint }) => sprint.best >= 200 },
  { id: 'sprint_600', isWon: ({ sprint }) => sprint.best >= 600 },
  { id: 'combo_10', isWon: ({ sprint }) => sprint.combo >= 10 },
]

function withBadges(progress: Progress, today: string): Progress {
  const won = BADGES.filter(
    ({ id, isWon }) => !progress.badges[id] && isWon(progress)
  )
  if (!won.length) return progress
  return {
    ...progress,
    badges: {
      ...progress.badges,
      ...Object.fromEntries(won.map(({ id }) => [id, today])),
    },
  }
}

/** The badges that the second progress has and the first has not */
export const newBadges = (before: Progress, after: Progress) =>
  Object.keys(after.badges).filter(id => !before.badges[id])

export function withSolved(
  progress: Progress,
  formulaId: string,
  marks: number,
  today: string
): Progress {
  const { streak, solved } = progress
  const next = { ...progress }
  next.solved = {
    ...solved,
    [formulaId]: Math.max(solved[formulaId] ?? 0, marks),
  }
  if (!streak.last || dayNumber(today) > dayNumber(streak.last)) {
    const days = currentStreak(progress, today) + 1
    next.streak = { last: today, days, best: Math.max(streak.best, days) }
  }
  return withBadges(next, today)
}

/** The marks of the day so far; a new day starts empty */
export const dailyResult = (progress: Progress, date: string): DailyResult =>
  progress.daily?.date === date
    ? progress.daily
    : { date, marks: [], seconds: 0 }

export const isDailyDone = ({ marks }: DailyResult) =>
  marks.length >= DAILY_COUNT

export function withDailyMarks(
  progress: Progress,
  date: string,
  marks: number,
  seconds: number
): Progress {
  const before = dailyResult(progress, date)
  if (isDailyDone(before)) return progress
  const daily = {
    date,
    marks: [...before.marks, marks],
    seconds: Math.round(before.seconds + seconds),
  }
  const perfect =
    isDailyDone(daily) && daily.marks.every(mark => mark === MAX_MARKS)
  return withBadges(
    {
      ...progress,
      daily,
      perfectDays: progress.perfectDays + (perfect ? 1 : 0),
    },
    date
  )
}

export function withSprint(
  progress: Progress,
  points: number,
  combo: number,
  today: string
): Progress {
  const { best, runs, combo: longest } = progress.sprint
  return withBadges(
    {
      ...progress,
      sprint: {
        best: Math.max(best, points),
        runs: runs + 1,
        combo: Math.max(longest, combo),
      },
    },
    today
  )
}

export const chapterSolved = (progress: Progress, { levels }: Chapter) =>
  levels.reduce((sum, level) => sum + levelSolved(progress, level), 0)
