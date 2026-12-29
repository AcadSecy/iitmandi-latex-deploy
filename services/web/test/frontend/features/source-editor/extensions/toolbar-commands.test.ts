import { expect } from 'chai'
import fs from 'fs'
import path from 'path'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  hasNextSnippetField,
  nextSnippetField,
  autocompletion,
  closeBrackets,
  completionStatus,
  currentCompletions,
} from '@codemirror/autocomplete'
import { LaTeXLanguage } from '../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import {
  openAutocomplete,
  startCompletionOnRequest,
} from '../../../../../frontend/js/features/source-editor/languages/latex/open-autocomplete'
import {
  argumentCompletionSources,
  beginEnvironmentCompletionSource,
  explicitCommandCompletionSource,
  inCommandCompletionSource,
} from '../../../../../frontend/js/features/source-editor/languages/latex/complete'
import { documentCommands } from '../../../../../frontend/js/features/source-editor/languages/latex/document-commands'
import { documentEnvironments } from '../../../../../frontend/js/features/source-editor/languages/latex/document-environments'
import { metadataState } from '../../../../../frontend/js/features/source-editor/extensions/language'
import {
  insertCite,
  insertRef,
  insertTable,
} from '../../../../../frontend/js/features/source-editor/extensions/toolbar/commands'

const allSources = [
  ...argumentCompletionSources,
  inCommandCompletionSource,
  explicitCommandCompletionSource,
  beginEnvironmentCompletionSource,
]

const labReportTex = fs.readFileSync(
  path.resolve(
    __dirname,
    '../../../../../modules/iitmandi-templates/templates/lab-report/main.tex'
  ),
  'utf8'
)

const waitFor = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

describe('toolbar insertRef and insertCite commands', function () {
  let view: EditorView | undefined

  afterEach(function () {
    view?.destroy()
    view = undefined
  })

  const createLatexView = (doc: string, anchor: number) => {
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor },
        extensions: [
          LaTeXLanguage,
          documentCommands,
          documentEnvironments,
          ...allSources.map(source =>
            LaTeXLanguage.data.of({ autocomplete: source })
          ),
          metadataState.init(
            () =>
              ({
                labels: new Set(['eq:cutoff', 'tab:observations']),
                referenceKeys: new Set(['smith2020', 'jones2021']),
                commands: [],
                packageNames: new Set(),
              }) as any
          ),
          autocompletion({
            icons: false,
            defaultKeymap: false,
            interactionDelay: 0,
          }),
          closeBrackets(),
          openAutocomplete(),
        ],
      }),
      parent: document.body,
    })
    return view
  }

  it('opens label completions after insertRef in a short document', async function () {
    const doc = '\\label{eq:cutoff}\nSee '
    const v = createLatexView(doc, doc.length)

    insertRef(v)
    expect(v.state.doc.toString()).to.equal('\\label{eq:cutoff}\nSee \\ref{}')
    expect(v.state.selection.main.anchor).to.equal(doc.length + 5)
    expect(completionStatus(v.state)).to.equal('pending')

    await waitFor(100)
    expect(completionStatus(v.state)).to.equal('active')
    expect(
      currentCompletions(v.state).map(item => item.label)
    ).to.include.members(['eq:cutoff', 'tab:observations'])
  })

  it('opens label completions after insertRef past the initial synchronous parse limit', async function () {
    // lab-report/main.tex is > 3002 bytes, so \end{document} is initially unparsed
    const anchor = labReportTex.indexOf('\\end{document}')
    const v = createLatexView(labReportTex, anchor)

    insertRef(v)
    expect(v.state.doc.sliceString(anchor, anchor + 6)).to.equal('\\ref{}')
    expect(v.state.selection.main.anchor).to.equal(anchor + 5)
    expect(completionStatus(v.state)).to.equal('pending')

    await waitFor(100)
    expect(completionStatus(v.state)).to.equal('active')
    expect(
      currentCompletions(v.state).map(item => item.label)
    ).to.include.members(['eq:cutoff', 'tab:observations'])
  })

  it('opens reference completions after insertCite past the initial synchronous parse limit', async function () {
    const anchor = labReportTex.indexOf('\\end{document}')
    const v = createLatexView(labReportTex, anchor)

    insertCite(v)
    expect(v.state.doc.sliceString(anchor, anchor + 7)).to.equal('\\cite{}')
    expect(v.state.selection.main.anchor).to.equal(anchor + 6)
    expect(completionStatus(v.state)).to.equal('pending')

    await waitFor(100)
    expect(completionStatus(v.state)).to.equal('active')
    expect(
      currentCompletions(v.state).map(item => item.label)
    ).to.include.members(['smith2020', 'jones2021'])
  })

  it('inserts \\ref{} and \\cite{} where a selection ends without changing the text', function () {
    const doc = 'See figure one here'
    const from = doc.indexOf('figure')
    const to = from + 'figure'.length

    for (const [anchor, head] of [
      [from, to],
      [to, from],
    ]) {
      const refView = createLatexView(doc, anchor)
      refView.dispatch({ selection: { anchor, head } })
      insertRef(refView)
      expect(refView.state.doc.toString()).to.equal(
        'See figure\\ref{} one here'
      )
      refView.destroy()

      const citeView = createLatexView(doc, anchor)
      citeView.dispatch({ selection: { anchor, head } })
      insertCite(citeView)
      expect(citeView.state.doc.toString()).to.equal(
        'See figure\\cite{} one here'
      )
      citeView.destroy()
    }
    view = undefined
  })

  it('inserts one tab stop per cell in insertTable', function () {
    const v = createLatexView('', 0)
    insertTable(v, 3, 3)
    const stops = [v.state.selection.main.from]
    while (hasNextSnippetField(v.state) && stops.length < 20) {
      nextSnippetField(v)
      stops.push(v.state.selection.main.from)
    }
    expect(stops).to.have.length(9)
    expect(new Set(stops).size).to.equal(9)

    const v1 = createLatexView('', 0)
    insertTable(v1, 1, 1)
    expect(v1.state.doc.toString()).to.contain(
      '\\begin{tabular}{c}\n    \\\\\n'
    )
    const cellPos = v1.state.selection.main.from
    expect(v1.state.doc.sliceString(cellPos - 4, cellPos + 2)).to.equal(
      '    \\\\'
    )
    expect(hasNextSnippetField(v1.state)).to.equal(false)
    v1.destroy()
  })

  describe('typing a whole command quickly', function () {
    // As the editor does it: a brace gets its partner, which is then typed over
    const typeQuickly = (v: EditorView, text: string) => {
      for (const char of text) {
        const { head } = v.state.selection.main
        const closes =
          char === '}' && v.state.doc.sliceString(head, head + 1) === '}'
        v.dispatch({
          changes: {
            from: head,
            to: closes ? head + 1 : head,
            insert: char === '{' ? '{}' : char,
          },
          selection: { anchor: head + 1 },
          userEvent: 'input.type',
        })
      }
    }
    const labels = (v: EditorView) =>
      currentCompletions(v.state).map(item => item.label)

    for (const command of ['\\cite{smith2020}', '\\begin{center}']) {
      it(`does not offer every command after ${command}`, async function () {
        const v = createLatexView('', 0)
        typeQuickly(v, command)
        expect(v.state.doc.toString()).to.equal(command)

        await waitFor(250)
        expect(labels(v)).not.to.include('\\usepackage{}')
      })
    }

    it('still offers every command there on request', async function () {
      const v = createLatexView('', 0)
      typeQuickly(v, '\\cite{smith2020}')
      await waitFor(250)

      startCompletionOnRequest(v)
      await waitFor(250)
      expect(labels(v)).to.include('\\usepackage{}')
    })

    it('still offers the keys inside the braces', async function () {
      const v = createLatexView('', 0)
      typeQuickly(v, '\\cite{')
      await waitFor(250)
      expect(labels(v)).to.have.members(['smith2020', 'jones2021'])
    })
  })
})
