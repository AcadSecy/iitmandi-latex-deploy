import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  codeFolding,
  ensureSyntaxTree,
  foldable,
  foldAll,
  foldedRanges,
  unfoldAll,
} from '@codemirror/language'
import { bibtex } from '@/features/source-editor/languages/bibtex'

const bib = [
  '@string{acm = {ACM Press}}',
  '',
  '@article{knuth84,',
  '  author = {Knuth, Donald},',
  '  title = {Literate Programming},',
  '  year = {1984}',
  '}',
  '',
  '@book{lamport94,',
  '  author = {Lamport, Leslie},',
  '  title = {{\\LaTeX}: A Document Preparation System},',
  '  year = 1994,',
  '}',
  '',
  '@misc(lamport-misc,',
  '  title = "Notes"',
  ')',
  '',
  '@preamble{',
  '  "\\newcommand{\\noop}[1]{}"',
  '}',
].join('\n')

const makeView = (doc: string) => {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [bibtex(), codeFolding()] }),
  })
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  return view
}

// the lines that have a fold marker, and the text each fold hides
const folds = (state: EditorState) => {
  const result: { line: number; hidden: string }[] = []
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    const range = foldable(state, line.from, line.to)
    if (range) {
      result.push({ line: n, hidden: state.sliceDoc(range.from, range.to) })
    }
  }
  return result
}

const countFolded = (state: EditorState) => {
  let count = 0
  foldedRanges(state).between(0, state.doc.length, () => {
    count++
  })
  return count
}

describe('BibTeX folding', function () {
  it('offers a fold on the first line of each multi-line entry', function () {
    const view = makeView(bib)
    const result = folds(view.state)
    expect(result.map(fold => fold.line)).to.deep.equal([3, 9, 15, 19])
    view.destroy()
  })

  it('hides the fields and keeps the braces visible', function () {
    const view = makeView(bib)
    const [knuth, lamport, misc] = folds(view.state)
    expect(knuth.hidden).to.equal(
      'knuth84,\n  author = {Knuth, Donald},\n  title = {Literate Programming},\n  year = {1984}\n'
    )
    expect(lamport.hidden.startsWith('lamport94,')).to.equal(true)
    expect(lamport.hidden.endsWith('year = 1994,\n')).to.equal(true)
    expect(misc.hidden).to.equal('lamport-misc,\n  title = "Notes"\n')
    view.destroy()
  })

  it('does not fold a one-line entry or a free-form comment', function () {
    const view = makeView(
      'Some notes about this file\n@string{acm = {ACM Press}}\n@article{a, title={T}}\n'
    )
    expect(folds(view.state)).to.deep.equal([])
    view.destroy()
  })

  it('folds an entry that has no closing brace yet to the end', function () {
    const view = makeView('@article{open,\n  title = {T},\n  year = 2000,\n')
    const [fold] = folds(view.state)
    expect(fold.line).to.equal(1)
    expect(fold.hidden.startsWith('open,')).to.equal(true)
    view.destroy()
  })

  it('folds and unfolds every entry at once', function () {
    const view = makeView(bib)
    expect(foldAll(view)).to.equal(true)
    expect(countFolded(view.state)).to.equal(4)
    expect(unfoldAll(view)).to.equal(true)
    expect(countFolded(view.state)).to.equal(0)
    view.destroy()
  })
})
