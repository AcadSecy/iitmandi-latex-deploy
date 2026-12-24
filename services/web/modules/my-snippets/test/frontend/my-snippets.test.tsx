import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import {
  Completion,
  CompletionContext,
  CompletionResult,
  acceptCompletion,
  completionStatus,
  currentCompletions,
  nextSnippetField,
  startCompletion,
} from '@codemirror/autocomplete'
import { EditorSelection, EditorState, Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  LanguageSupport,
  ensureSyntaxTree,
  indentUnit,
} from '@codemirror/language'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { autoComplete } from '@/features/source-editor/extensions/auto-complete'
import slashInsert from '../../../slash-insert/frontend/completions/slash-insert'
import mySnippetsCompletionSource, {
  manager,
} from '../../frontend/js/completions'
import { resetSnippets } from '../../frontend/js/snippet-store'
import {
  insertUserSnippet,
  isCommandName,
  toSnippetTemplate,
} from '../../frontend/js/snippet-template'
import MySnippetsModal from '../../frontend/js/components/my-snippets-modal'

const FIGURE = [
  '\\begin{figure}',
  '\t\\centering',
  '\t\\caption{${1:caption}}',
  '\t\\label{fig:${2:name}}',
  '\\end{figure}',
].join('\n')

const SNIPPETS = [
  { id: 'a1', name: '\\myfig', body: FIGURE },
  { id: 'a2', name: 'Letter closing', body: 'Yours sincerely,\n\nThe Office' },
  {
    id: 'a3',
    name: '\\mytable',
    body: '\\begin{tabular}{${1:ll}}\n\\end{tabular}',
  },
]

function createView(doc: string, extensions: Extension = []) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(doc.length),
    extensions: [
      new LanguageSupport(LaTeXLanguage),
      indentUnit.of('    '),
      extensions,
    ],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  return new EditorView({ state })
}

// what choosing an option from the popup does
const pick = (view: EditorView, option: Completion, from: number) =>
  (option.apply as Exclude<Completion['apply'], string | undefined>)(
    view,
    option,
    from,
    view.state.doc.length
  )

const selected = (view: EditorView) => {
  const { from, to } = view.state.selection.main
  return view.state.sliceDoc(from, to)
}

describe('snippet templates', function () {
  it('keeps tab stops and hides every other brace', function () {
    const template = toSnippetTemplate('\\caption{${1:caption}} \\{x\\} #{y}')
    expect(
      template.replaceAll('\ufdd0', '<').replaceAll('\ufdd1', '>')
    ).to.equal('\\caption<${1:caption}> \\<x\\> #<y>${}')
  })

  it('adds no tab stop to a body without any', function () {
    expect(toSnippetTemplate('Yours sincerely,')).to.equal('Yours sincerely,')
  })

  it('inserts the body as written, with the first tab stop selected', function () {
    const view = createView('')
    insertUserSnippet(view, '\\textbf{${1:word}} and \\{braces\\} and $x$')
    expect(view.state.doc.toString()).to.equal(
      '\\textbf{word} and \\{braces\\} and $x$'
    )
    expect(selected(view)).to.equal('word')
    view.destroy()
  })

  it('selects each tab stop in a line with many braces', function () {
    const view = createView('')
    insertUserSnippet(
      view,
      '\\newcommand{\\x}[1]{\\frac{${1:num}}{${2:den}}}{{}} \\{${3:end}\\}'
    )
    expect(view.state.doc.toString()).to.equal(
      '\\newcommand{\\x}[1]{\\frac{num}{den}}{{}} \\{end\\}'
    )
    expect(selected(view)).to.equal('num')
    nextSnippetField(view)
    expect(selected(view)).to.equal('den')
    nextSnippetField(view)
    expect(selected(view)).to.equal('end')
    view.destroy()
  })

  it('indents the lines of a snippet like the line it goes into', function () {
    const view = createView('    ')
    insertUserSnippet(view, FIGURE)
    expect(view.state.doc.toString().split('\n')).to.deep.equal([
      '    \\begin{figure}',
      '        \\centering',
      '        \\caption{caption}',
      '        \\label{fig:name}',
      '    \\end{figure}',
    ])
    view.destroy()
  })

  it('knows command names', function () {
    expect(isCommandName('\\myfig')).to.equal(true)
    expect(isCommandName('myfig')).to.equal(false)
    expect(isCommandName('\\my fig')).to.equal(false)
  })
})

describe('snippet completions', function () {
  beforeEach(function () {
    resetSnippets(SNIPPETS)
  })
  afterEach(function () {
    resetSnippets()
    manager.open = null
  })

  const complete = (view: EditorView) =>
    mySnippetsCompletionSource(
      new CompletionContext(view.state, view.state.selection.main.head, false)
    ) as CompletionResult | null

  it('offers command snippets while a command is typed', function () {
    const view = createView('Some text \\myf')
    const result = complete(view)!
    expect(result.from).to.equal('Some text '.length)
    expect(result.options.map(option => option.label)).to.deep.equal([
      '\\myfig',
      '\\mytable',
    ])
    view.destroy()
  })

  it('offers nothing in a comment, in verbatim or after \\\\', function () {
    for (const doc of [
      '% \\myf',
      '\\begin{verbatim}\n\\myf',
      'a \\\\myf',
      'no command',
    ]) {
      const view = createView(doc)
      expect(complete(view), doc).to.equal(null)
      view.destroy()
    }
  })

  it('offers nothing when the user has no snippets', function () {
    resetSnippets()
    const view = createView('\\myf')
    expect(complete(view)).to.equal(null)
    view.destroy()
  })

  it('inserts the body for \\myf with the cursor on the caption', async function () {
    const view = createView('', [
      autoComplete({ enabled: true }),
      LaTeXLanguage.data.of({ autocomplete: mySnippetsCompletionSource }),
    ])
    view.dispatch({
      changes: { from: 0, insert: '\\myf' },
      selection: { anchor: 4 },
      userEvent: 'input.type',
    })
    ensureSyntaxTree(view.state, view.state.doc.length, 1000)
    startCompletion(view)
    await waitFor(() => expect(completionStatus(view.state)).to.equal('active'))
    expect(
      currentCompletions(view.state).map(option => option.label)
    ).to.include('\\myfig')
    // the closest match is first
    expect(currentCompletions(view.state)[0].label).to.equal('\\myfig')
    acceptCompletion(view)
    expect(view.state.doc.toString()).to.equal(
      FIGURE.replace(/\t/g, '    ')
        .replace('${1:caption}', 'caption')
        .replace('${2:name}', 'name')
    )
    expect(selected(view)).to.equal('caption')
    nextSnippetField(view)
    expect(selected(view)).to.equal('name')
    nextSnippetField(view)
    expect(view.state.selection.main.head).to.equal(view.state.doc.length)
    view.destroy()
  })

  describe('in the slash menu', function () {
    const slash = (view: EditorView) =>
      slashInsert(
        new CompletionContext(view.state, view.state.selection.main.head, false)
      )!

    it('lists command snippets in a section of their own', function () {
      const view = createView('/')
      const options = slash(view).options.filter(
        option => option.section === 'My snippets'
      )
      expect(options.map(option => option.label)).to.deep.equal([
        '\\myfig',
        '\\mytable',
      ])
      view.destroy()
    })

    it('inserts a snippet in place of the query', function () {
      const view = createView('text\n/myf')
      const result = slash(view)
      const option = result.options.find(option => option.label === '\\myfig')!
      pick(view, option, result.from)
      expect(view.state.doc.toString()).to.match(/^text\n\\begin\{figure\}/)
      expect(selected(view)).to.equal('caption')
      view.destroy()
    })

    it('opens the dialog when it can', function () {
      const view = createView('/my')
      expect(slash(view).options.map(option => option.label)).not.to.include(
        'My snippets…'
      )
      manager.open = sinon.stub()
      const result = slash(view)
      const option = result.options.find(
        option => option.label === 'My snippets…'
      )!
      pick(view, option, result.from)
      expect(view.state.doc.toString()).to.equal('')
      expect((manager.open as sinon.SinonStub).calledOnce).to.equal(true)
      view.destroy()
    })
  })
})

describe('MySnippetsModal', function () {
  const limits = { maxSnippets: 100, maxNameLength: 60, maxBodyLength: 10000 }

  beforeEach(function () {
    resetSnippets()
    fetchMock.removeRoutes().clearHistory()
    fetchMock.get('/user/snippets', { snippets: SNIPPETS.slice(0, 2), limits })
  })
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    resetSnippets()
  })

  it('lists the snippets and inserts one', async function () {
    const onInsert = sinon.stub()
    render(<MySnippetsModal onHide={() => {}} onInsert={onInsert} />)
    const list = await screen.findByRole('list', { name: 'My snippets' })
    expect(within(list).getAllByRole('listitem')).to.have.length(2)
    screen.getByText('2 of 100 snippets')
    fireEvent.click(screen.getByRole('button', { name: 'Insert \\myfig' }))
    expect(onInsert.calledOnceWith(SNIPPETS[0])).to.equal(true)
  })

  it('offers no Insert where the file cannot take a snippet', async function () {
    render(<MySnippetsModal onHide={() => {}} />)
    await screen.findByRole('list', { name: 'My snippets' })
    expect(screen.queryByRole('button', { name: /^Insert/ })).to.equal(null)
  })

  it('saves a new snippet', async function () {
    const saved = { id: 'b1', name: '\\sig', body: 'Regards' }
    fetchMock.post('/user/snippets', { snippet: saved })
    render(<MySnippetsModal onHide={() => {}} />)
    await screen.findByRole('list', { name: 'My snippets' })
    fireEvent.click(screen.getByRole('button', { name: 'New snippet' }))
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: '\\sig' },
    })
    fireEvent.change(screen.getByLabelText('LaTeX'), {
      target: { value: 'Regards' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('\\sig')
    const sent = JSON.parse(
      fetchMock.callHistory.lastCall('/user/snippets')!.options.body as string
    )
    const fields = JSON.parse(
      Buffer.from(sent.payload, 'base64').toString('utf8')
    )
    expect(fields).to.deep.equal({ name: '\\sig', body: 'Regards' })
    screen.getByText('3 of 100 snippets')
  })

  it('says why the server refused a snippet', async function () {
    fetchMock.post('/user/snippets', {
      status: 422,
      body: { error: 'too_many_snippets' },
    })
    render(<MySnippetsModal onHide={() => {}} />)
    await screen.findByRole('list', { name: 'My snippets' })
    fireEvent.click(screen.getByRole('button', { name: 'New snippet' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('LaTeX'), { target: { value: 'y' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText(/You have 100 snippets, the most you can keep/)
  })

  it('edits a snippet', async function () {
    fetchMock.put('/user/snippets/a2', {
      snippet: { id: 'a2', name: 'Closing', body: 'Regards' },
    })
    render(<MySnippetsModal onHide={() => {}} />)
    await screen.findByRole('list', { name: 'My snippets' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Letter closing' }))
    expect(screen.getByLabelText('Name')).to.have.property(
      'value',
      'Letter closing'
    )
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Closing' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Closing')
    expect(screen.queryByText('Letter closing')).to.equal(null)
  })

  it('deletes a snippet after asking', async function () {
    fetchMock.delete('/user/snippets/a1', 204)
    render(<MySnippetsModal onHide={() => {}} />)
    await screen.findByRole('list', { name: 'My snippets' })
    fireEvent.click(screen.getByRole('button', { name: 'Delete \\myfig' }))
    screen.getByText('Delete this snippet?')
    expect(fetchMock.callHistory.called('/user/snippets/a1')).to.equal(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete \\myfig' }))
    await waitFor(() => expect(screen.queryByText('\\myfig')).to.equal(null))
    expect(fetchMock.callHistory.called('/user/snippets/a1')).to.equal(true)
  })

  it('says when there are no snippets yet', async function () {
    fetchMock.removeRoutes()
    fetchMock.get('/user/snippets', { snippets: [], limits })
    render(<MySnippetsModal onHide={() => {}} />)
    await screen.findByText(/You have no snippets yet/)
  })
})
