import { expect } from 'chai'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { RefTooltipContent } from '@/features/source-editor/components/command-tooltip/ref-tooltip'
import {
  findLabelInProject,
  findLabelOffset,
} from '@/features/source-editor/utils/find-label-in-project'
import {
  createView,
  mockSnapshot,
  MockFile,
  renderInTooltipProviders,
} from '../helpers/command-tooltip-providers'

const files: MockFile[] = [
  {
    id: 'main',
    path: 'main.tex',
    content:
      '\\documentclass{book}\n\\begin{document}\n\\include{chapters/one}\n\\include{chapters/two}\n\\end{document}\n',
  },
  {
    id: 'one',
    path: 'chapters/one.tex',
    content: '\\chapter{One}\\label{ch:one}\nSee \\ref{fig:x}.\n',
  },
  {
    id: 'two',
    path: 'chapters/two.tex',
    content:
      '\\chapter{Two}\n% fig:x is mentioned here first\n\\begin{figure}\n  \\caption{X}\\label{fig:x}\n\\end{figure}\n',
  },
  {
    id: 'bib',
    path: 'refs.bib',
    content: '@misc{nowhere, note={\\label{nowhere}}}\n',
  },
]

describe('Cross-file labels', function () {
  describe('findLabelOffset', function () {
    it('finds the text of a \\label', function () {
      const content = 'a \\label{fig:x} b'
      expect(findLabelOffset(content, 'fig:x')).to.equal(9)
    })

    it('ignores the label name outside \\label', function () {
      expect(
        findLabelOffset('\\ref{fig:x} % \\label{fig:x}', 'fig:x')
      ).to.equal(null)
      expect(findLabelOffset('\\label{fig:xy}', 'fig:x')).to.equal(null)
    })
  })

  describe('findLabelInProject', function () {
    it('gives the file, line and column of the label', function () {
      expect(findLabelInProject(mockSnapshot(files), 'fig:x')).to.deep.equal({
        path: 'chapters/two.tex',
        line: 4,
        column: 20,
      })
    })

    it('skips the open file and .bib files', function () {
      const snapshot = mockSnapshot(files)
      expect(
        findLabelInProject(snapshot, 'ch:one', 'chapters/one.tex')
      ).to.equal(null)
      expect(findLabelInProject(snapshot, 'nowhere')).to.equal(null)
    })
  })

  describe('<RefTooltipContent />', function () {
    it('selects a label in the open file', async function () {
      const view = createView(
        '\\section{A}\\label{sec:a}\nSee \\ref{sec|:a}.\n'
      )
      const { openDocWithId, snapshot } = renderInTooltipProviders(
        view,
        <RefTooltipContent />,
        { files, currentDocId: 'one' }
      )

      fireEvent.click(await screen.findByRole('button'))

      const { from, to } = view.state.selection.main
      expect(view.state.sliceDoc(from, to)).to.equal('sec:a')
      expect(openDocWithId.called).to.equal(false)
      expect(snapshot.refresh.called).to.equal(false)
      view.destroy()
    })

    it('opens the file that holds the label and selects it', async function () {
      const view = createView(files[1].content.replace('fig:x}', 'fig|:x}'))
      const { openDocWithId, snapshot } = renderInTooltipProviders(
        view,
        <RefTooltipContent />,
        { files, currentDocId: 'one' }
      )

      fireEvent.click(await screen.findByRole('button'))

      await waitFor(() => expect(openDocWithId.calledOnce).to.equal(true))
      expect(snapshot.refresh.calledOnce).to.equal(true)
      expect(openDocWithId.firstCall.args).to.deep.equal([
        'two',
        { gotoLine: 4, gotoColumn: 20, selectText: 'fig:x' },
      ])
      expect(screen.queryByRole('status')).to.equal(null)
      view.destroy()
    })

    it('says so when no file has the label', async function () {
      const view = createView('See \\ref{now|here}.\n')
      const { openDocWithId } = renderInTooltipProviders(
        view,
        <RefTooltipContent />,
        { files, currentDocId: 'one' }
      )

      fireEvent.click(await screen.findByRole('button'))

      const status = await screen.findByRole('status')
      await waitFor(() =>
        expect(status.textContent).to.equal('Label not found in any file')
      )
      expect(openDocWithId.called).to.equal(false)
      expect(view.state.doc.toString()).to.equal('See \\ref{nowhere}.\n')
      view.destroy()
    })

    it('jumps from \\ref with Hindi and Urdu around it in the same file', async function () {
      const view = createView(
        '\\section{परिचय (१)}\\label{sec:क्ष\u200dत्र}\nاردو \\ref{sec:क्ष\u200d|त्र} हिंदी\n'
      )
      const { openDocWithId } = renderInTooltipProviders(
        view,
        <RefTooltipContent />,
        { files, currentDocId: 'one' }
      )

      fireEvent.click(await screen.findByRole('button'))

      const { from, to } = view.state.selection.main
      expect(from).to.equal(view.state.doc.line(1).text.indexOf('sec:'))
      expect(view.state.sliceDoc(from, to)).to.equal('sec:क्ष\u200dत्र')
      expect(openDocWithId.called).to.equal(false)
      view.destroy()
    })

    it('jumps from \\ref with Hindi around it to a label in another file', async function () {
      const label = 'شکل:کتاب\u200cخانه'
      const indicFiles: MockFile[] = [
        {
          id: 'one',
          path: 'one.tex',
          content: `हिंदी \\ref{${label}} ०१२३\n`,
        },
        {
          id: 'two',
          path: 'two.tex',
          content: `اردو 𐐷 \\label{${label}} ٠١٢٣\n`,
        },
      ]
      const expectedCol = 'اردو 𐐷 \\label{'.length
      const view = createView(
        `हिंदी \\ref{${label.slice(0, 4)}|${label.slice(4)}} ०१२३`
      )
      const { openDocWithId } = renderInTooltipProviders(
        view,
        <RefTooltipContent />,
        { files: indicFiles, currentDocId: 'one' }
      )

      fireEvent.click(await screen.findByRole('button'))

      await waitFor(() => expect(openDocWithId.calledOnce).to.equal(true))
      expect(openDocWithId.firstCall.args).to.deep.equal([
        'two',
        { gotoLine: 1, gotoColumn: expectedCol, selectText: label },
      ])
      view.destroy()
    })
  })
})
