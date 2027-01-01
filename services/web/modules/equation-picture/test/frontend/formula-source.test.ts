import { expect } from 'chai'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { documentCommands } from '@/features/source-editor/languages/latex/document-commands'
import { documentEnvironments } from '@/features/source-editor/languages/latex/document-environments'
import {
  findFormula,
  projectDefinitions,
  withoutDelimiters,
  withoutNumbers,
} from '../../frontend/js/formula-source'

/** ¦ is the cursor, or both ends of a selection */
function stateOf(text: string) {
  const [before, middle, after] = text.split('¦')
  const doc = before + middle + (after ?? '')
  const state = EditorState.create({
    doc,
    selection: {
      anchor: before.length,
      head: before.length + (after === undefined ? 0 : middle.length),
    },
    extensions: [LaTeXLanguage, documentCommands, documentEnvironments],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  return state
}
const found = (text: string) => findFormula(stateOf(text))

describe('equation picture: the formula in the text', function () {
  it('takes the formula at the cursor', function () {
    expect(found('Let $a^¦2$ be.')).to.equal('a^2')
    expect(found('Let \\(a^2¦\\) be.')).to.equal('a^2')
    expect(found('\\[\n  x = ¦1\n\\]')).to.equal('x = 1')
    expect(
      found('\\begin{equation}\n  E = mc^¦2\n  \\label{eq:e}\n\\end{equation}')
    ).to.equal('E = mc^2')
    expect(
      found('\\begin{align}\na &= ¦b \\label{a} \\\\\nc &= d\n\\end{align}')
    ).to.equal('\\begin{align}\na &= b  \\\\\nc &= d\n\\end{align}')
  })

  it('takes it from just before and just after as well', function () {
    expect(found('Let ¦$a$ be.')).to.equal('a')
    expect(found('Let $a$¦ be.')).to.equal('a')
  })

  it('takes the selection', function () {
    expect(found('Let $a + ¦b + c¦$ be.')).to.equal('b + c')
    expect(found('Let ¦$a + b$¦ be.')).to.equal('a + b')
    // an empty selection of spaces is none
    expect(found('Let $a¦ ¦+ b$ be.')).to.equal('a + b')
  })

  it('finds nothing in plain text', function () {
    expect(found('Plain ¦text, 5\\$.')).to.equal('')
    expect(found('% $a¦$')).to.equal('')
  })

  it('takes delimiters away only around the whole', function () {
    expect(withoutDelimiters(' $$ a $$ ')).to.equal('a')
    expect(withoutDelimiters('\\[ a \\]')).to.equal('a')
    expect(withoutDelimiters('\\begin{equation*}a\\end{equation*}')).to.equal(
      'a'
    )
    expect(withoutDelimiters('$a$ and $b$')).to.equal('$a$ and $b$')
    expect(withoutDelimiters('\\text{5\\$}')).to.equal('\\text{5\\$}')
  })

  it('leaves labels and numbers out, and nothing else', function () {
    expect(withoutNumbers('a \\tag{$*$} \\label{x}')).to.equal('a')
    expect(withoutNumbers('a \\\\label{x}')).to.equal('a \\\\label{x}')
    expect(
      withoutNumbers('E = mc^2 \\tag{\\mathbf{\\mathrm{a}}} \\label{x{y{z}}}')
    ).to.equal('E = mc^2')
    expect(withoutNumbers('x = 1 \\tag{\\text{a\\}b}}')).to.equal('x = 1')
  })

  it('has the commands of the document', function () {
    const definitions = projectDefinitions(
      stateOf('\\newcommand{\\vect}[1]{\\mathbf{#1}}\n$\\vect{a}¦$')
    )
    expect(definitions).to.contain('\\newcommand{\\vect}[1]{\\mathbf{#1}}')
  })
})
