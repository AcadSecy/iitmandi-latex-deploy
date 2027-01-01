import type { Context, ReactNode } from 'react'
import { expect } from 'chai'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import EquationPictureController from '../../frontend/js/components/equation-picture-controller'
import { setMathJaxLoader } from '../../frontend/js/typeset'

describe('EquationPictureController', function () {
  let view: EditorView
  let registry: Map<string, Command>

  beforeEach(function () {
    resetMeta()
    setMathJaxLoader((() => new Promise(() => {})) as any)
  })
  afterEach(function () {
    cleanup()
    view?.destroy()
    setMathJaxLoader(null)
    resetMeta()
  })

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function setup({ latex = true } = {}) {
    const doc = 'Let $a^2$ be.'
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: 6 },
        extensions: [latex ? LaTeXLanguage : [], EditorState.readOnly.of(true)],
      }),
      parent: document.body,
    })
    ensureSyntaxTree(view.state, doc.length, 1000)
    const contexts: [Context<any>, unknown][] = [
      // a reader
      [PermissionsContext, { read: true, write: false, trackedWrite: false }],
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
            <EquationPictureController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
  }

  it('opens for a reader with the formula at the cursor', async function () {
    setup()
    const before = view.state.doc
    act(() => registry.get('equation-picture')!.handler!({}))
    await waitFor(() =>
      expect(
        (
          document.getElementById(
            'equation-picture-latex'
          ) as HTMLTextAreaElement
        ).value
      ).to.equal('a^2')
    )
    expect(view.state.doc).to.equal(before)
  })

  it('is not there in other files or when it is switched off', function () {
    setup({ latex: false })
    expect(registry.has('equation-picture')).to.equal(false)
    cleanup()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['equation-picture'],
    } as any)
    setup()
    expect(registry.has('equation-picture')).to.equal(false)
  })
})
