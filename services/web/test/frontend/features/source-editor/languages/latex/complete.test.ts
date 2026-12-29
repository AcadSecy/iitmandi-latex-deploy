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
  bibliographyArgumentCompletionSource,
  documentClassArgumentCompletionSource,
  getCompletionDetails,
  getCompletionMatches,
  includeGraphicsArgumentCompletionSource,
  inputArgumentCompletionSource,
  packageArgumentCompletionSource,
  refArgumentCompletionSource,
} from '@/features/source-editor/languages/latex/complete'
import { buildPackageCompletions } from '@/features/source-editor/languages/latex/completions/packages'
import { Completions } from '@/features/source-editor/languages/latex/completions/types'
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
      labelsFor(
        '\\begin{itemize}\ntext % \\end{itemize} \\begin{fake}\n50\\% \\begin{real}\n\\end{'
      )
    ).to.deep.equal(['itemize', 'real'])
    expect(
      labelsFor('\\begin{verbatim}\nprintf("%d"); \\end{verbatim}\n\\end{')
    ).to.deep.equal([])
  })

  it('keeps suggestions open after a space in file path arguments', function () {
    const stateFor = (text: string) => {
      const pos = text.indexOf('|')
      const doc = text.replace('|', '')
      const state = EditorState.create({
        doc,
        selection: EditorSelection.cursor(pos),
        extensions: [LaTeXLanguage],
      })
      ensureSyntaxTree(state, doc.length, 5000)
      return { state, pos }
    }

    for (const text of [
      '\\includegraphics{my |}',
      '\\includegraphics{my images/plot |}',
      '\\input{my |}',
      '\\include{my |}',
      '\\subfile{my |}',
      '\\bibliography{my |}',
    ]) {
      const { state, pos } = stateFor(text)
      expect(
        getCompletionMatches(new CompletionContext(state, pos, false)),
        text
      ).to.not.equal(null)
    }

    for (const text of ['\\item |', '\\textbf{hello |}']) {
      const { state, pos } = stateFor(text)
      expect(
        getCompletionMatches(new CompletionContext(state, pos, false)),
        text
      ).to.equal(null)
    }
  })

  it('splits on commas only where several keys are allowed', async function () {
    const fileTreeData = {
      _id: 'root',
      name: 'root',
      docs: [{ _id: 'doc-1', name: 'main.tex' }],
      folders: [
        {
          _id: 'img-folder',
          name: 'my images',
          docs: [],
          folders: [],
          fileRefs: [{ _id: 'f3', name: 'a,b.png', hash: '3' }],
        },
      ],
      fileRefs: [],
    }
    const metadata = {
      labels: new Set<string>(),
      referenceKeys: new Set<string>(),
      packageNames: new Set<string>(),
      commands: [],
      fileTreeData,
    } as unknown as Metadata

    const stateFor = (text: string) => {
      const pos = text.indexOf('|')
      const doc = text.replace('|', '')
      const state = EditorState.create({
        doc,
        selection: EditorSelection.cursor(pos),
        extensions: [LaTeXLanguage, metadataState.init(() => metadata)],
      })
      ensureSyntaxTree(state, doc.length, 5000)
      return { state, pos }
    }

    const commaGraphics = stateFor('\\includegraphics{my images/a,|b.png}')
    const graphicsResult = await includeGraphicsArgumentCompletionSource(
      new CompletionContext(commaGraphics.state, commaGraphics.pos, false)
    )
    expect(graphicsResult?.from).to.equal('\\includegraphics{'.length)

    const commaInput = stateFor('\\input{a,|b}')
    const inputResult = await inputArgumentCompletionSource(
      new CompletionContext(commaInput.state, commaInput.pos, false)
    )
    expect(inputResult?.from).to.equal('\\input{'.length)

    const commaClass = stateFor('\\documentclass{a,|b}')
    const classResult = await documentClassArgumentCompletionSource(
      new CompletionContext(commaClass.state, commaClass.pos, false)
    )
    expect(classResult?.from).to.equal('\\documentclass{'.length)

    const commaBib = stateFor('\\bibliography{refs1, re|}')
    const bibResult = await bibliographyArgumentCompletionSource(
      new CompletionContext(commaBib.state, commaBib.pos, false)
    )
    expect(bibResult?.from).to.equal('\\bibliography{refs1, '.length)
    const bibMatch = getCompletionMatches(
      new CompletionContext(commaBib.state, commaBib.pos, false)
    )
    expect(
      getCompletionDetails(bibMatch!.match!, bibMatch!.matchBefore).existingKeys
    ).to.deep.equal(['refs1'])
  })

  it('replaces the full file name including spaces and commas', async function () {
    const fileTreeData = {
      _id: 'root',
      name: 'root',
      docs: [{ _id: 'doc-1', name: 'main.tex' }],
      folders: [
        {
          _id: 'img-folder',
          name: 'my images',
          docs: [],
          folders: [],
          fileRefs: [
            { _id: 'f1', name: 'plot 1.png', hash: '1' },
            { _id: 'f2', name: 'plot 2.png', hash: '2' },
            { _id: 'f3', name: 'a,b.png', hash: '3' },
          ],
        },
      ],
      fileRefs: [],
    }
    const metadata = {
      labels: new Set<string>(),
      referenceKeys: new Set<string>(),
      packageNames: new Set<string>(),
      commands: [],
      fileTreeData,
    } as unknown as Metadata

    const replaceCases: [string, string, string][] = [
      [
        '\\includegraphics{my| images/plot 1.png}',
        'my images/plot 2.png',
        '\\includegraphics{my images/plot 2.png}',
      ],
      [
        '\\includegraphics{my images/plot |1.png}',
        'my images/plot 2.png',
        '\\includegraphics{my images/plot 2.png}',
      ],
      [
        '\\includegraphics{my images/a,|b.png}',
        'my images/a,b.png',
        '\\includegraphics{my images/a,b.png}',
      ],
      [
        '\\includegraphics{my images/a|,b.png}',
        'my images/a,b.png',
        '\\includegraphics{my images/a,b.png}',
      ],
      // no closing brace: what follows is the author's text
      [
        '\\includegraphics{my| \\textbf{hi}',
        'my images/plot 2.png',
        '\\includegraphics{my images/plot 2.png} \\textbf{hi}',
      ],
      [
        '\\includegraphics{my| and \\includegraphics{other.png}',
        'my images/plot 2.png',
        '\\includegraphics{my images/plot 2.png} and \\includegraphics{other.png}',
      ],
    ]
    for (const [text, pick, expected] of replaceCases) {
      const pos = text.indexOf('|')
      const doc = text.replace('|', '')
      const state = EditorState.create({
        doc,
        selection: EditorSelection.cursor(pos),
        extensions: [
          LaTeXLanguage,
          LaTeXLanguage.data.of({
            autocomplete: includeGraphicsArgumentCompletionSource,
          }),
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
      try {
        startCompletion(view)
        await waitFor(100)
        const option = currentCompletions(view.state).find(
          item => item.label === pick
        )
        expect(option, pick).to.not.equal(undefined)
        const res = await includeGraphicsArgumentCompletionSource(
          new CompletionContext(view.state, pos, true)
        )
        const change = {
          from: res!.from,
          to: pos,
          insert: pick,
        }
        option!.extend!(view.state, change)
        view.dispatch({ changes: change })
        expect(view.state.doc.toString()).to.equal(expected)
      } finally {
        view.destroy()
      }
    }
  })

  it('excludes packages from comma lists and hyphenated names, and ignores commented lines', function () {
    const doc = [
      '\\usepackage{amsmath,graphicx}',
      '\\usepackage[utf8]{tikz-cd, biblatex-apa}',
      '\\usepackage[]{foo-bar}',
      '% \\usepackage{hyperref}',
      '\\\\% \\usepackage{geometry}',
      '50\\% \\usepackage{xcolor}',
      '\\usepackage{',
    ].join('\n')
    const metadata = {
      commands: [],
      packageNames: new Set([
        'amsmath',
        'graphicx',
        'tikz-cd',
        'biblatex-apa',
        'foo-bar',
        'hyperref',
        'geometry',
        'xcolor',
        'booktabs',
      ]),
    } as unknown as Metadata
    const state = EditorState.create({
      doc,
      extensions: [LaTeXLanguage, metadataState.init(() => metadata)],
    })
    const completions: Completions = { commands: [], packages: [] }
    buildPackageCompletions(
      completions,
      new CompletionContext(state, doc.length, false)
    )
    const offered = completions.packages.map(option => option.label)
    expect(offered).to.include.members(['hyperref', 'geometry', 'booktabs'])
    expect(offered).to.not.include.members([
      'amsmath',
      'graphicx',
      'tikz-cd',
      'biblatex-apa',
      'foo-bar',
      'xcolor',
    ])
  })
})
