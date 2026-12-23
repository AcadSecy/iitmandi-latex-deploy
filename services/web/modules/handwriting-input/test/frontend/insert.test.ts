import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { LaTeXLanguage } from '../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { insertLatex } from '../../frontend/js/components/handwriting-controller'

describe('handwriting insert', function () {
  let view: EditorView

  beforeEach(function () {
    view = new EditorView({
      state: EditorState.create({
        doc: 'Area $$ here',
        selection: { anchor: 6 },
        extensions: [history()],
      }),
    })
  })

  afterEach(function () {
    view.destroy()
  })

  it('inserts at the cursor and one Undo removes only the insertion', function () {
    insertLatex(view, '\\frac{a}{b}')
    expect(view.state.doc.toString()).to.equal('Area $\\frac{a}{b}$ here')

    // typing right after the insert must not join its undo step
    view.dispatch({
      ...view.state.replaceSelection('+'),
      userEvent: 'input.type',
    })
    undo(view)
    expect(view.state.doc.toString()).to.equal('Area $\\frac{a}{b}$ here')
    undo(view)
    expect(view.state.doc.toString()).to.equal('Area $$ here')
  })

  it('replaces a selection', function () {
    view.dispatch({ selection: { anchor: 0, head: 4 } })
    insertLatex(view, 'x^2')
    expect(view.state.doc.toString()).to.equal('x^2 $$ here')
  })

  describe('in a LaTeX file', function () {
    // `|` marks the cursor, or both ends of a selection
    function load(marked: string) {
      const anchor = marked.indexOf('|')
      const last = marked.lastIndexOf('|')
      const head = last === anchor ? anchor : last - 1
      view.setState(
        EditorState.create({
          doc: marked.replaceAll('|', ''),
          selection: { anchor, head },
          extensions: [history(), LaTeXLanguage],
        })
      )
    }

    function check(marked: string, expected: string, latex = 'x^2') {
      load(marked)
      insertLatex(view, latex)
      expect(view.state.doc.toString()).to.equal(expected)
    }

    const wrapped = [
      'Area | here',
      'Area |old| here',
      '|$a$',
      '$a$|',
      '|$a$|',
      '\\(a\\)|',
      '\\[a\\]\n|',
      '\\begin{equation}a\\end{equation}|',
      '$\\text{a |} b$',
      '% note\n|',
      '\\verb+a+|',
      '\\textbf{|}',
    ]
    for (const marked of wrapped) {
      it(`wraps in ${JSON.stringify(marked)}`, function () {
        const from = marked.indexOf('|')
        const to = marked.lastIndexOf('|')
        check(
          marked,
          marked.slice(0, from) + '\\(x^2\\)' + marked.slice(to + 1)
        )
      })
    }

    const bare = [
      '$|$',
      '$|a$',
      '$a|$',
      '$a|old|b$',
      '\\(|\\)',
      '\\[a |\\]',
      '$$|$$',
      '$$\n|\n$$',
      '\\begin{equation}\n|\n\\end{equation}',
      '\\begin{align}\n|\n\\end{align}',
      '\\begin{align*}a &= |\\end{align*}',
      '\\begin{math}|\\end{math}',
      '\\ensuremath{|}',
      '\\ensuremath{\\frac{|}{2}}',
      '$\\text{$|$}$',
      '\\begin{verbatim}\n|\n\\end{verbatim}',
      '\\verb+a|b+',
      'text % note |',
      'text % note |\nmore',
      '\\newcommand{\\a}{$|$}',
      ...[
        'gather',
        'multline',
        'flalign',
        'alignat',
        'eqnarray',
        'displaymath',
        'IEEEeqnarray',
      ].map(name => `\\begin{${name}}\n|\n\\end{${name}}`),
      // long enough that the parser has not reached the cursor yet
      `${'word '.repeat(20000)}$a | b$ ${'word '.repeat(2000)}`,
      `${'word '.repeat(20000)}\\begin{equation}\na\n|\n\\end{equation}\ntext`,
    ]
    for (const marked of bare) {
      it(`stays bare in ${JSON.stringify(marked)}`, function () {
        const from = marked.indexOf('|')
        const to = marked.lastIndexOf('|')
        check(marked, marked.slice(0, from) + 'x^2' + marked.slice(to + 1))
      })
    }

    for (const latex of [
      '$a$',
      '$$a$$',
      '\\(a\\)',
      '\\[a\\]',
      '\\begin{align*}\na\n\\end{align*}',
    ]) {
      it(`does not wrap ${JSON.stringify(latex)} again`, function () {
        check('|', latex, latex)
      })
    }

    it('wraps an environment that needs math mode', function () {
      const matrix = '\\begin{pmatrix}a\\end{pmatrix}'
      check('|', `\\(${matrix}\\)`, matrix)
    })

    it('removes a wrapped insert with one Undo', function () {
      check('Area | here', 'Area \\(x^2\\) here')
      undo(view)
      expect(view.state.doc.toString()).to.equal('Area  here')
    })
  })
})
