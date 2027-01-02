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
import ExplainLatexController from '../../frontend/js/components/explain-latex-controller'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = `\\documentclass[12pt]{article}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{graphicx}
\\begin{document}
\\includegraphics[width=0.5\\textwidth]{plot}
\\end{document}
`

describe('ExplainLatexController', function () {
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
            getBinaryFilePathsWithHash: () => [],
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
            <ExplainLatexController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
    act(() => registry.get('explain-latex')!.handler!({}))
    await screen.findByRole('tabpanel', undefined, { timeout: 8000 })
  }
  const text = () => view.state.doc.toString()
  const panel = () => screen.getByRole('tabpanel').textContent ?? ''
  const openPreamble = () =>
    fireEvent.click(
      screen.getByRole('tab', { name: t('explain_latex_preamble') })
    )
  const mark = (at: string, doc = MAIN) => doc.replace(at, `«»${at}`)

  beforeEach(resetMeta)
  afterEach(function () {
    cleanup()
    view?.destroy()
    resetMeta()
  })

  it('explains the command at the cursor with its values', async function () {
    await setup(mark('graphics[width'))
    expect(panel()).to.contain('\\includegraphics')
    expect(panel()).to.contain('Shows a picture.')
    expect(panel()).to.contain(
      'how wide the picture is: 50 percent of the width of the text'
    )
    expect(text()).to.equal(MAIN)
  })

  it('shows what is around the cursor', async function () {
    await setup('\\begin{figure}\n\\caption{A \\textbf{b«»}}\n\\end{figure}')
    expect(panel()).to.contain('Prints its text in bold letters.')
    fireEvent.click(screen.getByRole('button', { name: 'figure' }))
    expect(panel()).to.contain('Holds a picture with its caption.')
  })

  it('lists the commands of a selection', async function () {
    await setup('«\\emph{a} and \\textbf{b}» \\underline{c}')
    screen.getByRole('button', { name: '\\emph' })
    fireEvent.click(screen.getByRole('button', { name: '\\textbf' }))
    expect(panel()).to.contain('Prints its text in bold letters.')
    expect(panel()).to.not.contain('underline')
  })

  it('says when a command is unknown or the project makes it', async function () {
    await setup('\\newcommand{\\me}{I}\n\\«»me')
    expect(panel()).to.contain(
      t('explain_latex_own_command', { file: 'open.tex', line: 1 })
    )
    expect(panel()).to.contain('\\newcommand{\\me}{I}')
    cleanup()
    view.destroy()
    await setup('\\no«»body')
    expect(panel()).to.contain(t('explain_latex_unknown'))
  })

  it('looks up commands and packages', async function () {
    await setup('Te«»xt')
    expect(panel()).to.contain(t('explain_latex_nothing_here'))
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: 'geometry' } })
    fireEvent.click(screen.getAllByText('geometry')[0])
    expect(panel()).to.contain('ctan.org/pkg/geometry')
    fireEvent.click(
      screen.getByRole('button', { name: t('explain_latex_clear') })
    )
    fireEvent.change(box, { target: { value: 'qqqzzz' } })
    screen.getByText(t('explain_latex_not_found'))
  })

  it('goes through the preamble and removes a second line', async function () {
    await setup(mark('Nothing', MAIN + 'Nothing'), { 'main.tex': '' })
    openPreamble()
    expect(panel()).to.contain('letters with a size of 12 points')
    await waitFor(() =>
      expect(panel()).to.contain(
        t('explain_latex_unused', { name: 'booktabs' })
      )
    )
    expect(panel()).to.contain(t('explain_latex_duplicate', { line: 2 }))
    const remove = await screen.findByRole('button', {
      name: t('explain_latex_remove'),
    })
    // somebody types above it in the meantime
    act(() => view.dispatch({ changes: { from: 0, insert: '% x\n' } }))
    fireEvent.click(remove)
    const without = MAIN.replace(
      'booktabs}\n\\usepackage{graphicx}',
      'booktabs}'
    )
    expect(text()).to.equal(`% x\n${without}Nothing`)
    expect(
      screen.queryByRole('button', { name: t('explain_latex_remove') })
    ).to.equal(null)
    act(() => void undo(view))
    expect(text()).to.equal(`% x\n${MAIN}Nothing`)
  })

  it('removes nothing when the line has changed', async function () {
    await setup(mark('\\end{document}'))
    openPreamble()
    const remove = await screen.findByRole('button', {
      name: t('explain_latex_remove'),
    })
    const at = text().lastIndexOf('{graphicx}')
    act(() => view.dispatch({ changes: { from: at, insert: '[draft]' } }))
    const before = text()
    fireEvent.click(remove)
    expect(text()).to.equal(before)
    screen.getByText(t('explain_latex_changed'))
  })

  it('shows the main file to a chapter, and offers no change there', async function () {
    await setup('A \\«»emph{x}', { 'main.tex': MAIN })
    openPreamble()
    await waitFor(() =>
      expect(panel()).to.contain(
        t('explain_latex_main_file', { file: 'main.tex' })
      )
    )
    expect(
      screen.queryByRole('button', { name: t('explain_latex_remove') })
    ).to.equal(null)
  })

  it('lets readers read, and not remove', async function () {
    await setup(mark('\\end{document}'), {}, false)
    openPreamble()
    expect(panel()).to.contain(t('explain_latex_duplicate', { line: 2 }))
    expect(
      screen.queryByRole('button', { name: t('explain_latex_remove') })
    ).to.equal(null)
  })

  it('keeps visitors with a link out of the other files', async function () {
    window.metaAttributesCache.set('ol-isRestrictedTokenMember', true)
    await setup('A \\«»emph{x}', { 'main.tex': MAIN }, false)
    openPreamble()
    expect(panel()).to.contain(t('explain_latex_no_main'))
  })
})
