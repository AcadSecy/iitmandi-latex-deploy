import { expect } from 'chai'
import {
  changed,
  contextOf,
  editsNow,
  excerpt,
} from '../../frontend/js/apply-hint'
import { findHints } from '../../frontend/js/hints'

const TEXT = 'First we go to the the market, in order to buy "good" apples.'
const hintsOf = (text: string) => findHints([{ path: 'a.tex', text }])

const apply = (
  text: string,
  edits: { from: number; to: number; insert: string }[]
) =>
  [...edits]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      text
    )

describe('writing hints: changing the text', function () {
  it('changes exactly what was shown', async function () {
    const hints = await hintsOf(TEXT)
    expect(hints.map(changed)).to.deep.equal(['the', 'to', "``good''"])
    const edits = hints.flatMap(
      hint => editsNow(TEXT, hint, contextOf(TEXT, hint))!
    )
    expect(apply(TEXT, edits)).to.equal(
      "First we go to the market, to buy ``good'' apples."
    )
  })

  it('finds the place again when somebody typed above it', async function () {
    const [hint] = await hintsOf(TEXT)
    const now = `New words.\n${TEXT}`
    const edits = editsNow(now, hint, contextOf(TEXT, hint))!
    expect(apply(now, edits)).to.match(
      /^New words\.\nFirst we go to the market/
    )
  })

  it('refuses when the text has changed or is there twice', async function () {
    const [hint] = await hintsOf(TEXT)
    const context = contextOf(TEXT, hint)
    expect(editsNow(TEXT.replace('the the', 'the'), hint, context)).to.equal(
      null
    )
    expect(editsNow(TEXT.replace('we go', 'we run'), hint, context)).to.equal(
      null
    )
    expect(editsNow(`x ${TEXT} ${TEXT}`, hint, context)).to.equal(null)
    expect(editsNow('', hint, context)).to.equal(null)
  })

  it('shows some words around the place, from its own paragraph', async function () {
    const text = `Another paragraph.\n\n${TEXT} ${'Many more words come after it. '.repeat(4)}`
    const [hint] = await hintsOf(text)
    const { before, after } = excerpt(text, hint)
    expect(before).to.equal('First we go to ')
    expect(after).to.match(/^ market, in order to buy .*…$/)
  })
})
