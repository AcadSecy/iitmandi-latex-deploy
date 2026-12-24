import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { CompletionContext } from '@codemirror/autocomplete'
import { history, redo, undo, undoDepth } from '@codemirror/commands'
import {
  ensureSyntaxTree,
  LanguageSupport,
  indentUnit,
} from '@codemirror/language'
import {
  EditorSelection,
  EditorState,
  Extension,
  Transaction,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  editable,
  setEditable,
} from '@/features/source-editor/extensions/editable'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import slashInsert from '../../../slash-insert/frontend/completions/slash-insert'
import { modalInsertion } from '../../../slash-insert/frontend/completions/transactions'
import {
  equationChange,
  findEquationTarget,
  wrapMath,
} from '../../frontend/js/equation-target'
import { fromMathLive, toMathLive } from '../../frontend/js/mathlive-latex'
import {
  applyEquation,
  endEquationSession,
  startEquationSession,
} from '../../frontend/js/equation-session'
import * as loader from '../../frontend/js/load-mathlive'
import { isCursorOutside } from '../../frontend/js/cursor-outside'
import EquationEditorModal from '../../frontend/js/components/equation-editor-modal'

const t = (key: string, options?: Record<string, string>) =>
  i18n.t(key, options)

function cursorState(
  doc: string,
  anchor = doc.length,
  head = anchor,
  extensions: Extension = []
) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(anchor, head),
    extensions: [
      new LanguageSupport(LaTeXLanguage),
      indentUnit.of('    '),
      extensions,
    ],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  return state
}

const targetAt = (doc: string, anchor: number, head = anchor) =>
  findEquationTarget(cursorState(doc, anchor, head))

function written(doc: string, anchor: number, latex: string, display = false) {
  const target = targetAt(doc, anchor)
  const change = equationChange(target, latex, display ? 'display' : 'inline')
  return doc.slice(0, change.from) + change.insert + doc.slice(change.to)
}

describe('equation editor LaTeX', function () {
  it('wraps inline and display math', function () {
    expect(wrapMath('x^2', 'inline')).to.equal('\\(x^2\\)')
    expect(wrapMath('x^2', 'display')).to.equal('\\[x^2\\]')
    // a trailing lone backslash must not swallow the closing delimiter
    expect(wrapMath('a\\', 'inline')).to.equal('\\(a\\ \\)')
    expect(wrapMath('a\\\\', 'inline')).to.equal('\\(a\\\\\\)')
  })

  it('drops MathLive placeholders', function () {
    expect(fromMathLive('\\frac{\\placeholder{}}{\\placeholder{}}')).to.equal(
      '\\frac{}{}'
    )
    expect(fromMathLive('x^\\placeholder{}+y_\\placeholder{}')).to.equal(
      'x^{}+y_{}'
    )
    expect(fromMathLive('a\\\\\\placeholder{}')).to.equal('a\\\\')
    expect(fromMathLive('\\sqrt{2}')).to.equal('\\sqrt{2}')
  })

  it('writes LaTeX that amsmath knows', function () {
    const cases = {
      'y^{\\doubleprime}': 'y^{\\prime\\prime}',
      'y^\\doubleprime': 'y^{\\prime\\prime}',
      'x\\coloneq y': 'x\\mathrel{:=} y',
      '90\\degree': '90{}^{\\circ}',
      'x^{\\degree}': 'x^{\\circ}',
      'a\\hspace1cm b\\hspace*-2.5em c': 'a\\hspace{1cm} b\\hspace*{-2.5em} c',
      'a\\mspace3mu': 'a\\mspace{3mu}',
      '\\left\\{x\\middle{|}y\\right\\}': '\\left\\{x\\middle|y\\right\\}',
      'a\\middle{\\vert}b': 'a\\middle\\vert b',
      'a\\middle{\\{}b\\middle{\\}}': 'a\\middle\\{b\\middle\\}',
      '\\bm{\\omega}': '\\boldsymbol{\\omega}',
      // a line break, then letters that start with a replaced command
      'a\\\\bm': 'a\\\\bm',
      'a\\\\degree': 'a\\\\degree',
      'a\\\\hspace1cm': 'a\\\\hspace1cm',
      'a\\\\mspace3mu': 'a\\\\mspace3mu',
      'a\\\\middle{b}': 'a\\\\middle{b}',
      'a\\\\mvert': 'a\\\\mvert',
    }
    for (const [latex, expected] of Object.entries(cases)) {
      expect(fromMathLive(latex)).to.equal(expected)
    }
  })

  it('keeps the commands that the document has', function () {
    expect(
      fromMathLive(
        '\\bm{v}\\coloneqq y^{\\doubleprime}+90\\degree',
        '\\bm{v} \\coloneqq y + 90\\degree'
      )
    ).to.equal('\\bm{v}\\coloneqq y^{\\prime\\prime}+90\\degree')
  })

  it('keeps a slash that is a delimiter', function () {
    const latex = '\\left. x \\right/ y + \\bigg/ z / 2'
    expect(toMathLive(latex)).not.to.match(/(?:right|bigg)\s*\//)
    expect(fromMathLive(toMathLive(latex))).to.equal(
      '\\left. x \\right/ y + \\bigg/ z / 2'
    )
    expect(toMathLive('a\\\\left/b')).to.equal('a\\\\left/b')
  })
})

describe('equation editor target at the cursor', function () {
  it('inserts new inline math within text and display math on a blank line', function () {
    expect(targetAt('Area  here', 5)).to.include({
      kind: 'new',
      from: 5,
      to: 5,
      latex: '',
      style: 'inline',
    })
    expect(targetAt('a\n\nb', 2)).to.include({ kind: 'new', style: 'display' })
    expect(written('Area  here', 5, 'x')).to.equal('Area \\(x\\) here')
    expect(written('a\n\nb', 2, 'x', true)).to.equal('a\n\\[x\\]\nb')
    // display math within text gets a line of its own
    expect(written('see  here', 4, 'x', true)).to.equal('see \n\\[x\\]\n here')
  })

  it('loads and replaces a selection outside math', function () {
    expect(targetAt('one two', 0, 3)).to.include({
      kind: 'new',
      latex: 'one',
      style: 'inline',
    })
    expect(targetAt('x+1', 0, 3)).to.include({ latex: 'x+1', style: 'display' })
  })

  for (const [doc, cursor, latex, style] of [
    ['Area $x^2$ here', 7, 'x^2', 'inline'],
    ['a\n$$ x $$\nb', 5, 'x', 'display'],
    ['\\(y\\)', 2, 'y', 'inline'],
    ['\\[ z \\]', 3, 'z', 'display'],
  ] as const) {
    it(`loads the expression in ${JSON.stringify(doc)}`, function () {
      expect(targetAt(doc, cursor)).to.include({
        kind: 'container',
        latex,
        style,
      })
    })
  }

  it('treats a cursor just before or after an expression as outside it', function () {
    expect(targetAt('Area $x$ here', 5).kind).to.equal('new')
    expect(targetAt('Area $x$ here', 8).kind).to.equal('new')
  })

  it('replaces the content in place, or rewrites the delimiters for the other style', function () {
    expect(written('Area $a$ here', 6, 'b+c')).to.equal('Area $b+c$ here')
    const target = targetAt('Area $a$ here', 6)
    expect(equationChange(target, 'b+c', 'inline').cursor).to.equal(10)
    expect(written('Area $a$ here', 6, 'a', true)).to.equal(
      'Area \n\\[a\\]\n here'
    )
  })

  it('edits the body of an equation and keeps its label', function () {
    const snippet =
      '\\begin{equation}\n    \n    \\label{eq:a}\n\\end{equation}'
    expect(targetAt(snippet, 21)).to.include({
      kind: 'environment',
      latex: '',
      contentFrom: 21,
      environment: 'equation',
    })
    expect(written(snippet, 21, 'x^2')).to.equal(
      '\\begin{equation}\n    x^2\n    \\label{eq:a}\n\\end{equation}'
    )
    const filled =
      '\\begin{equation}\n  E = mc^2 \\label{eq:e}\n\\end{equation}'
    expect(targetAt(filled, 20).latex).to.equal('E = mc^2')
    expect(written(filled, 20, 'E = mc^3')).to.equal(
      '\\begin{equation}\n  E = mc^3 \\label{eq:e}\n\\end{equation}'
    )
    expect(
      targetAt('\\begin{equation}\\label{a} x \\end{equation}', 28).latex
    ).to.equal('x')
  })

  for (const [name, doc, cursor] of [
    ['align', '\\begin{align}\na &= b\n\\end{align}', 15],
    [
      'a label in the middle',
      '\\begin{equation} a \\label{l} b \\end{equation}',
      18,
    ],
    ['unclosed math', 'a $x b', 4],
    [
      'a matrix',
      '\\begin{equation}\\begin{matrix} a \\end{matrix}\\end{equation}',
      32,
    ],
  ] as const) {
    it(`inserts bare LaTeX inside ${name}`, function () {
      expect(targetAt(doc, cursor)).to.include({
        kind: 'math',
        from: cursor,
        to: cursor,
      })
      expect(written(doc, cursor, 'c')).to.equal(
        doc.slice(0, cursor) + 'c' + doc.slice(cursor)
      )
    })
  }

  it('uses only the cursor when the selection crosses the edge of an expression', function () {
    expect(targetAt('a $b$ c', 1, 4).kind).to.equal('container')
    expect(targetAt('a $b$ c', 4, 1)).to.include({
      kind: 'new',
      from: 1,
      to: 1,
    })
  })
})

describe('equation editor insertion', function () {
  let view: EditorView
  afterEach(function () {
    view?.destroy()
    sinon.restore()
  })

  it('replaces an expression in one transaction, undone in one step', function () {
    view = new EditorView({
      state: cursorState('Area $a$ here', 6, 6, history()),
    })
    view.dispatch({
      changes: { from: 0, insert: 'x ' },
      userEvent: 'input.type',
    })
    const session = startEquationSession(view)!
    expect(applyEquation(view, session, '\\pi r^2', 'inline')).to.be.true
    expect(view.state.doc.toString()).to.equal('x Area $\\pi r^2$ here')
    undo(view)
    expect(view.state.doc.toString()).to.equal('x Area $a$ here')
    undo(view)
    expect(view.state.doc.toString()).to.equal('Area $a$ here')
  })

  it('loads the packages that the equation needs, in the same step', function () {
    const before = '\\documentclass{article}\n'
    const body = '\\begin{document}\nLet $a$ be\n\\end{document}\n'
    const cursor = before.length + body.indexOf('a$ be')
    view = new EditorView({
      state: cursorState(before + body, cursor, cursor, history()),
    })
    const session = startEquationSession(view)!
    const latex = '\\text{a} \\in \\mathbb{N}'
    expect(applyEquation(view, session, latex, 'inline')).to.be.true
    expect(view.state.doc.toString()).to.equal(
      before +
        '\\usepackage{amsmath}\n\\usepackage{amssymb}\n' +
        body.replace('$a$', `$${latex}$`)
    )
    const { head } = view.state.selection.main
    expect(view.state.sliceDoc(head, head + 3)).to.equal(' be')
    undo(view)
    expect(view.state.doc.toString()).to.equal(before + body)
  })

  it('does not add a conflicting or duplicate package added by a co-author while the dialog is open', function () {
    const before = '\\documentclass{article}\n'
    const body = '\\begin{document}\nLet  be\n\\end{document}\n'
    const cursor = before.length + body.indexOf(' be')
    view = new EditorView({
      state: cursorState(before + body, cursor, cursor, history()),
    })
    const session = startEquationSession(view, modalInsertion(view))!
    view.dispatch({
      changes: {
        from: before.length,
        insert: '\\usepackage{newtxmath}\n\\usepackage{amsmath}\n',
      },
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
    })
    expect(applyEquation(view, session, '\\text{a} \\in \\mathbb{N}', 'inline'))
      .to.be.true
    const doc = view.state.doc.toString()
    expect(doc.match(/\\usepackage\{amsmath\}/g)?.length).to.equal(1)
    expect(doc).to.not.include('\\usepackage{amssymb}')
  })

  it('follows edits elsewhere and refuses when the expression itself was edited', function () {
    const remote = (from: number, insert: string) =>
      view.dispatch({
        changes: { from, insert },
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      })
    view = new EditorView({ state: cursorState('Area $a$ here', 6) })
    let session = startEquationSession(view)!
    remote(0, 'The ')
    expect(applyEquation(view, session, 'b', 'inline')).to.be.true
    expect(view.state.doc.toString()).to.equal('The Area $b$ here')

    view.dispatch({ selection: { anchor: 10 } }) // inside $b$
    session = startEquationSession(view)!
    expect(session.target.kind).to.equal('container')
    remote(11, 'z')
    expect(applyEquation(view, session, 'c', 'inline')).to.be.false
    expect(view.state.doc.toString()).to.equal('The Area $bz$ here')
    endEquationSession(view, session)
  })

  it('respects read-only access', function () {
    view = new EditorView({
      state: cursorState('a', 1, 1, EditorState.readOnly.of(true)),
    })
    expect(startEquationSession(view)).to.be.null
    view.destroy()

    view = new EditorView({ state: cursorState('a ', 2, 2, editable()) })
    view.dispatch(setEditable(true))
    const session = startEquationSession(view)!
    view.dispatch(setEditable(false))
    expect(applyEquation(view, session, 'x', 'inline')).to.be.false
    expect(view.state.doc.toString()).to.equal('a ')
  })
})

describe('equation editor slash entry', function () {
  let view: EditorView
  const available = (event: Event) => event.preventDefault()
  let detail: any
  const opened = (event: Event) => {
    detail = (event as CustomEvent).detail
  }
  beforeEach(function () {
    detail = undefined
    window.addEventListener('equation-editor:open', opened)
  })
  afterEach(function () {
    window.removeEventListener('equation-editor:available', available)
    window.removeEventListener('equation-editor:open', opened)
    view?.destroy()
    sinon.restore()
  })

  const labels = (state: EditorState) =>
    slashInsert(
      new CompletionContext(state, state.selection.main.head, false)
    )?.options.map(option => option.label)

  function apply(label: string) {
    const to = view.state.selection.main.head
    const result = slashInsert(
      new CompletionContext(view.state, to, false, view)
    )!
    const option = result.options.find(option => option.label === label)!
    if (typeof option.apply !== 'function')
      throw new Error('Expected a command')
    option.apply(view, option, result.from, to)
  }

  it('is offered after Display math only when the equation editor answers', function () {
    expect(labels(cursorState('/'))).not.to.include(t('equation_editor'))
    window.addEventListener('equation-editor:available', available)
    expect(labels(cursorState('/'))?.slice(0, 2)).to.deep.equal([
      t('display_math'),
      t('equation_editor'),
    ])
  })

  it('removes the query, opens the editor and undoes both in one step', function () {
    window.addEventListener('equation-editor:available', available)
    const original = 'before\n/equ\nafter'
    view = new EditorView({
      state: cursorState(original, 11, 11, history({ newGroupDelay: 250 })),
    })
    apply(t('equation_editor'))
    expect(view.state.doc.toString()).to.equal('before\n\nafter')
    expect(detail.insert).to.be.a('function')
    const session = startEquationSession(view, detail.insert)!
    expect(session.target).to.include({ kind: 'new', style: 'display' })
    const clock = sinon.useFakeTimers({
      now: Date.now() + 60000,
      toFake: ['Date'],
    })
    try {
      expect(applyEquation(view, session, 'x^2', 'display')).to.be.true
    } finally {
      clock.restore()
    }
    expect(view.state.doc.toString()).to.equal('before\n\\[x^2\\]\nafter')
    expect(undoDepth(view.state)).to.equal(1)
    undo(view)
    expect(view.state.doc.toString()).to.equal(original)
    redo(view)
    expect(view.state.doc.toString()).to.equal('before\n\\[x^2\\]\nafter')
  })

  it('writes in the right place when somebody else typed while the editor was open', function () {
    window.addEventListener('equation-editor:available', available)
    view = new EditorView({ state: cursorState('/equ', 4, 4, history()) })
    apply(t('equation_editor'))
    const session = startEquationSession(view, detail.insert)!
    view.dispatch({
      changes: { from: 0, insert: 'remote' },
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
    })
    expect(applyEquation(view, session, 'x', 'display')).to.be.true
    expect(view.state.doc.toString()).to.match(/^remote\s*\\\[x\\\]$/)
  })
})

type CursorState = Parameters<typeof isCursorOutside>[0]

describe('EquationEditorModal', function () {
  let field: HTMLElement & { latex: string; setCalls: string[] } & CursorState
  function FakeMathfieldElement() {
    field = Object.assign(document.createElement('div'), {
      latex: '',
      setCalls: [] as string[],
      setValue(value: string) {
        field.latex = value
        field.setCalls.push(value)
      },
      getValue: () => field.latex,
      position: 0,
      lastOffset: 0,
      selection: { ranges: [[0, 0]] } as CursorState['selection'],
    })
    return field
  }

  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  const target = (latex = 'x^2') =>
    findEquationTarget(cursorState(`Area $${latex}$ here`, 6))

  it('keeps the visual field and the LaTeX box in step and inserts the result', async function () {
    sinon
      .stub(loader, 'loadMathLive')
      .resolves({ MathfieldElement: FakeMathfieldElement } as never)
    const onInsert = sinon.stub()
    const screen = render(
      <EquationEditorModal
        target={target()}
        failed={false}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    await waitFor(() =>
      expect(screen.getByTestId('equation-editor-field').firstChild).to.equal(
        field
      )
    )
    expect(field.latex).to.equal('x^2')
    const box = screen.getByLabelText(t('equation_editor_latex'))
    expect((box as HTMLTextAreaElement).value).to.equal('x^2')

    fireEvent.change(box, { target: { value: 'y+1' } })
    expect(field.setCalls.at(-1)).to.equal('y+1')

    field.latex = '\\frac{\\placeholder{}}{2}'
    fireEvent(field, new window.Event('input'))
    expect((box as HTMLTextAreaElement).value).to.equal('\\frac{}{2}')

    fireEvent.click(
      screen.getByRole('radio', { name: new RegExp(`^${t('display')}`) })
    )
    fireEvent.click(screen.getByRole('button', { name: t('insert') }))
    expect(onInsert).to.have.been.calledOnceWith('\\frac{}{2}', 'display')
  })

  it('starts a new field when a key leaves the cursor behind the end of the formula', async function () {
    sinon
      .stub(loader, 'loadMathLive')
      .resolves({ MathfieldElement: FakeMathfieldElement } as never)
    const screen = render(
      <EquationEditorModal
        target={target()}
        failed={false}
        onInsert={() => {}}
        onCancel={() => {}}
      />
    )
    const box = () =>
      screen.getByLabelText(t('equation_editor_latex')) as HTMLTextAreaElement
    await waitFor(() => expect(field?.isConnected).to.be.true)

    // a key that leaves the cursor where it belongs
    Object.assign(field, { latex: 'x', position: 1, lastOffset: 1 })
    field.selection = { ranges: [[1, 1]] }
    fireEvent.keyDown(field, { key: 'x' })
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(box().value).to.equal('x^2')
    const first = field
    const container = screen.getByTestId('equation-editor-field')
    expect([...container.children]).to.deep.equal([first])

    // MathLive fails: no input event, and the old selection stays
    Object.assign(field, { latex: ']r', position: 4, lastOffset: 2 })
    field.selection = { ranges: [[3, 4]] }
    fireEvent.keyDown(field, { key: 'ArrowRight' })
    await waitFor(() => expect(box().value).to.equal(']r'))
    expect(field).to.not.equal(first)
    expect([...container.children]).to.deep.equal([field])
    expect(field.latex).to.equal(']r')

    field.latex = ']r+1'
    fireEvent(field, new window.Event('input'))
    expect(box().value).to.equal(']r+1')
  })

  it('still accepts typed LaTeX when MathLive cannot be loaded', async function () {
    sinon.stub(loader, 'loadMathLive').rejects(new Error('offline'))
    const onInsert = sinon.stub()
    const screen = render(
      <EquationEditorModal
        target={findEquationTarget(cursorState('a\n\nb', 2))}
        failed={false}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    await screen.findByText(t('equation_editor_load_failed'))
    const insert = screen.getByRole('button', { name: t('insert') })
    expect(insert.hasAttribute('disabled')).to.be.true
    fireEvent.change(screen.getByLabelText(t('equation_editor_latex')), {
      target: { value: 'a+b' },
    })
    fireEvent.click(insert)
    expect(onInsert).to.have.been.calledOnceWith('a+b', 'display')
  })

  it('offers no inline/display choice inside an equation environment', async function () {
    sinon
      .stub(loader, 'loadMathLive')
      .resolves({ MathfieldElement: FakeMathfieldElement } as never)
    const screen = render(
      <EquationEditorModal
        target={findEquationTarget(
          cursorState('\\begin{equation}\n  x\n\\end{equation}', 19)
        )}
        failed
        onInsert={() => {}}
        onCancel={() => {}}
      />
    )
    await waitFor(() => expect(field.latex).to.equal('x'))
    expect(screen.queryByRole('radio')).to.be.null
    screen.getByText(
      t('equation_editor_environment_note', { environment: 'equation' })
    )
    screen.getByText(t('equation_editor_not_inserted'))
  })
})
