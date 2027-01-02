import { expect } from 'chai'
import type { Card } from '../../frontend/js/cards'
import {
  answer,
  chosenCards,
  currentCard,
  isKindOn,
  isSectionOn,
  NEW_STUDY,
  readStudy,
  reorder,
  resumedRound,
  startRound,
  turn,
} from '../../frontend/js/study'

const card = (id: string, more: Partial<Card> = {}) =>
  ({
    id,
    kind: 'definition',
    section: { key: 's', title: 's', path: 'main.tex' },
    document: 0,
    ...more,
  }) as Card

describe('revision cards: the round', function () {
  it('begins with the cards that are known least', function () {
    const { open } = startRound(['a', 'b', 'c'], { a: 3, b: 2 }, false)
    expect(open).to.deep.equal(['c', 'b', 'a'])
  })

  it('shuffles within a box', function () {
    const { open } = startRound(['a', 'b', 'c', 'd'], { b: 2 }, true, () => 0)
    expect(open).to.deep.equal(['c', 'd', 'a', 'b'])
  })

  it('moves a known card up and out of the round', function () {
    let round = startRound(['a', 'b'], {}, false)
    let boxes: Record<string, number> = { a: 5 }
    round = startRound(['b', 'a'], boxes, false)
    ;({ round, boxes } = answer(round, boxes, true))
    expect(boxes.b).to.equal(2)
    expect(currentCard(round)).to.equal('a')
    ;({ round, boxes } = answer(round, boxes, true))
    expect(boxes.a).to.equal(5)
    expect(currentCard(round)).to.equal(null)
    expect(round.known).to.deep.equal(['b', 'a'])
  })

  it('brings a card that is not known back after the others', function () {
    const first = answer(
      startRound(['a', 'b'], { a: 1 }, false),
      { a: 4 },
      false
    )
    expect(first.boxes.a).to.equal(1)
    expect(first.round.open).to.deep.equal(['b', 'a'])
    expect(currentCard(first.round)).to.equal('b')
    expect(first.round.missed).to.deep.equal(['a'])
    // from the last place it goes to the first card, not to itself
    const last = answer(turn(first.round, -1), {}, false)
    expect(currentCard(last.round)).to.equal('b')
    expect(last.round.missed).to.deep.equal(['a'])
  })

  it('goes round in both directions', function () {
    const round = startRound(['a', 'b', 'c'], {}, false)
    expect(currentCard(turn(round, -1))).to.equal('c')
    expect(currentCard(turn(turn(round, -1), 1))).to.equal('a')
  })

  it('puts the cards that are left in the order of the notes again', function () {
    const round = { open: ['c', 'a'], at: 1, known: ['b'], missed: ['a'] }
    expect(reorder(round, ['a', 'b', 'c'], {}, false)).to.deep.equal({
      open: ['a', 'c'],
      at: 0,
      known: ['b'],
      missed: ['a'],
    })
  })

  it('leaves out equations, other files and well known cards', function () {
    const cards = [
      card('a'),
      card('b', { kind: 'equation' }),
      card('c', {
        document: 1,
        section: { key: 'old', title: '', path: 'old.tex' },
      }),
      card('d'),
    ]
    const ids = (settings: Partial<typeof NEW_STUDY.settings>) =>
      chosenCards(cards, {
        settings: { ...NEW_STUDY.settings, ...settings },
        boxes: { d: 4 },
      })
        .map(({ id }) => id)
        .join('')
    expect(ids({})).to.equal('ad')
    expect(ids({ skipWellKnown: true })).to.equal('a')
    expect(ids({ kinds: { equation: true } })).to.equal('abd')
    expect(ids({ sections: { old: true, s: false } })).to.equal('c')
    // notes that have equations only
    expect(
      chosenCards([cards[1]], { settings: NEW_STUDY.settings, boxes: {} })
    ).to.have.length(1)
  })

  it('goes on with a saved round after the notes changed', function () {
    const round = { open: ['a', 'gone', 'b'], at: 2, known: ['k'], missed: [] }
    expect(resumedRound(round, ['k', 'a', 'b', 'new'])).to.deep.equal({
      open: ['a', 'b', 'new'],
      at: 2,
      known: ['k'],
      missed: [],
    })
    expect(resumedRound(round, ['new'])).to.equal(null)
    expect(resumedRound(null, ['a'])).to.equal(null)
  })

  it('reads only what it can use from the browser', function () {
    expect(readStudy(null)).to.equal(NEW_STUDY)
    expect(readStudy('x')).to.equal(NEW_STUDY)
    expect(
      readStudy({
        boxes: { a: 2, b: 9, c: 'x' },
        settings: { kinds: { lemma: false, x: 1 }, shuffle: 'yes' },
        round: { open: ['a', 1], at: -3 },
      })
    ).to.deep.equal({
      boxes: { a: 2 },
      settings: {
        kinds: { lemma: false },
        sections: {},
        shuffle: false,
        skipWellKnown: false,
      },
      round: { open: ['a'], at: 0, known: [], missed: [] },
    })
  })

  it('ignores inherited property names in kind and section settings', function () {
    const cards = [
      {
        id: '1',
        kind: 'constructor',
        section: { key: 'constructor', title: 'C' },
        document: 1,
      },
      {
        id: '2',
        kind: 'definition',
        section: { key: 'toString', title: 'T' },
        document: 0,
      },
    ] as any
    expect(isKindOn(NEW_STUDY.settings, 'constructor', cards)).to.equal(true)
    expect(isSectionOn(NEW_STUDY.settings, cards[0], cards)).to.equal(false)
    expect(isSectionOn(NEW_STUDY.settings, cards[1], cards)).to.equal(true)
  })
})
