import { expect } from 'chai'
import { CHAPTERS, FORMULAS, LEVELS } from '../../frontend/js/content/formulas'
import {
  BADGES,
  currentStreak,
  dailyResult,
  levelStars,
  newBadges,
  nextLevel,
  noProgress,
  Progress,
  readProgress,
  solvedCount,
  withDailyMarks,
  withSolved,
  withSprint,
} from '../../frontend/js/progress'
import { seededRandom } from '../../frontend/js/daily'
import { multiplier, sprintOrder, sprintPoints } from '../../frontend/js/sprint'

const DAY = '2027-01-10'
const solve = (progress: Progress, count: number, marks = 3, day = DAY) =>
  FORMULAS.slice(0, count).reduce(
    (now, { id }) => withSolved(now, id, marks, day),
    progress
  )

describe('latex-practice progress', function () {
  it('keeps the best marks of a formula', function () {
    let progress = withSolved(noProgress(), 'gauss', 2, DAY)
    progress = withSolved(progress, 'gauss', 1, DAY)
    expect(progress.solved).to.deep.equal({ gauss: 2 })
    expect(withSolved(progress, 'gauss', 3, DAY).solved.gauss).to.equal(3)
  })

  it('counts days in a row', function () {
    let progress = withSolved(noProgress(), 'gauss', 3, '2027-01-30')
    expect(currentStreak(progress, '2027-01-30')).to.equal(1)
    progress = withSolved(progress, 'ohm', 3, '2027-01-30')
    progress = withSolved(progress, 'ohm', 3, '2027-01-31')
    progress = withSolved(progress, 'ohm', 3, '2027-02-01')
    expect(currentStreak(progress, '2027-02-01')).to.equal(3)
    expect(currentStreak(progress, '2027-02-02')).to.equal(3)
    expect(currentStreak(progress, '2027-02-03')).to.equal(0)
    expect(progress.badges.streak_3).to.equal('2027-02-01')
    progress = withSolved(progress, 'ohm', 3, '2027-02-05')
    expect(progress.streak).to.deep.equal({
      last: '2027-02-05',
      days: 1,
      best: 3,
    })
  })

  it('gives stars for a finished level', function () {
    const [level] = LEVELS
    const last = level.formulas.at(-1)!.id
    let progress = solve(noProgress(), level.formulas.length - 1)
    expect(levelStars(progress, level)).to.equal(0)
    expect(nextLevel(progress)).to.equal(level)
    progress = withSolved(progress, last, 1, DAY)
    expect(levelStars(progress, level)).to.equal(2)
    progress = withSolved(progress, last, 3, DAY)
    expect(levelStars(progress, level)).to.equal(3)
    expect(nextLevel(progress)).to.equal(LEVELS[1])
    expect(
      levelStars(solve(noProgress(), level.formulas.length, 1), level)
    ).to.equal(1)
    expect(nextLevel(solve(noProgress(), FORMULAS.length))).to.be.undefined
  })

  it('stores each formula of the day once', function () {
    let progress = noProgress()
    for (const marks of [3, 2, 0, 3, 1]) {
      progress = withDailyMarks(progress, DAY, marks, 10.2)
    }
    expect(dailyResult(progress, DAY)).to.deep.equal({
      date: DAY,
      marks: [3, 2, 0, 3, 1],
      seconds: 50,
    })
    expect(withDailyMarks(progress, DAY, 3, 5)).to.equal(progress)
    expect(progress.perfectDays).to.equal(0)
    expect(dailyResult(progress, '2027-01-11').marks).to.deep.equal([])
    let perfect = progress
    for (let i = 0; i < 5; i++) {
      perfect = withDailyMarks(perfect, '2027-01-11', 3, 1)
    }
    expect(perfect.perfectDays).to.equal(1)
    expect(newBadges(progress, perfect)).to.deep.equal(['perfect_day'])
  })

  it('gives each badge once', function () {
    const one = solve(noProgress(), 1)
    expect(newBadges(noProgress(), one)).to.deep.equal(['first'])
    expect(newBadges(one, solve(one, 2, 3, '2027-01-11'))).to.deep.equal([])
    let all = solve(noProgress(), FORMULAS.length)
    for (let day = 11; day < 40; day++) {
      const date = new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10)
      all = withSolved(all, 'gauss', 3, date)
    }
    for (let i = 0; i < 5; i++) all = withDailyMarks(all, DAY, 3, 1)
    all = withSprint(all, 700, 12, DAY)
    expect(Object.keys(all.badges).sort()).to.deep.equal(
      BADGES.map(({ id }) => id).sort()
    )
  })

  it('reads back what it stored and drops what does not fit', function () {
    let progress = solve(noProgress(), 12)
    progress = withDailyMarks(progress, DAY, 3, 1)
    progress = withSprint(progress, 90, 4, DAY)
    expect(readProgress(JSON.parse(JSON.stringify(progress)))).to.deep.equal(
      progress
    )
    for (const wrong of [null, 5, 'x', [], {}]) {
      expect(readProgress(wrong)).to.deep.equal(noProgress())
    }
    expect(
      readProgress({
        solved: { gauss: 99, ohm: 'x', nothing: 3 },
        streak: { last: 'today', days: 5 },
        daily: { date: DAY, marks: [9, -1, 'x', 1, 1, 1, 1], seconds: NaN },
        sprint: { best: -5, runs: '3' },
        badges: { first: DAY, other: DAY, ten: 5 },
      })
    ).to.deep.equal({
      ...noProgress(),
      solved: { gauss: 3 },
      daily: { date: DAY, marks: [3, 0, 0, 1, 1], seconds: 0 },
      badges: { first: DAY },
    })
  })

  it('has the chapters that badges are about', function () {
    const ids = CHAPTERS.map(({ id }) => id)
    expect(ids).to.include.members(['greek', 'matrices', 'fields'])
    expect(solvedCount(solve(noProgress(), 7))).to.equal(7)
  })
})

describe('latex-practice sprint', function () {
  it('gives more points for hard formulas and for many in a row', function () {
    expect([0, 2, 3, 6, 9, 50].map(multiplier)).to.deep.equal([
      1, 1, 2, 3, 4, 4,
    ])
    expect(sprintPoints(1, 0)).to.equal(10)
    expect(sprintPoints(3, 3)).to.equal(60)
  })

  it('mixes all formulas without chemistry, easy ones first', function () {
    const order = sprintOrder(FORMULAS, seededRandom(1))
    const pool = FORMULAS.filter(({ needsMhchem }) => !needsMhchem)
    expect(new Set(order).size).to.equal(pool.length)
    expect(order).to.have.length(pool.length)
    expect(order.slice(0, 4).map(f => f.difficulty)).to.deep.equal([1, 1, 1, 2])
    expect(sprintOrder(FORMULAS, seededRandom(2))).not.to.deep.equal(order)
  })
})
