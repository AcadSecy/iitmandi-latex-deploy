import { expect } from 'chai'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { EditorSelection } from '@codemirror/state'
import { CiteTooltipContent } from '@/features/source-editor/components/command-tooltip/cite-tooltip'
import { commandTooltipState } from '@/features/source-editor/extensions/command-tooltip'
import {
  citationDetailsFromFields,
  citationDetailsFromSource,
  citeKeyAtOffset,
  findBibEntry,
} from '@/features/source-editor/utils/find-bib-entry'
import {
  createView,
  mockSnapshot,
  MockFile,
  renderInTooltipProviders,
} from '../helpers/command-tooltip-providers'

const bib = [
  '@string{lp = {Literate Programming}}',
  '% knuth84 is cited in main.tex',
  '@book{lamport94,',
  '  author = {Lamport, Leslie},',
  '  title = {{A} Document Preparation System},',
  '  date = {1994-01-01},',
  '}',
  '',
  '@article{knuth84, author={Knuth, Donald}, title={Literate Programming}, year={1984}}',
  '',
].join('\n')

const files: MockFile[] = [
  { id: 'main', path: 'main.tex', content: '\\cite{knuth84}\n' },
  { id: 'refs', path: 'refs.bib', content: bib },
  { id: 'more', path: 'more/extra.bib', content: '@misc(extra)\n' },
]

describe('Citation details', function () {
  describe('citeKeyAtOffset', function () {
    it('gives the key under the cursor', function () {
      const text = 'knuth84, missing ,third'
      expect(citeKeyAtOffset(text, 0)).to.equal('knuth84')
      expect(citeKeyAtOffset(text, 7)).to.equal('knuth84')
      expect(citeKeyAtOffset(text, 10)).to.equal('missing')
      expect(citeKeyAtOffset(text, text.length)).to.equal('third')
    })

    it('gives the first key before the argument and the last after it', function () {
      expect(citeKeyAtOffset(' a, b', -5)).to.equal('a')
      expect(citeKeyAtOffset('a, b', 9)).to.equal('b')
    })

    it('gives nothing for an empty key', function () {
      expect(citeKeyAtOffset('a,,b', 2)).to.equal(null)
    })
  })

  describe('findBibEntry', function () {
    it('finds the line and column of the key in a .bib file', function () {
      const location = findBibEntry(mockSnapshot(files), 'knuth84')
      expect(location).to.include({ path: 'refs.bib', line: 9, column: 9 })
      expect(location?.source.startsWith('@article{knuth84,')).to.equal(true)
    })

    it('finds an entry in parentheses with no fields', function () {
      expect(findBibEntry(mockSnapshot(files), 'extra')).to.include({
        path: 'more/extra.bib',
        line: 1,
        column: 6,
      })
    })

    it('does not match a longer key, a comment, a @string or a .tex file', function () {
      const snapshot = mockSnapshot(files)
      expect(findBibEntry(snapshot, 'knuth8')).to.equal(null)
      expect(findBibEntry(snapshot, 'lp')).to.equal(null)
      expect(
        findBibEntry(
          mockSnapshot([{ id: 'x', path: 'x.tex', content: '@misc{x,}' }]),
          'x'
        )
      ).to.equal(null)
    })

    it('skips line comments, @comment blocks, and @entry text inside fields', function () {
      const content = [
        '% @article{k, title={Line Comment}}',
        '@comment{',
        '@article{k, title={Comment Block}}',
        '}',
        '@article{other, abstract={Example @article{k, title={In Field}}}}',
        '@article{k, author={Real, A.}, title={Real Paper}, year={2022}}',
        '',
      ].join('\n')
      const location = findBibEntry(
        mockSnapshot([{ id: 'refs', path: 'refs.bib', content }]),
        'k'
      )
      expect(location).to.include({ path: 'refs.bib', line: 6, column: 9 })
      expect(citationDetailsFromSource(location!.source)).to.deep.equal({
        authors: 'A. Real',
        title: 'Real Paper',
        year: '2022',
      })
    })

    it('finds an entry with an inline header comment and keeps lines starting with @ inside fields', function () {
      const content = [
        '@article{k % header note',
        ',',
        '  author = {Real, A.},',
        '  abstract = {Line 1',
        '@notanentry{x}',
        'Line 3},',
        '  title = {Kept Title},',
        '  year = {2022}',
        '}',
        '',
      ].join('\n')
      const location = findBibEntry(
        mockSnapshot([{ id: 'refs', path: 'refs.bib', content }]),
        'k'
      )
      expect(location).to.include({ path: 'refs.bib', line: 1, column: 9 })
      expect(citationDetailsFromSource(location!.source)).to.deep.equal({
        authors: 'A. Real',
        title: 'Kept Title',
        year: '2022',
      })
    })

    it('finds what the parser does not read', function () {
      const content =
        '@article{a, title="Open quote, year=2020}\n\n' +
        "@book{o'brien, title={First}}\n@book{c, title={Second}}\n"
      const files = mockSnapshot([{ id: 'refs', path: 'refs.bib', content }])
      expect(findBibEntry(files, "o'brien")).to.include({
        path: 'refs.bib',
        line: 3,
        column: 6,
        source: "@book{o'brien, title={First}}",
      })
      expect(findBibEntry(files, 'c')).to.include({ line: 4, column: 6 })
    })

    it('counts lone CR line endings when locating an entry', function () {
      const content =
        '@article{a, title={First}}\r@article{b, title={Second}, year={2020}}\r'
      const location = findBibEntry(
        mockSnapshot([{ id: 'refs', path: 'refs.bib', content }]),
        'b'
      )
      expect(location).to.include({ path: 'refs.bib', line: 2, column: 9 })
    })
  })

  describe('details', function () {
    it('reads the authors, title and year of an entry', function () {
      const { source } = findBibEntry(mockSnapshot(files), 'lamport94')!
      expect(citationDetailsFromSource(source)).to.deep.equal({
        authors: 'Leslie Lamport',
        title: 'A Document Preparation System',
        year: '1994',
      })
    })

    it('reads the fields of the references index', function () {
      expect(
        citationDetailsFromFields({
          author: 'Knuth, Donald and Lamport, Leslie',
          title: 'T',
          year: '1984',
        })
      ).to.deep.equal({
        authors: 'Donald Knuth and Leslie Lamport',
        title: 'T',
        year: '1984',
      })
    })
  })

  describe('<CiteTooltipContent />', function () {
    it('shows the tooltip for \\cite', function () {
      const view = createView('\\cite{knu|th84}')
      expect(commandTooltipState(view.state)?.command).to.equal('Cite')
      view.destroy()
    })

    it('shows the entry and opens the .bib file at it', async function () {
      const view = createView('See \\cite{knu|th84}.')
      const { openDocWithId, snapshot } = renderInTooltipProviders(
        view,
        <CiteTooltipContent />,
        { files, currentDocId: 'main' }
      )

      const button = await screen.findByRole('button', {
        name: /Open entry in refs\.bib/,
      })
      const text = document.body.textContent
      expect(text).to.contain('Knuth')
      expect(text).to.contain('Literate Programming')
      expect(text).to.contain('1984')
      expect(snapshot.refresh.calledOnce).to.equal(true)

      fireEvent.click(button)
      expect(openDocWithId.firstCall.args).to.deep.equal([
        'refs',
        { gotoLine: 9, gotoColumn: 9, selectText: 'knuth84' },
      ])
      view.destroy()
    })

    it('shows the key under the cursor and says when it is not found', async function () {
      const view = createView('\\cite{knu|th84,missing}')
      const { snapshot, searchLocalReferences, update } =
        renderInTooltipProviders(view, <CiteTooltipContent />, {
          files,
          currentDocId: 'main',
        })

      await screen.findByRole('button', { name: /Open entry in refs\.bib/ })
      expect(document.body.textContent).to.contain('Literate Programming')
      expect(snapshot.refresh.callCount).to.equal(1)

      // move the cursor to the other key
      view.dispatch({ selection: EditorSelection.cursor(16) })
      update()

      const status = await screen.findByRole('status')
      await waitFor(() =>
        expect(status.textContent).to.equal(
          'missing not found in any .bib file'
        )
      )
      expect(searchLocalReferences.calledWith('missing')).to.equal(true)
      expect(screen.queryByRole('button')).to.equal(null)
      // a key that is not found is looked for again in a fresh snapshot
      expect(snapshot.refresh.callCount).to.equal(2)
      view.destroy()
    })

    it('uses the references index for an entry outside the .bib docs', async function () {
      const view = createView('\\cite{upl|oaded}')
      renderInTooltipProviders(view, <CiteTooltipContent />, {
        files,
        currentDocId: 'main',
        search: async () => ({
          hits: [
            {
              _source: {
                EntryKey: 'uploaded',
                Fields: {
                  author: 'Rao, Asha',
                  title: 'Uploaded Paper',
                  year: '2020',
                  date: '',
                  journal: '',
                },
              },
            },
          ],
        }),
      })

      await waitFor(() =>
        expect(document.body.textContent).to.contain('Uploaded Paper')
      )
      expect(document.body.textContent).to.contain('Asha Rao')
      expect(document.body.textContent).to.contain('2020')
      // no .bib doc to open
      expect(screen.queryByRole('button')).to.equal(null)
      view.destroy()
    })

    it('opens a Hindi citation and gives its mixed-script details auto direction', async function () {
      const indicBib = [
        '% हिंदी टिप्पणी',
        '@article{संदर्भ2024,',
        '  author = {مؤلف, مجهول},',
        '  title = {مقدمة (1) क्ष\u200dत्र},',
        '  year = {2024},',
        '}',
        '',
      ].join('\n')
      const indicFiles: MockFile[] = [
        {
          id: 'main',
          path: 'main.tex',
          content: 'हिंदी \\cite{संदर्भ2024} اردو\n',
        },
        { id: 'refs', path: 'refs.bib', content: indicBib },
      ]

      const view = createView('हिंदी \\cite{संद|र्भ2024} اردو')
      const { openDocWithId } = renderInTooltipProviders(
        view,
        <CiteTooltipContent />,
        { files: indicFiles, currentDocId: 'main' }
      )

      const button = await screen.findByRole('button', {
        name: /Open entry in refs\.bib/,
      })
      const title = screen.getByText('مقدمة (1) क्ष\u200dत्र')
      const authors = screen.getByText('مجهول مؤلف')

      fireEvent.click(button)
      expect(openDocWithId.firstCall.args).to.deep.equal([
        'refs',
        { gotoLine: 2, gotoColumn: 9, selectText: 'संदर्भ2024' },
      ])
      expect(title.getAttribute('dir')).to.equal('auto')
      expect(authors.getAttribute('dir')).to.equal('auto')
      view.destroy()
    })
  })
})
