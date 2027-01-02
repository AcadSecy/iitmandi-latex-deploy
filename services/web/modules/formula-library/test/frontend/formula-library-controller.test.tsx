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
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import FormulaLibraryController from '../../frontend/js/components/formula-library-controller'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = '\\documentclass{article}\n\\begin{document}\n@\n\\end{document}\n'

const SEARCH = 'formula-library-search'

describe('FormulaLibraryController', function () {
  let view: EditorView
  let registry: Map<string, Command>

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  /** « and » are the ends of the selection */
  async function setup(
    marked: string,
    texts: Record<string, string> = {},
    trackedWrite = true
  ) {
    const from = marked.indexOf('«')
    const to = marked.indexOf('»') - 1
    view = new EditorView({
      state: EditorState.create({
        doc: marked.replace(/[«»]/g, ''),
        selection: { anchor: from, head: to },
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
    })
    const contexts: [Context<any>, unknown][] = [
      [PermissionsContext, { trackedWrite }],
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
      [FileTreePathContext, { pathInFolder: (id: string) => id }],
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
            <FormulaLibraryController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
    if (!trackedWrite) return
    act(() => registry.get('insert-formula')!.handler!({}))
    await waitFor(
      () => expect(document.getElementById(SEARCH)).to.not.equal(null),
      { timeout: 8000 }
    )
  }
  const choose = async (id: string, words: string, look: string) => {
    fireEvent.change(document.getElementById(SEARCH)!, {
      target: { value: words },
    })
    const card = () => document.querySelector(`[data-formula="${id}"]`)!
    await waitFor(() => expect(card()).to.not.equal(null))
    fireEvent.click(card())
    fireEvent.click(screen.getByLabelText(t(look)))
  }
  const insert = () =>
    fireEvent.submit(document.getElementById('formula-library-form')!)
  const text = () => view.state.doc.toString()

  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    view?.destroy()
    resetMeta()
  })

  it('goes in the text at the cursor, and one undo takes it back', async function () {
    const doc = MAIN.replace('@', 'By«» it follows.')
    await setup(doc)
    await choose('binomial-theorem', 'binomial', 'formula_library_inline')
    insert()
    expect(text()).to.equal(
      MAIN.replace(
        '\\begin{document}\n@',
        '\\usepackage{amsmath}\n\\begin{document}\nBy $(a + b)^n = \\sum_{k=0}^{n} \\binom{n}{k} a^{n-k} b^k$ it follows.'
      )
    )
    act(() => void undo(view))
    expect(text()).to.equal(doc.replace('«»', ''))
  })

  it('leaves a formula at the cursor whole', async function () {
    await setup(MAIN.replace('@', 'So $x +«» y$ holds.'))
    await choose('ohm-law', 'ohm', 'formula_library_inline')
    insert()
    expect(text()).to.match(/So \$x \+ y\$ \$V = IR/)
  })

  it('numbers it with a label that no other file has', async function () {
    await setup(MAIN.replace('@', '«»'), {
      'other.tex': '\\label{eq:ohm-law}',
    })
    await choose('ohm-law', 'ohm', 'formula_library_numbered')
    await waitFor(() =>
      expect(screen.getByTestId('formula-library-code').textContent).to.contain(
        'eq:ohm-law-2'
      )
    )
    insert()
    expect(text()).to.contain('\\begin{equation}\n  \\label{eq:ohm-law-2}')
  })

  it('is not there for readers', async function () {
    await setup(MAIN.replace('@', '«»'), {}, false)
    expect(registry.get('insert-formula')).to.equal(undefined)
  })
})
