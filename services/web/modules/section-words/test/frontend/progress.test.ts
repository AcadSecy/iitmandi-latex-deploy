import { expect } from 'chai'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { Snapshot } from 'overleaf-editor-core'
import {
  noWords,
  type KindWords,
  type Part,
} from '../../frontend/js/count-sections'
import {
  addDays,
  changeLimit,
  dayOf,
  goalState,
  lastDays,
  limitState,
  loadProgress,
  makeRows,
  matchLimits,
  parseWords,
  readKinds,
  readProgress,
  record,
  saveProgress,
  type Day,
} from '../../frontend/js/progress'
import { fileFinder, readTexts } from '../../frontend/js/project-texts'

const words = (text: number, others: Partial<KindWords> = {}): KindWords => ({
  ...noWords(),
  text,
  ...others,
})
const part = (title: string, level: number, text = 0, more = {}): Part => ({
  type: 'heading',
  level,
  title,
  path: 'main.tex',
  line: 1,
  own: words(text),
  ...more,
})

describe('section words: progress', function () {
  beforeEach(function () {
    window.localStorage.clear()
  })

  it('counts days across months and summer time', function () {
    expect(dayOf(new Date(2027, 0, 5, 23, 59))).to.equal('2027-01-05')
    expect(addDays('2027-02-27', 3)).to.equal('2027-03-02')
    expect(addDays('2027-03-29', -2)).to.equal('2027-03-27')
  })

  it('gives each day what was added since the count before', function () {
    let days: Day[] = []
    days = record(days, '2027-01-01', words(1000))
    // The first count of all is where it starts
    expect(lastDays(days, '2027-01-01', ['text']).at(-1)!.added).to.equal(0)
    days = record(days, '2027-01-01', words(1100))
    days = record(days, '2027-01-04', words(1400, { footnotes: 9 }))
    days = record(days, '2027-01-04', words(1350, { footnotes: 9 }))
    expect(lastDays(days, '2027-01-04', ['text'], 5)).to.deep.equal([
      { day: '2026-12-31', added: null },
      { day: '2027-01-01', added: 100 },
      { day: '2027-01-02', added: null },
      { day: '2027-01-03', added: null },
      { day: '2027-01-04', added: 250 },
    ])
    expect(
      lastDays(days, '2027-01-04', ['text', 'footnotes'], 1)[0].added
    ).to.equal(259)
    // A clock that was wrong does not leave days in the future
    days = record(days, '2027-01-02', words(1500))
    expect(days.map(item => item.day)).to.deep.equal([
      '2027-01-01',
      '2027-01-02',
    ])
    for (let i = 0; i < 100; i++) {
      days = record(days, addDays('2027-02-01', i), words(i))
    }
    expect(days).to.have.length(60)
  })

  it('works out what is left for a goal', function () {
    const goal = { words: 2000, due: '2027-01-10' }
    expect(goalState(goal, 1000, 1000, '2027-01-01')).to.deep.equal({
      done: false,
      left: 1000,
      share: 0.5,
      days: 10,
      perDay: 100,
    })
    // 60 words later, today still asks for 100 and not for 94
    expect(goalState(goal, 1060, 1000, '2027-01-01').perDay).to.equal(100)
    expect(goalState(goal, 900, 1000, '2027-01-01').perDay).to.equal(110)
    expect(goalState(goal, 1999, 1999, '2027-01-10')).to.include({
      days: 1,
      perDay: 1,
    })
    expect(goalState(goal, 1000, 1000, '2027-01-11')).to.include({
      days: 0,
      perDay: null,
    })
    expect(goalState(goal, 2100, 1000, '2027-01-01')).to.deep.equal({
      done: true,
      left: 0,
      share: 1,
      days: 10,
      perDay: null,
    })
    expect(goalState({ words: 10, due: null }, 4, 4, '2027-01-01')).to.include({
      left: 6,
      days: null,
      perDay: null,
    })
  })

  it('knows when a limit is kept', function () {
    const most = { kind: 'max', words: 250 } as const
    const least = { kind: 'min', words: 1500 } as const
    expect(limitState(most, 250)).to.deep.equal({
      state: 'kept',
      difference: 0,
    })
    expect(limitState(most, 262)).to.deep.equal({
      state: 'over',
      difference: 12,
    })
    expect(limitState(least, 900)).to.deep.equal({
      state: 'open',
      difference: 600,
    })
    expect(limitState(least, 1500).state).to.equal('kept')
  })

  it('adds the sections to their chapter', function () {
    const abstract = part('', 1, 0, {
      type: 'abstract',
      own: words(0, { abstract: 200, footnotes: 5 }),
    })
    const parts = [
      part('', 1, 7, { type: 'front' }),
      part('One', 1, 10),
      part('Background', 2, 20),
      abstract,
      part('Deep', 4, 5),
      part('More', 2, 1),
      part('Two', 1, 3),
    ]
    const rows = makeRows(parts, ['text'])
    expect(rows.map(row => [row.words, row.depth, row.inTotal])).to.deep.equal([
      [7, 0, true],
      [36, 0, true],
      [25, 1, true],
      [200, 0, false],
      [5, 2, true],
      [1, 1, true],
      [3, 0, true],
    ])
    expect(makeRows(parts, ['text', 'abstract', 'footnotes'])[3]).to.include({
      words: 205,
      inTotal: true,
    })
  })

  it('finds the limit of a part again', function () {
    const parts = [part('One', 1), part('Same', 2), part('Same', 2)]
    let limits = changeLimit(parts, [], 2, { kind: 'max', words: 100 })
    limits = changeLimit(parts, limits, 0, { kind: 'min', words: 50 })
    expect([...matchLimits(parts, limits)].map(([i, l]) => [i, l.words]))
      .to //
      .have.deep.members([
        [2, 100],
        [0, 50],
      ])
    // moved to another place and another file
    const moved = [
      part('Zero', 1),
      part('Same', 2),
      part('Same', 2),
      part('One', 1, 0, { path: 'one.tex' }),
    ]
    expect(matchLimits(moved, limits).get(3)?.words).to.equal(50)
    // only the title is new
    const renamed = [part('First', 1), part('Same', 2), part('Same', 2)]
    expect(matchLimits(renamed, limits).get(0)?.words).to.equal(50)
    limits = changeLimit(renamed, limits, 1, { kind: 'max', words: 7 })
    expect(limits.map(limit => limit.part)).to.include('heading/1/First')
    // taken away
    limits = changeLimit(renamed, limits, 0, null)
    expect(matchLimits(renamed, limits).has(0)).to.equal(false)
    expect(limits).to.have.length(2)
    // the part is gone for now: its limit waits
    expect(matchLimits([part('One', 1)], limits).size).to.equal(0)
  })

  it('does not give a limit to another part by mistake', function () {
    const parts = [part('A', 1), part('B', 1)]
    const limits = changeLimit(parts, [], 0, { kind: 'max', words: 5 })
    const both = changeLimit(parts, limits, 1, { kind: 'max', words: 9 })
    // A was deleted, and B is now at its place with its own limit
    const matched = matchLimits([part('B', 1)], both)
    expect(matched.get(0)?.words).to.equal(9)
  })

  it('stores each document of a project apart', function () {
    const progress = {
      limits: [],
      goal: { words: 500, due: '2027-02-01' },
      days: record([], '2027-01-01', words(3)),
    }
    expect(saveProgress('p1', 'main.tex', progress)).to.equal(true)
    expect(loadProgress('p1', 'main.tex')).to.deep.equal(progress)
    expect(loadProgress('p1', 'other.tex').goal).to.equal(null)
    expect(loadProgress('p2', 'main.tex').goal).to.equal(null)
    for (let i = 0; i < 20; i++) saveProgress('p1', `${i}.tex`, progress)
    expect(
      Object.keys(JSON.parse(localStorage.getItem('section-words:p1')!))
    ).to.have.length(10)
  })

  it('survives damaged storage', function () {
    const empty = { limits: [], goal: null, days: [] }
    for (const text of [
      '{',
      '7',
      '[]',
      'null',
      '{"main.tex":5}',
      '{"main.tex":{"limits":7,"goal":"x","days":{"a":1}}}',
      '{"main.tex":{"limits":[null,{"kind":"max"}],"goal":{"words":-1},"days":[{"day":"2027-99-99"},{"day":"2027-01-01","start":{},"end":null}]}}',
      '{"__proto__":{"goal":1}}',
    ]) {
      localStorage.setItem('section-words:p', text)
      expect(loadProgress('p', 'main.tex'), text).to.deep.equal(empty)
      expect(loadProgress('p', '__proto__'), text).to.deep.equal(empty)
      expect(saveProgress('p', 'main.tex', empty)).to.equal(true)
    }
    expect(readProgress({ goal: { words: 5, due: 'soon' } }).goal)
      .to.deep //
      .equal({ words: 5, due: null })
    expect(
      readProgress({
        limits: [
          {
            kind: 'max',
            words: 1.5,
            part: 'heading/2/A',
            nth: 0,
            path: 'main.tex',
            place: 0,
          },
          {
            kind: 'min',
            words: 1e300,
            part: 'heading/2/B',
            nth: 0,
            path: 'main.tex',
            place: 1,
          },
          {
            kind: 'max',
            words: 100,
            part: 'heading/2/C',
            nth: 1.5,
            path: 'main.tex',
            place: 0,
          },
        ],
        goal: { words: 0.5, due: '2027-02-31' },
        days: [
          { day: '2027-02-29', start: words(1), end: words(2) },
          { day: '2027-02-31', start: words(1), end: words(1e308) },
          { day: '2027-03-01', start: words(1.5), end: words(3) },
          { day: '2024-02-29', start: words(4), end: words(5) },
        ],
      })
    ).to.deep.equal({
      limits: [],
      goal: null,
      days: [{ day: '2024-02-29', start: words(4), end: words(5) }],
    })
    expect(
      readProgress({ goal: { words: 5, due: '2027-04-31' } }).goal
    ).to.deep.equal({ words: 5, due: null })
    const many = Array.from({ length: 400 }, (_, i) => ({
      kind: 'max' as const,
      words: 10,
      part: `heading/2/S${i}`,
      nth: 0,
      path: 'main.tex',
      place: i,
    }))
    expect(readProgress({ limits: many }).limits).to.have.length(300)
  })

  it('reads the choice of the word count window', function () {
    expect(readKinds(null)).to.deep.equal(['text'])
    expect(readKinds('text')).to.deep.equal(['text'])
    expect(readKinds([])).to.deep.equal([])
    expect(readKinds(['abstract', 'text', 'nonsense'])).to.deep.equal([
      'text',
      'abstract',
    ])
  })

  it('reads numbers as people write them', function () {
    expect(parseWords('1,500')).to.equal(1500)
    expect(parseWords(' 20 000 ')).to.equal(20000)
    for (const text of ['', '0', '-5', 'many', '1e99', '99999999']) {
      expect(parseWords(text), text).to.equal(null)
    }
  })
})

describe('section words: files', function () {
  it('finds files as the word count window does', function () {
    const snapshot = new ProjectSnapshot('test')
    const files = Object.fromEntries(
      ['main.tex', 'a.tex', 'ch/a.tex', 'ch/b.tex', 'ch/x/c.tex', 'n.txt'].map(
        name => [name, { content: `text of ${name}` }]
      )
    )
    // @ts-expect-error "snapshot" is private
    snapshot.snapshot = Snapshot.fromRaw({
      files: {
        ...files,
        'fig.png': { hash: 'a'.repeat(40), byteLength: 5 },
      },
    })
    const finder = fileFinder(readTexts(snapshot))
    for (const base of ['/', '/ch', '/ch/x']) {
      for (const name of [
        'a',
        'a.tex',
        './b',
        'b.tex',
        '../a',
        '../../n.txt',
        'x/c',
        'ch/b',
        '/main.tex',
        'fig.png',
        'nothing',
        '',
      ]) {
        const found = snapshot.locateFile(name, base)
        expect(finder.locateFile(name, base), `${base} ${name}`).to.equal(found)
        if (found && found !== 'fig.png') {
          expect(finder.getDocContents(found)).to.equal(
            snapshot.getDocContents(found)
          )
        }
      }
    }
  })
})
