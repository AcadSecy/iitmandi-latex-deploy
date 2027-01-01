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
import BoxMakerController from '../../frontend/js/components/box-maker-controller'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = '\\documentclass{article}\n\\begin{document}\n@\n\\end{document}\n'

describe('BoxMakerController', function () {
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
            <BoxMakerController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
    if (!trackedWrite) return
    act(() => registry.get('insert-box')!.handler!({}))
    await waitFor(() => screen.getByTestId('box-maker-code'), { timeout: 8000 })
    await waitFor(() =>
      expect(screen.queryByText(t('box_reading'))).to.equal(null)
    )
  }
  const choose = (name: string) =>
    fireEvent.click(
      document.querySelector(`#box-maker-modal input[value="${name}"]`)!
    )
  const insert = () =>
    fireEvent.submit(document.getElementById('box-maker-form')!)
  const text = () => view.state.doc.toString()

  beforeEach(resetMeta)
  afterEach(function () {
    cleanup()
    view?.destroy()
    resetMeta()
  })

  it('wraps the selected text, and one undo takes it all back', async function () {
    const doc = MAIN.replace('@', 'One «whole $x$ line.»')
    await setup(doc)
    choose('theorem')
    fireEvent.change(document.getElementById('box-maker-title')!, {
      target: { value: 'A & B' },
    })
    insert()
    expect(text()).to.equal(
      MAIN.replace(
        '\\begin{document}\n@',
        '\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}\n\\begin{document}\nOne \n\\begin{theorem}[A \\& B]\nwhole $x$ line.\n\\end{theorem}'
      )
    )
    act(() => void undo(view))
    expect(text()).to.equal(doc.replace(/[«»]/g, ''))
  })

  it('writes what was typed, escaped, when nothing is selected', async function () {
    await setup(MAIN.replace('@', '«»'))
    choose('warning-box')
    fireEvent.change(document.getElementById('box-maker-text')!, {
      target: { value: '50% of $x_1$' },
    })
    insert()
    expect(text()).to.contain(
      '\\begin{warningbox}\n50\\% of $x_1$\n\\end{warningbox}'
    )
    expect(text()).to.contain('\\newtcolorbox{warningbox}')
  })

  it('goes by the main file in a chapter', async function () {
    await setup('A chapter.\n«»', {
      'main.tex': MAIN.replace(
        '\\begin{doc',
        '\\newtheorem{thm}{Theorem}\n\\begin{doc'
      ),
    })
    choose('theorem')
    expect(screen.queryByTestId('box-maker-preamble')).to.equal(null)
    screen.getByText(t('box_reused', { name: 'thm' }))
    choose('lemma')
    expect(screen.getByTestId('box-maker-preamble').textContent).to.equal(
      '\\usepackage{amsthm}\n\\newtheorem{lemma}[thm]{Lemma}'
    )
    choose('theorem')
    insert()
    expect(text()).to.equal(
      'A chapter.\n\\begin{thm}\n% write here\n\\end{thm}\n'
    )
  })

  it('leaves a selection alone that can not be wrapped', async function () {
    await setup(MAIN.replace('@', 'a «$x» + y$ b'))
    screen.getByText(new RegExp(t('box_problem_cut')))
    choose('theorem')
    insert()
    expect(text()).to.contain('a $x + y$\n\\begin{theorem}\n% write here')
  })

  it('leaves a figure alone that a coloured box would lose', async function () {
    const figure = '\\begin{figure}[ht]\na\n\\end{figure}'
    await setup(MAIN.replace('@', `«${figure}»`))
    fireEvent.click(screen.getByRole('radio', { name: 'Tip' }))
    screen.getByText(text => text.startsWith(t('box_problem_float')))
    insert()
    expect(view.state.doc.toString())
      .to.contain(figure)
      .and.to.contain('\\begin{tipbox}\n% write here\n\\end{tipbox}')
  })

  it('refuses when somebody else changes the selected text', async function () {
    await setup(MAIN.replace('@', '«Some words.»'))
    const at = text().indexOf('words')
    act(() => view.dispatch({ changes: { from: at, insert: 'more ' } }))
    const before = text()
    insert()
    expect(text()).to.equal(before)
    screen.getByText(t('box_changed'))
  })

  it('follows the selection when somebody types above it', async function () {
    await setup(MAIN.replace('@', '«Some words.»'))
    act(() => view.dispatch({ changes: { from: 0, insert: '% new\n' } }))
    choose('tip-box')
    insert()
    expect(text()).to.match(/^% new\n\\documentclass/)
    expect(text()).to.contain(
      '\\begin{document}\n\\begin{tipbox}\nSome words.\n\\end{tipbox}\n\\end{document}'
    )
  })

  it('never uses a name that was made while the dialog was open', async function () {
    await setup(MAIN.replace('@', '«»'))
    choose('theorem')
    const at = text().indexOf('\\begin{doc')
    act(() =>
      view.dispatch({
        changes: { from: at, insert: '\\newtheorem{theorem}{Theorem}\n' },
      })
    )
    insert()
    expect(text().match(/\\newtheorem/g)).to.have.length(1)
  })

  it('makes a slide around it outside of a slide', async function () {
    await setup(MAIN.replace('article', 'beamer').replace('@', '«»'))
    choose('tip-box')
    screen.getByText(t('box_new_slide'))
    insert()
    expect(text()).to.contain(
      '\\begin{frame}\n\\begin{exampleblock}{Tip}\n% write here\n\\end{exampleblock}\n\\end{frame}'
    )
  })

  it('shows the number as it will look', async function () {
    await setup(
      MAIN.replace(
        '\\begin{doc',
        '\\newtheorem{thm}{Theorem}[section]\n\\begin{doc'
      ).replace('@', '«»')
    )
    for (const kind of ['theorem', 'lemma']) {
      choose(kind)
      expect(screen.getByTestId('box-maker-preview').textContent).to.match(
        /^(?:Theorem|Lemma) 1\.1\. /
      )
    }
  })

  it('refuses a formula with a brace too many', async function () {
    await setup(MAIN.replace('@', '«»'))
    fireEvent.change(document.getElementById('box-maker-title')!, {
      target: { value: '$a}$' },
    })
    screen.getByText(t('box_math_problem'))
    insert()
    expect(text()).to.not.contain('newtheorem')
  })

  it('is not there for readers', async function () {
    await setup(MAIN.replace('@', '«»'), {}, false)
    expect(registry.get('insert-box')).to.equal(undefined)
  })
})
