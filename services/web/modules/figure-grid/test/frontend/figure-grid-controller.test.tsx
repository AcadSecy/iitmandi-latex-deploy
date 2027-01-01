import type { Context, ReactNode } from 'react'
import { expect } from 'chai'
import i18n from 'i18next'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import FigureGridController from '../../frontend/js/components/figure-grid-controller'

describe('FigureGridController', function () {
  let view: EditorView
  let registry: Map<string, Command>

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  async function setup(marked: string, texts: Record<string, string> = {}) {
    view = new EditorView({
      state: EditorState.create({
        doc: marked.replace('¦', ''),
        selection: { anchor: marked.indexOf('¦') },
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
    })
    const fileTreeData = {
      _id: 'root',
      name: 'rootFolder',
      docs: [],
      folders: [],
      fileRefs: ['one.png', 'two.png'].map(name => ({ _id: name, name })),
    }
    const contexts: [Context<any>, unknown][] = [
      [PermissionsContext, { trackedWrite: true }],
      [LayoutContext, { view: 'editor' }],
      [
        ProjectContext,
        {
          project: { rootDocId: 'main.tex' },
          projectSnapshot: {
            refresh: async () => {},
            getDocPaths: () => Object.keys(texts),
            getDocContents: (path: string) => texts[path],
          },
        },
      ],
      [FileTreeDataContext, { fileTreeData }],
      [
        FileTreePathContext,
        {
          pathInFolder: (id: string) => id,
          previewByPath: (path: string) => ({ url: path, extension: 'png' }),
        },
      ],
      [EditorOpenDocContext, { currentDocumentId: 'open.tex' }],
      [CodeMirrorViewContext, view],
      [CodeMirrorStateContext, view.state],
    ]
    render(
      <CommandRegistryProvider>
        {contexts.reduceRight<ReactNode>(
          (children, [{ Provider }, value]) => (
            <Provider value={value}>{children}</Provider>
          ),
          <>
            <FigureGridController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
    act(() => registry.get('insert-figure-grid')!.handler!({}))
    fireEvent.click(await screen.findByRole('button', { name: /one\.png/ }))
    fireEvent.click(screen.getByRole('button', { name: /two\.png/ }))
  }
  const insert = () =>
    fireEvent.submit(document.getElementById('figure-grid-form')!)
  const text = () => view.state.doc.toString()

  beforeEach(resetMeta)
  afterEach(function () {
    cleanup()
    view?.destroy()
    resetMeta()
  })

  it('puts a figure over both columns after the figure at the cursor', async function () {
    const doc =
      '\\documentclass[twocolumn]{article}\n\\begin{document}\n\\begin{figure}\n¦x\n\\end{figure}\nText\n\\end{document}\n'
    await setup(doc)
    fireEvent.click(
      screen.getByLabelText(i18n.t('figure_grid_across') as string)
    )
    insert()
    expect(text()).to.match(
      /\\usepackage\{graphicx\}\n\\usepackage\{subcaption\}\n\\begin\{document\}\n\\begin\{figure\}\nx\n\\end\{figure\}\n\\begin\{figure\*\}/
    )
    undo(view)
    expect(text()).to.equal(doc.replace('¦', ''))
  })

  it('goes by the main file in a chapter', async function () {
    await setup('A chapter.\n¦', {
      'main.tex':
        '\\documentclass{article}\n\\usepackage{graphicx,subfig}\n\\begin{document}\n\\end{document}',
      'other.tex': '\\label{fig:one} % \\label{fig:two}',
    })
    await waitFor(() =>
      expect(screen.getByTestId('figure-grid-code').textContent).to.contain(
        '\\subfloat[\\label{fig:one-2}]'
      )
    )
    insert()
    expect(text()).to.contain('\\label{fig:two}]')
    expect(text()).not.to.contain('\\usepackage')
  })
})
