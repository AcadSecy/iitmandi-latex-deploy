import { Context, ReactNode } from 'react'
import { expect } from 'chai'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { LayoutContext } from '@/shared/context/layout-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import MatrixToolsController from '../../frontend/js/components/matrix-tools-controller'

describe('matrix tools in the editor', function () {
  let view: EditorView
  let registry: Map<string, Command>

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function setup(text: string) {
    const doc = text.replace('|', '')
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: text.indexOf('|') },
        extensions: [LaTeXLanguage],
      }),
      parent: document.body,
    })
    ensureSyntaxTree(view.state, doc.length, 1000)
    const contexts: [Context<any>, unknown][] = [
      [PermissionsContext, { trackedWrite: true }],
      [LayoutContext, { view: 'editor' }],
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
            <Registry />
            <MatrixToolsController />
          </>
        )}
      </CommandRegistryProvider>
    )
  }

  async function insertExample(command: string) {
    act(() => registry.get(command)!.handler!({}))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Example' })
    )
    await userEvent.click(screen.getByRole('button', { name: 'Insert' }))
  }

  beforeEach(resetMeta)
  afterEach(function () {
    view?.destroy()
    resetMeta()
  })

  it('puts a truth table after the math at the cursor', async function () {
    setup('So $a|+b$.\n')
    await insertExample('insert-truth-table')
    const text = view.state.doc.toString()
    expect(text).to.match(/^So \$a\+b\$\n\\begin\{/)
    expect(text).to.include('\\begin{tabular}')
  })

  it('puts a matrix below a heading, not in it', async function () {
    setup('\\section{In|tro}\nText\n')
    await insertExample('insert-matrix')
    const text = view.state.doc.toString()
    expect(text).to.match(/^\\section\{Intro\}\n\\\[/)
    expect(text).to.match(/\nText\n$/)
  })
})
