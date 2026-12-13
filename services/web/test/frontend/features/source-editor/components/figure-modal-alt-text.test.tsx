import { expect } from 'chai'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  LanguageSupport,
  ensureSyntaxTree,
  indentUnit,
  syntaxTree,
} from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'
import {
  act,
  cleanup,
  configure,
  fireEvent,
  getConfig,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import i18n from 'i18next'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  editFigureDataEffect,
  figureModal,
} from '@/features/source-editor/extensions/figure-modal'
import { parseFigureData } from '@/features/source-editor/utils/tree-operations/environments'
import { FigureModal } from '@/features/source-editor/components/figure-modal/figure-modal'
import { FigureModalSource } from '@/features/source-editor/components/figure-modal/figure-modal-context'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { resetMeta } from '../../../helpers/reset-meta'

// New labels come from translation keys; look them up through i18n so the
// tests hold whether or not en.json has the English text yet
const t = (key: string) => i18n.t(key)

function makeView(doc: string) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(doc.length),
    extensions: [
      new LanguageSupport(LaTeXLanguage),
      indentUnit.of('    '),
      figureModal(),
    ],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  return new EditorView({ state })
}

function mount(view: EditorView) {
  return render(
    <PermissionsContext.Provider
      value={{
        read: true,
        write: true,
        admin: false,
        comment: true,
        resolveOwnComments: false,
        resolveAllComments: false,
        trackedWrite: true,
        labelVersion: false,
      }}
    >
      <FileTreeDataContext.Provider
        value={{
          fileTreeData: {
            _id: 'root',
            name: 'rootFolder',
            docs: [],
            folders: [],
            fileRefs: [
              { _id: 'image', name: 'example.png', hash: 'image-hash' },
            ],
          },
          fileCount: 1,
          fileTreeReadOnly: false,
          hasFolders: false,
          selectedEntities: [],
          setSelectedEntities() {},
          dispatchRename() {},
          dispatchMove() {},
          dispatchDelete() {},
          dispatchCreateFolder() {},
          dispatchCreateDoc() {},
          dispatchCreateFile() {},
        }}
      >
        <CodeMirrorViewContext.Provider value={view}>
          <SplitTestProvider>
            <FigureModal />
          </SplitTestProvider>
        </CodeMirrorViewContext.Provider>
      </FileTreeDataContext.Provider>
    </PermissionsContext.Provider>
  )
}

async function insertNewFigure(view: EditorView, altText: string) {
  mount(view)
  act(() => {
    window.dispatchEvent(
      new CustomEvent('figure-modal:open', {
        detail: { source: FigureModalSource.FILE_TREE },
      })
    )
  })
  fireEvent.click(await screen.findByRole('combobox', { name: 'Image file' }))
  fireEvent.click(await screen.findByText('example.png'))
  if (altText) {
    fireEvent.change(screen.getByLabelText(t('figure_alt_text')), {
      target: { value: altText },
    })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Insert figure' }))
}

async function editFigure(view: EditorView) {
  let node: SyntaxNode | null = null
  syntaxTree(view.state).iterate({
    enter(ref) {
      if (!node && ref.type.is('FigureEnvironment')) {
        node = ref.node
      }
    },
  })
  const data = parseFigureData(node!, view.state)
  expect(data).to.exist
  view.dispatch({ effects: editFigureDataEffect.of(data) })
  mount(view)
  act(() => {
    window.dispatchEvent(new CustomEvent('figure-modal:open-modal'))
  })
  return (await screen.findByLabelText(
    t('figure_alt_text')
  )) as HTMLTextAreaElement
}

const figure = (graphics: string) =>
  `\\begin{figure}\n\\centering\n${graphics}\n\\end{figure}`

describe('figure modal alt text field', function () {
  let view: EditorView | undefined
  const addedRangeMethods: ('getClientRects' | 'getBoundingClientRect')[] = []
  let asyncUtilTimeout: number

  before(function () {
    // the first figure modal of a cold run can take over a second to open
    asyncUtilTimeout = getConfig().asyncUtilTimeout
    configure({ asyncUtilTimeout: 5000 })
    // jsdom has no layout; the editor measures text when the modal closes
    const rangePrototype = window.Range.prototype as Partial<Range>
    for (const method of ['getClientRects', 'getBoundingClientRect'] as const) {
      if (!rangePrototype[method]) {
        Object.defineProperty(rangePrototype, method, {
          configurable: true,
          value: () =>
            method === 'getClientRects' ? [] : new DOMRect(0, 0, 0, 0),
        })
        addedRangeMethods.push(method)
      }
    }
  })

  after(function () {
    configure({ asyncUtilTimeout })
    const rangePrototype = window.Range.prototype as Partial<Range>
    for (const method of addedRangeMethods.splice(0)) {
      delete rangePrototype[method]
    }
  })

  beforeEach(function () {
    resetMeta()
  })

  afterEach(function () {
    cleanup()
    view?.destroy()
    view = undefined
  })

  it('inserts a new figure exactly as before when the alt text is empty', async function () {
    view = makeView('')
    await insertNewFigure(view, '')
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        '\\begin{figure}\n    \\centering\n    \\includegraphics[width=0.5\\linewidth]{example.png}\n    \\caption{Enter Caption}\n    \\label{fig:placeholder}\n\\end{figure}'
      )
    )
  })

  it('writes the alt text into a new figure', async function () {
    view = makeView('')
    await insertNewFigure(view, 'A frog, 50% green = ${x} #{y}\n[sic]')
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        '\\begin{figure}\n    \\centering\n    \\includegraphics[width=0.5\\linewidth, alt={A frog, 50\\% green = \\${x} \\#{y} \\lbrack{}sic\\rbrack{}}]{example.png}\n    \\caption{Enter Caption}\n    \\label{fig:placeholder}\n\\end{figure}'
      )
    )
  })

  it('refuses alt text with unbalanced braces', async function () {
    view = makeView('')
    await insertNewFigure(view, 'A {frog')
    const message = t('figure_alt_text_unbalanced_braces')
    await waitFor(() => expect(screen.getAllByText(message)).to.have.length(2))
    expect(view.state.doc.toString()).to.equal('')
    expect(screen.getByRole('dialog')).to.exist
  })

  it('shows and changes the alt text of an existing figure', async function () {
    view = makeView(
      figure(
        '\\includegraphics[width=0.75\\linewidth, alt={Old \\lbrack{}text\\rbrack{}, 50\\%}]{frog.jpg}'
      )
    )
    const field = await editFigure(view)
    expect(field.value).to.equal('Old [text], 50%')
    fireEvent.change(field, { target: { value: 'New text' } })
    fireEvent.click(screen.getByRole('button', { name: t('done') }))
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        figure(
          '\\includegraphics[width=0.75\\linewidth, alt={New text}]{frog.jpg}'
        )
      )
    )
  })

  it('escapes the changed alt text of an existing figure', async function () {
    view = makeView(
      figure('\\includegraphics[width=0.75\\linewidth, alt={A frog}]{frog.jpg}')
    )
    fireEvent.change(await editFigure(view), {
      target: { value: 'A green frog, 50% {happy}' },
    })
    fireEvent.click(screen.getByRole('button', { name: t('done') }))
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        figure(
          '\\includegraphics[width=0.75\\linewidth, alt={A green frog, 50\\% {happy}}]{frog.jpg}'
        )
      )
    )
  })

  it('removes the alt key when the text is cleared', async function () {
    view = makeView(
      figure('\\includegraphics[width=0.75\\linewidth, alt={Old}]{frog.jpg}')
    )
    fireEvent.change(await editFigure(view), { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: t('done') }))
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        figure('\\includegraphics[width=0.75\\linewidth]{frog.jpg}')
      )
    )
  })

  it('removes the brackets when only the alt key was there', async function () {
    view = makeView(figure('\\includegraphics[alt={Old}]{frog.jpg}'))
    fireEvent.change(await editFigure(view), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: t('done') }))
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        figure('\\includegraphics{frog.jpg}')
      )
    )
  })

  it('adds alt text to a figure with other options and keeps them', async function () {
    view = makeView(figure('\\includegraphics[height=2cm,angle=90]{frog.jpg}'))
    fireEvent.change(await editFigure(view), {
      target: { value: 'A frog' },
    })
    fireEvent.click(screen.getByRole('button', { name: t('done') }))
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        figure('\\includegraphics[height=2cm,angle=90, alt={A frog}]{frog.jpg}')
      )
    )
  })

  it('adds alt text to a figure without options', async function () {
    view = makeView(figure('\\includegraphics{frog.jpg}'))
    fireEvent.change(await editFigure(view), {
      target: { value: 'A frog' },
    })
    fireEvent.click(screen.getByRole('button', { name: t('done') }))
    await waitFor(() =>
      expect(view!.state.doc.toString()).to.equal(
        figure('\\includegraphics[alt={A frog}]{frog.jpg}')
      )
    )
  })

  it('leaves figures without alt text unchanged', async function () {
    for (const graphics of [
      '\\includegraphics[width=0.75\\linewidth]{frog.jpg}',
      '\\includegraphics[height=2cm,angle=90]{frog.jpg}',
      '\\includegraphics{frog.jpg}',
    ]) {
      view = makeView(figure(graphics))
      const field = await editFigure(view)
      expect(field.value).to.equal('')
      fireEvent.click(screen.getByRole('button', { name: t('done') }))
      await waitFor(() => expect(screen.queryByRole('dialog')).to.be.null)
      expect(view.state.doc.toString()).to.equal(figure(graphics))
      cleanup()
      view.destroy()
    }
    view = undefined
  })
})
