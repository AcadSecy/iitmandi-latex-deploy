import { expect } from 'chai'
import {
  adviceFor,
  answerKey,
  cleanMarks,
  inVersion,
  marksText,
  moveItem,
  newPart,
  Paper,
  questionsOf,
  shuffle,
  staysLast,
  totalMarks,
  versionOf,
} from '../../frontend/js/paper'
import { options, question, samplePaper, seeded } from './sample-paper'

describe('question paper: the paper', function () {
  it('adds up the marks, with the parts', function () {
    // 1 + 1.5 + 1 + 0 + 3 + (2 + 0.5) + 5 + 4
    expect(totalMarks(samplePaper())).to.equal(18)
    expect(marksText(2.5)).to.equal('2½')
    expect(marksText(0.5)).to.equal('½')
    expect(cleanMarks(1.3)).to.equal(1.5)
    expect(cleanMarks(-4)).to.equal(0)
  })

  it('has the same questions in every version, in other orders', function () {
    const paper = samplePaper({ versions: 4 })
    const ids = (version: number) =>
      versionOf(paper, version).map(({ questions }) =>
        questions.map(({ id }) => id)
      )
    const all = [0, 1, 2, 3].map(ids)
    for (const version of all) {
      // each section keeps its questions
      expect(version.map(group => [...group].sort())).to.deep.equal(
        all[0].map(group => [...group].sort())
      )
    }
    expect(new Set(all.map(groups => groups.join('|'))).size).to.equal(4)
  })

  it('has the right key for every version', function () {
    const paper = samplePaper({ versions: 4 })
    for (const version of [0, 1, 2, 3]) {
      const shown = versionOf(paper, version).flatMap(
        ({ questions }) => questions
      )
      for (const { number, answer } of answerKey(paper, version)) {
        const item = shown[number - 1]
        if (item.kind === 'truefalse') {
          expect(answer).to.equal(item.isTrue ? 'True' : 'False')
        } else {
          expect(item.options[answer.charCodeAt(0) - 65].isRight).to.equal(true)
        }
      }
      expect(answerKey(paper, version)).to.have.length(4)
    }
    expect(answerKey(paper, 0).map(({ answer }) => answer)).to.deep.equal([
      'B',
      'C',
      'True',
      'False',
    ])
  })

  it('keeps "None of the above" last', function () {
    const paper = samplePaper({ versions: 4 })
    for (const version of [0, 1, 2, 3]) {
      const [item] = versionOf(paper, version)
        .flatMap(({ questions }) => questions)
        .filter(({ text }) => text.includes('SI unit'))
      expect(item.options.at(-1)!.text).to.equal('None of the above')
    }
    expect(staysLast('All of these.')).to.equal(true)
    expect(staysLast('Both A and the above')).to.equal(true)
    expect(staysLast('All metals conduct')).to.equal(false)
  })

  it('mixes only what is asked for', function () {
    const paper = samplePaper({ versions: 3, mixQuestions: false })
    expect(
      versionOf(paper, 1).flatMap(({ questions }) =>
        questions.map(({ id }) => id)
      )
    ).to.deep.equal(questionsOf(paper).map(({ id }) => id))
    const plain = samplePaper({ versions: 3, mixOptions: false })
    expect(
      answerKey(plain, 2)
        .map(({ answer }) => answer)
        .sort()
    ).to.deep.equal(['B', 'C', 'False', 'True'])
  })

  it('mixes again without changing the paper it was given', function () {
    const paper = samplePaper({ versions: 2 })
    const before = JSON.stringify(paper)
    const again = shuffle(paper, seeded(99))
    expect(JSON.stringify(paper)).to.equal(before)
    expect(JSON.stringify(again)).not.to.equal(before)
  })

  it('gives a new question a place among the mixed ones', function () {
    const list = options('a', 'b', 'c')
    expect(inVersion(list, 1)).to.have.length(3)
    expect(inVersion(list, 0)).to.equal(list)
  })

  it('moves things', function () {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(
      moveItem(list, 'a', 2)
        .map(({ id }) => id)
        .join('')
    ).to.equal('bca')
    expect(moveItem(list, 'a', -1)).to.equal(list)
    expect(moveItem(list, 'x', 1)).to.equal(list)
  })

  it('says what is not finished', function () {
    expect(adviceFor(question('open', ''))).to.equal('no-text')
    expect(adviceFor(question('open', '', { parts: [newPart('x')] }))).to.equal(
      null
    )
    expect(adviceFor(question('choice', 'x'))).to.equal('few-options')
    expect(
      adviceFor(question('choice', 'x', { options: options('a', 'b') }))
    ).to.equal('no-right')
    expect(
      adviceFor(question('choice', 'x', { options: options('a', '*a') }))
    ).to.equal('same-options')
    expect(adviceFor(question('blank', 'x'))).to.equal('no-blank')
    expect(adviceFor(question('blank', 'x [[y]]'))).to.equal(null)
  })

  it('survives being kept as JSON', function () {
    const paper = samplePaper({ versions: 4 })
    const kept: Paper = JSON.parse(JSON.stringify(paper))
    expect(answerKey(kept, 3)).to.deep.equal(answerKey(paper, 3))
  })
})
