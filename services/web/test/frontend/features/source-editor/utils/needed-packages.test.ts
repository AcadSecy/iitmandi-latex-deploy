import { expect } from 'chai'
import { snippet } from '@codemirror/autocomplete'
import { history, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  neededPackageChanges,
  neededPackages,
  withNeededPackages,
} from '@/features/source-editor/utils/needed-packages'
import { wrapInHref } from '@/features/source-editor/extensions/toolbar/commands'

const main = (preamble = '', documentClass = 'article') =>
  `\\documentclass{${documentClass}}\n${preamble}\\begin{document}\nText\n\\end{document}\n`

const added = (doc: string, latex: string) => {
  const text = EditorState.create({ doc })
    .update({ changes: neededPackageChanges(doc, latex) })
    .state.doc.toString()
  return text
    .split('\n')
    .filter(line => !doc.split('\n').includes(line))
    .map(line => line.match(/^\\usepackage\{(.*)\}$/)?.[1])
}

describe('needed packages', function () {
  it('finds the packages of commands and environments', function () {
    for (const [latex, packages] of [
      ['x^2 + \\frac{1}{2} \\sum \\alpha', []],
      ['\\text{if} \\dfrac{1}{2}', ['amsmath']],
      ['\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}', ['amsmath']],
      ['\\begin{cases} \\mathbb{Z} \\end{cases}', ['amsmath', 'amssymb']],
      ['a \\leqslant b', ['amssymb']],
      ['\\includegraphics{a}', ['graphicx']],
      ['\\includesvg{a}', ['svg']],
      ['\\href', ['hyperref']],
      ['\\toprule \\multirow{2}{*}{a}', ['booktabs', 'multirow']],
      // a line break in front of a word
      ['a \\\\text', []],
      // tools do not add packages that have several alternatives
      ['\\citep{a}', []],
    ] as [string, string[]][]) {
      expect(neededPackages(latex), latex).to.deep.equal(packages)
    }
  })

  it('loads what is missing in the preamble', function () {
    const latex = '\\text{a} \\mathbb{Z} \\includegraphics{a} \\href'
    expect(added(main(), latex)).to.deep.equal([
      'amsmath',
      'amssymb',
      'graphicx',
      'hyperref',
    ])
    expect(
      added(main('\\usepackage{mathtools,amssymb}\n'), latex)
    ).to.deep.equal(['graphicx', 'hyperref'])
    expect(added(main('% \\usepackage{graphicx}\n'), latex)).to.include(
      'graphicx'
    )
  })

  it('changes nothing in a file without a preamble', function () {
    expect(neededPackageChanges('Text\n', '\\text{a}')).to.deep.equal([])
  })

  it('leaves out what the class loads', function () {
    const latex = '\\text{a} \\mathbb{Z} \\includegraphics{a} \\href'
    expect(added(main('', 'beamer'), latex)).to.deep.equal([])
    expect(added(main('', 'iitmandi-thesis'), latex)).to.deep.equal([])
  })

  it('does not load amssymb where it would stop the compile', function () {
    expect(added(main('', 'acmart'), '\\mathbb{Z}')).to.deep.equal([])
    expect(added(main('', 'own-class'), '\\mathbb{Z}')).to.deep.equal([])
    expect(
      added(main('\\usepackage{newtxmath}\n'), '\\mathbb{Z}')
    ).to.deep.equal([])
  })

  it('does not load hyperref after cleveref', function () {
    expect(added(main('\\usepackage{cleveref}\n'), '\\href')).to.deep.equal([])
  })

  it('goes in and out together with what needs it', function () {
    const doc = main()
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf('Text') },
        extensions: [history()],
      }),
    })

    wrapInHref(view)
    const withPackage = '\\usepackage{hyperref}\n'
    const cursor = view.state.selection.main.head
    expect(view.state.doc.toString()).to.equal(
      main(withPackage).replace('Text', '\\href{}{}Text')
    )
    expect(view.state.sliceDoc(cursor - 6, cursor)).to.equal('\\href{')
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)

    const from = doc.indexOf('Text')
    snippet('\\includegraphics{${1:file}}')(
      {
        state: view.state,
        dispatch: withNeededPackages(view.state, '\\includegraphics', (...tr) =>
          view.dispatch(...(tr as [Transaction]))
        ),
      },
      { label: 'figure' },
      from,
      from
    )
    const { main: selected } = view.state.selection
    expect(view.state.sliceDoc(selected.from, selected.to)).to.equal('file')
    expect(view.state.doc.toString()).to.equal(
      main('\\usepackage{graphicx}\n').replace(
        'Text',
        '\\includegraphics{file}Text'
      )
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
    view.destroy()
  })
})
