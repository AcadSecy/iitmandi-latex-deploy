import { expect } from 'chai'
import {
  CompletionContext,
  acceptCompletion,
  autocompletion,
  completionStatus,
  currentCompletions,
  startCompletion,
} from '@codemirror/autocomplete'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  bibKeyArgumentCompletionSource,
  packageArgumentCompletionSource,
  refArgumentCompletionSource,
} from '@/features/source-editor/languages/latex/complete'
import { customEndCompletions } from '@/features/source-editor/languages/latex/completions/environments'
import {
  Metadata,
  metadataState,
} from '@/features/source-editor/extensions/language'

const waitFor = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const createView = (doc: string, anchor: number) => {
  const metadata = {
    labels: new Set(['fig:one', 'eq:two', 'sec:three']),
    referenceKeys: new Set(['smith2020', 'jones2021', 'lee2022']),
    packageNames: new Set(['amsmath', 'graphicx', 'hyperref']),
    commands: [],
  } as unknown as Metadata
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(anchor),
    extensions: [
      LaTeXLanguage,
      LaTeXLanguage.data.of({ autocomplete: bibKeyArgumentCompletionSource }),
      LaTeXLanguage.data.of({ autocomplete: refArgumentCompletionSource }),
      LaTeXLanguage.data.of({ autocomplete: packageArgumentCompletionSource }),
      metadataState.init(() => metadata),
      autocompletion({
        icons: false,
        defaultKeymap: false,
        interactionDelay: 0,
      }),
    ],
  })
  ensureSyntaxTree(state, doc.length, 5000)
  const view = new EditorView({ state, parent: document.body })
  view.coordsAtPos = () => null
  return view
}

const typeChars = (view: EditorView, text: string) => {
  for (const ch of text) {
    const { from, to } = view.state.selection.main
    view.dispatch(
      view.state.update({
        changes: { from, to, insert: ch },
        selection: EditorSelection.cursor(from + ch.length),
        userEvent: 'input.type',
      })
    )
  }
}

describe('latex completions', function () {
  it('restarts multi-argument completions when typing fast past a comma', async function () {
    const cases: [string, number, string, string, string][] = [
      [
        '\\cite{smith2020,}',
        16,
        'jones2021,l',
        'lee2022',
        '\\cite{smith2020,jones2021,lee2022}',
      ],
      [
        '\\ref{fig:one,}',
        13,
        'eq:two,s',
        'sec:three',
        '\\ref{fig:one,eq:two,sec:three}',
      ],
      [
        '\\usepackage{amsmath,}',
        20,
        'graphicx,hyp',
        'hyperref',
        '\\usepackage{amsmath,graphicx,hyperref}',
      ],
    ]

    for (const [doc, pos, typed, expectedOption, expectedDoc] of cases) {
      const view = createView(doc, pos)
      try {
        startCompletion(view)
        await waitFor(100)
        typeChars(view, typed)
        await waitFor(100)
        expect(completionStatus(view.state)).to.equal('active')
        expect(
          currentCompletions(view.state).map(option => option.label)
        ).to.include(expectedOption)
        acceptCompletion(view)
        expect(view.state.doc.toString()).to.equal(expectedDoc)
      } finally {
        view.destroy()
      }
    }
  })

  it('tracks nested environments and skips commented begins in \\end completions', function () {
    const labelsFor = (doc: string) => {
      const state = EditorState.create({ doc, extensions: [LaTeXLanguage] })
      const context = new CompletionContext(state, doc.length, false)
      return customEndCompletions(context).map(option => option.label)
    }

    expect(
      labelsFor('\\begin{itemize}\n\\begin{itemize}\n\\end{itemize}\n\\end{')
    ).to.deep.equal(['itemize'])
    expect(
      labelsFor(
        '% \\begin{fake}\n50\\% \\begin{real}\n% \\begin{fake2}\n\\end{'
      )
    ).to.deep.equal(['real'])
    expect(
      labelsFor('\\begin{figure}\n\\begin{itemize}\n\\begin{figure}\n\\end{')
    ).to.deep.equal(['itemize', 'figure'])
    expect(
      labelsFor(
        '\\begin{figure}\n\\begin{itemize}\n\\begin{figure}\n\\end{figure}\n\\end{'
      )
    ).to.deep.equal(['figure', 'itemize'])
    expect(labelsFor('\\url{a%b}\\begin{itemize}\n\\end{')).to.deep.equal([
      'itemize',
    ])
    expect(
      labelsFor('\\begin{verbatim}\nprintf("%d"); \\end{verbatim}\n\\end{')
    ).to.deep.equal([])
  })
})
