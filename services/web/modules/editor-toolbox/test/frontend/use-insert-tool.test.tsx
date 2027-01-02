import type { Context, ReactNode } from 'react'
import { expect } from 'chai'
import { act, render, waitFor } from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { CompletionContext } from '@codemirror/autocomplete'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import slashInsert from '../../../slash-insert/frontend/completions/slash-insert'
import { offerInSlashMenu } from '../../frontend/js/slash-tools'
import { useInsertTool } from '../../frontend/js/use-insert-tool'

const MAIN =
  '\\documentclass{article}\n\\begin{document}\nHello\n\n\\end{document}\n'

function slashLabels(doc = '/') {
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [LaTeXLanguage],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  const result = slashInsert(new CompletionContext(state, doc.length, false))
  return (result?.options ?? []).map(({ label }) => label)
}

describe('useInsertTool', function () {
  let view: EditorView
  let tool: ReturnType<typeof useInsertTool>
  let registry: Map<string, Command>

  function Tool({ avoidBlocks }: { avoidBlocks?: boolean }) {
    tool = useInsertTool({
      tool: 'qr-code',
      command: 'insert-test',
      label: 'insert',
      menuLabel: 'toolbox',
      avoidBlocks,
    })
    registry = useCommandRegistry().registry
    return null
  }

  function setup({
    doc = MAIN,
    cursor = doc.indexOf('Hello') + 'Hello'.length,
    trackedWrite = true,
    layout = 'editor',
    latex = true,
    avoidBlocks = false,
  } = {}) {
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: [history(), latex ? LaTeXLanguage : []],
      }),
      parent: document.body,
    })
    const tree = (write: boolean, layoutView: string): ReactNode => {
      const contexts: [Context<any>, unknown][] = [
        [PermissionsContext, { trackedWrite: write }],
        [LayoutContext, { view: layoutView }],
        [CodeMirrorViewContext, view],
        [CodeMirrorStateContext, view.state],
      ]
      return contexts.reduceRight<ReactNode>(
        (children, [{ Provider }, value]) => (
          <Provider value={value}>{children}</Provider>
        ),
        <Tool avoidBlocks={avoidBlocks} />
      )
    }
    const { rerender, unmount } = render(
      <CommandRegistryProvider>
        {tree(trackedWrite, layout)}
      </CommandRegistryProvider>
    )
    return {
      unmount,
      change: (write: boolean, layoutView: string) =>
        rerender(
          <CommandRegistryProvider>
            {tree(write, layoutView)}
          </CommandRegistryProvider>
        ),
    }
  }
  const show = () => act(() => registry.get('insert-test')!.handler!({}))
  const insert = (...args: Parameters<typeof tool.insert>) =>
    act(() => tool.insert(...args))

  beforeEach(resetMeta)
  afterEach(function () {
    view?.destroy()
    resetMeta()
  })

  it('opens from its command with what the editor holds', function () {
    setup()
    expect(tool.open).to.equal(null)
    view.dispatch({
      selection: {
        anchor: MAIN.indexOf('Hello'),
        head: MAIN.indexOf('Hello') + 5,
      },
    })
    show()
    expect(tool.open).to.deep.equal({ hasPreamble: true, selection: 'Hello' })
    act(() => tool.close())
    expect(tool.open).to.equal(null)
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  const places: [string, string, string][] = [
    ['a comment', 'One % a re|mark\nTwo', 'One % a remark\nBLOCK\nTwo'],
    ['a heading', '\\section{In|tro}\nTwo', '\\section{Intro}\nBLOCK\nTwo'],
    ['inline math', 'So $a|+b$.\nTwo', 'So $a+b$\nBLOCK\n.\nTwo'],
    ['display math', '\\[\n  a|+b\n\\]\nTwo', '\\[\n  a+b\n\\]\nBLOCK\nTwo'],
    ['a percent sign', '50\\% of| it', '50\\% of\nBLOCK\n it'],
    ['open braces', '{\\small|\nTwo}', '{\\small\nBLOCK\nTwo}'],
  ]
  for (const [name, before, after] of places) {
    it(`does not break the text at ${name}`, function () {
      const doc = before.replace('|', '')
      setup({ doc, cursor: before.indexOf('|') })
      ensureSyntaxTree(view.state, doc.length, 1000)
      show()
      insert('BLOCK')
      expect(view.state.doc.toString()).to.equal(after)
    })
  }

  it('knows a chapter file without a preamble', function () {
    setup({ doc: '\\section{One}\n' })
    show()
    expect(tool.open).to.deep.equal({ hasPreamble: false, selection: '' })
  })

  it('inserts the block and its needs as one change that one undo takes back', function () {
    setup()
    show()
    insert('\\qrcode{x}\nend', {
      packages: [{ name: 'qrcode' }],
      tikzLibraries: ['calc'],
    })
    const text = view.state.doc.toString()
    expect(text).to.include('Hello\n\\qrcode{x}\nend\n')
    expect(text).to.include('\\usepackage{qrcode}\n')
    expect(text).to.include('\\usetikzlibrary{calc}\n\\begin{document}')
    expect(view.state.sliceDoc(0, view.state.selection.main.head)).to.match(
      /end$/
    )
    expect(tool.open).to.equal(null)
    undo(view)
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  it('puts the cursor into the text after inserting, not back on the tile', async function () {
    const tile = document.body.appendChild(document.createElement('button'))
    setup()
    show()
    insert('block')
    tile.focus() // as the dialog does when it goes
    await waitFor(() => expect(view.hasFocus).to.equal(true))

    show()
    tile.focus()
    act(() => tool.close()) // nothing was inserted
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(document.activeElement).to.equal(tile)
    tile.remove()
  })

  it('keeps typing after an insertion in its own undo step', function () {
    setup()
    show()
    insert('BLOCK', { packages: [{ name: 'qrcode' }] })
    const inserted = view.state.doc.toString()
    view.dispatch({
      changes: { from: view.state.selection.main.head, insert: 'x' },
      userEvent: 'input.type',
    })
    undo(view)
    expect(view.state.doc.toString()).to.equal(inserted)
    undo(view)
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  it('keeps blocks out of comments and verbatim when requested, and a figure out of a figure', function () {
    const doc =
      '\\documentclass{article}\n\\begin{document}\n% before after\n\\begin{figure}\n\\includegraphics{a}\n\\end{figure}\n\\begin{verbatim}\ncode\n\\end{verbatim}\n\\end{document}\n'
    const framed = '\\begin{figure}\nX\n\\end{figure}'
    const cases: [string, string, string?][] = [
      ['after', '% before after\n\\qrcode{x}\n\\begin{figure}'],
      ['\\includegraphics', '\\begin{figure}\n\\qrcode{x}\n\\includegraphics'],
      [
        '\\includegraphics',
        `\\end{figure}\n${framed}\n\\begin{verbatim}`,
        framed,
      ],
      ['code', '\\end{verbatim}\n\\qrcode{x}\n\\end{document}'],
    ]
    for (const [marker, expected, block = '\\qrcode{x}'] of cases) {
      const { unmount } = setup({
        doc,
        cursor: doc.indexOf(marker),
        avoidBlocks: true,
      })
      show()
      insert(block, { packages: [{ name: 'qrcode' }] })
      expect(view.state.doc.toString()).to.include(expected)
      expect(view.state.doc.toString()).to.include('\\usepackage{qrcode}\n')
      undo(view)
      expect(view.state.doc.toString()).to.equal(doc)
      unmount()
      view.destroy()
    }
  })

  it('inserts into the text as it is now, not as it was when it opened', function () {
    setup()
    show()
    view.dispatch({
      changes: { from: 0, insert: '% a friend typed this\n' },
      userEvent: 'other',
    })
    insert('BLOCK')
    expect(view.state.doc.toString()).to.include('Hello\nBLOCK\n')
  })

  it('keeps an insertion outside a listing even when figures are allowed', function () {
    const doc = MAIN.replace(
      'Hello',
      '\\begin{lstlisting}\nHello\n\\end{lstlisting}'
    )
    setup({ doc, cursor: doc.indexOf('Hello') + 2 })
    show()
    insert('BLOCK')
    expect(view.state.doc.toString()).to.include(
      '\\begin{lstlisting}\nHello\n\\end{lstlisting}\nBLOCK\n'
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
  })

  it('moves out of math if the cursor ends up inside math while the dialog is open', function () {
    setup()
    show()
    const start = view.state.doc.toString().indexOf('Hello')
    view.dispatch({
      changes: [
        { from: start, to: start, insert: '$' },
        { from: start + 5, to: start + 5, insert: '$' },
      ],
      selection: { anchor: start + 3 },
      userEvent: 'other',
    })
    ensureSyntaxTree(view.state, view.state.doc.length, 1000)
    insert('BLOCK')
    expect(view.state.doc.toString()).to.include('$Hello$\nBLOCK\n')
  })

  it('stays before \\end{document} when \\verb or \\lstinline holds a percent sign on that line', function () {
    for (const inline of ['\\verb|%|', '\\lstinline|%|']) {
      const doc = `\\documentclass{article}\n\\begin{document}\n${inline} \\end{document}\n`
      const { unmount } = setup({ doc, cursor: doc.length })
      show()
      insert('BLOCK')
      const text = view.state.doc.toString()
      expect(text.indexOf('BLOCK')).to.be.lessThan(
        text.indexOf('\\end{document}')
      )
      undo(view)
      expect(view.state.doc.toString()).to.equal(doc)
      unmount()
      view.destroy()
    }
  })

  it('does not write into a read-only editor', function () {
    const { unmount } = setup()
    show()
    unmount()
    view.destroy()
    view = new EditorView({
      state: EditorState.create({
        doc: MAIN,
        selection: { anchor: MAIN.indexOf('Hello') },
        extensions: [history(), LaTeXLanguage, EditorState.readOnly.of(true)],
      }),
      parent: document.body,
    })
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
          <Tool />
        )}
      </CommandRegistryProvider>
    )
    expect(registry.has('insert-test')).to.equal(false)
    insert('BLOCK')
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  it('is there only while it can change an open .tex file', function () {
    const { change } = setup()
    expect(registry.has('insert-test')).to.be.true
    show()
    change(false, 'editor')
    expect(registry.has('insert-test')).to.be.false
    expect(tool.open).to.equal(null)
    change(true, 'pdf')
    expect(registry.has('insert-test')).to.be.false
    change(true, 'editor')
    expect(registry.has('insert-test')).to.be.true
    // it does not open again by itself
    expect(tool.open).to.equal(null)
  })

  it('is not there in other files, or when the server switches it off', function () {
    setup({ latex: false }).unmount()
    expect(registry.has('insert-test')).to.be.false
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['qr-code'],
    } as any)
    setup()
    expect(registry.has('insert-test')).to.be.false
  })

  it('is in the "/" menu for as long as it can insert', async function () {
    const { change, unmount } = setup()
    expect(slashLabels()).to.include('Toolbox')
    change(false, 'editor')
    expect(slashLabels()).not.to.include('Toolbox')
    change(true, 'editor')
    expect(slashLabels()).to.include('Toolbox')
    unmount()
    await waitFor(() => expect(slashLabels()).not.to.include('Toolbox'))
  })
})

describe('tools in the "/" menu', function () {
  it('keeps their order when one of them comes again', function () {
    const open = () => {}
    const stopOne = offerInSlashMenu('one', { label: 'Tool one', open })
    const stopTwo = offerInSlashMenu('two', { label: 'Tool two', open })
    const ours = () => slashLabels().filter(label => label.startsWith('Tool'))
    expect(ours()).to.deep.equal(['Tool one', 'Tool two'])
    stopOne()
    expect(ours()).to.deep.equal(['Tool two'])
    const stopOneAgain = offerInSlashMenu('one', { label: 'Tool one', open })
    expect(ours()).to.deep.equal(['Tool one', 'Tool two'])
    // the old stop does not take away the new entry
    stopOne()
    expect(ours()).to.deep.equal(['Tool one', 'Tool two'])
    stopOneAgain()
    stopTwo()
    expect(ours()).to.deep.equal([])
  })
})
