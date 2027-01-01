import { expect } from 'chai'
import { FORMULAS } from '../../frontend/js/content/formulas'
import {
  clock,
  dailyFormulas,
  dailyGrid,
  dateKey,
  dayNumber,
  secondsToNextDay,
} from '../../frontend/js/daily'

const dayAfter = (key: string, days: number) =>
  new Date(Date.parse(key) + days * 864e5).toISOString().slice(0, 10)
const ids = (key: string) => dailyFormulas(key, FORMULAS).map(({ id }) => id)

describe('latex-practice daily', function () {
  it('takes the date where the player is', function () {
    expect(dateKey(new Date(2027, 0, 5, 23, 59))).to.equal('2027-01-05')
    expect(dateKey(new Date(2027, 10, 30))).to.equal('2027-11-30')
    expect(secondsToNextDay(new Date(2027, 0, 5, 23, 59, 30))).to.equal(30)
    expect(secondsToNextDay(new Date(2027, 0, 5))).to.equal(86400)
  })

  it('counts the days', function () {
    expect(dayNumber('2027-01-01')).to.equal(1)
    expect(dayNumber('2027-02-01')).to.equal(32)
    expect(dayNumber('2028-03-01')).to.equal(426)
  })

  it('has the same five for everybody, from easy to hard', function () {
    expect(ids('2027-01-05')).to.deep.equal(ids('2027-01-05'))
    expect(ids('2027-01-05')).not.to.deep.equal(ids('2027-01-06'))
    for (let i = 0; i < 400; i++) {
      const formulas = dailyFormulas(dayAfter('2027-01-01', i), FORMULAS)
      expect(new Set(formulas).size).to.equal(5)
      expect(formulas.map(({ difficulty }) => difficulty)).to.deep.equal([
        1, 1, 2, 2, 3,
      ])
      expect(formulas.some(({ needsMhchem }) => needsMhchem)).to.be.false
    }
  })

  it('repeats nothing for some weeks, and works before the first day', function () {
    const first = Array.from({ length: 20 }, (_, i) =>
      ids(dayAfter('2027-01-01', i))
    ).flat()
    expect(new Set(first).size).to.equal(100)
    expect(ids('2026-12-31')).to.have.length(5)
    expect(ids('2020-02-29')).to.not.include(undefined)
  })

  it('draws the squares and the time', function () {
    expect(dailyGrid([3, 2, 1, 0])).to.equal('🟩🟩🟩\n🟨🟨⬜\n🟨⬜⬜\n⬛⬛⬛')
    expect(clock(0)).to.equal('0:00')
    expect(clock(125.4)).to.equal('2:05')
  })
})
