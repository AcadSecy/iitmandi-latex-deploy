import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { indentUnit } from '@codemirror/language'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import {
  figureInsertion,
  isTeXFile,
  pastedImageFile,
  pastedImageName,
  timestamp,
} from '../../frontend/js/utils/pasted-image'

const PASTED_AT = new Date(2026, 11, 12, 9, 5, 7)

function clipboard(files: File[], types: string[]) {
  return { files, types } as unknown as DataTransfer
}

const image = (type: string) =>
  new File([new Uint8Array([1, 2])], 'x', { type })

describe('paste-image helpers', function () {
  beforeEach(function () {
    resetMeta()
  })

  describe('pastedImageFile', function () {
    it('returns a pasted png or jpeg image', function () {
      for (const type of ['image/png', 'image/jpeg']) {
        const file = image(type)
        expect(pastedImageFile(clipboard([file], ['Files']))).to.equal(file)
      }
    })

    it('ignores gif and webp, which LaTeX cannot include', function () {
      for (const type of ['image/gif', 'image/webp']) {
        expect(pastedImageFile(clipboard([image(type)], ['Files']))).to.be.null
      }
    })

    it('returns an image copied from a web page with its HTML', function () {
      const file = image('image/png')
      expect(
        pastedImageFile(clipboard([file], ['text/html', 'Files']))
      ).to.equal(file)
    })

    it('ignores text, other files, several files, and text with an image', function () {
      expect(pastedImageFile(null)).to.be.null
      expect(pastedImageFile(clipboard([], ['text/plain']))).to.be.null
      expect(pastedImageFile(clipboard([image('image/svg+xml')], ['Files']))).to
        .be.null
      expect(pastedImageFile(clipboard([image('application/pdf')], ['Files'])))
        .to.be.null
      expect(
        pastedImageFile(
          clipboard([image('image/png'), image('image/png')], ['Files'])
        )
      ).to.be.null
      expect(
        pastedImageFile(
          clipboard([image('image/png')], ['text/plain', 'text/html', 'Files'])
        )
      ).to.be.null
    })
  })

  it('recognises .tex files only', function () {
    expect(isTeXFile('main.tex')).to.be.true
    expect(isTeXFile('chapters/Intro.TEX')).to.be.true
    expect(isTeXFile('refs.bib')).to.be.false
    expect(isTeXFile('style.sty')).to.be.false
    expect(isTeXFile('tex')).to.be.false
    expect(isTeXFile(null)).to.be.false
  })

  describe('pastedImageName', function () {
    it('names the image after the local date and time', function () {
      expect(timestamp(PASTED_AT)).to.equal('20261212-090507')
      expect(pastedImageName(PASTED_AT, 'png', [])).to.equal(
        'pasted-20261212-090507.png'
      )
    })

    it('numbers the name while it is taken, ignoring case', function () {
      expect(
        pastedImageName(PASTED_AT, 'jpg', [
          'pasted-20261212-090507.jpg',
          'PASTED-20261212-090507-2.JPG',
          'pasted-20261212-090507-3.png',
        ])
      ).to.equal('pasted-20261212-090507-3.jpg')
    })
  })

  describe('figureInsertion', function () {
    function insert(doc: string, from: number, to = from) {
      const state = EditorState.create({
        doc,
        extensions: indentUnit.of('    '),
      })
      const { changes, selection } = figureInsertion(
        state,
        from,
        to,
        'pasted-20261212-090507.png'
      )
      const after = state.update({ changes, selection }).state
      return {
        doc: after.doc.toString(),
        cursor: after.selection.main.head,
      }
    }

    const figure = (indent: string) =>
      [
        '\\begin{figure}',
        `${indent}    \\centering`,
        `${indent}    \\includegraphics[width=\\linewidth]{figures/pasted-20261212-090507.png}`,
        `${indent}    \\caption{}`,
        `${indent}    \\label{fig:pasted-20261212-090507}`,
        `${indent}\\end{figure}`,
      ].join('\n')

    it('puts the figure on an empty line, with the cursor in the caption', function () {
      const { doc, cursor } = insert('A\n\nB', 2)
      expect(doc).to.equal(`A\n${figure('')}\nB`)
      expect(doc.slice(cursor - 9, cursor + 1)).to.equal('\\caption{}')
    })

    it('starts new lines in the middle of a line, keeping its indentation', function () {
      const { doc } = insert('  See here: and more', 12)
      expect(doc).to.equal(`  See here: \n  ${figure('  ')}\n  and more`)
    })

    it('replaces the selection', function () {
      const { doc } = insert('A\nold text\nB', 2, 10)
      expect(doc).to.equal(`A\n${figure('')}\nB`)
    })
  })
})
