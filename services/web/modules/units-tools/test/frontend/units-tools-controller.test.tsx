import type { ComponentType, Context, ReactNode } from 'react'
import { useEffect, useState } from 'react'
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
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import ChemistryToolsController from '../../../chemistry-tools/frontend/js/components/chemistry-tools-controller'
import UnitsToolsController from '../../frontend/js/components/units-tools-controller'

const t = (key: string) => i18n.t(key) as string

describe('inserting units and reactions', function () {
  let view: EditorView
  let registry: Map<string, Command>
  let onUpdate: (state: EditorState) => void

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function Editor({ children }: { children: ReactNode }) {
    const [state, setState] = useState(view.state)
    useEffect(() => {
      onUpdate = setState
    }, [])
    return (
      <CodeMirrorStateContext.Provider value={state}>
        {children}
      </CodeMirrorStateContext.Provider>
    )
  }

  function setup(
    marked: string,
    {
      Controller = UnitsToolsController as ComponentType,
      texts = {} as Record<string, string>,
      trackedWrite = true,
    } = {}
  ) {
    view = new EditorView({
      state: EditorState.create({
        doc: marked.replace('¦', ''),
        selection: { anchor: marked.indexOf('¦') },
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
      dispatchTransactions: transactions => {
        view.update(transactions)
        onUpdate?.(view.state)
      },
    })
    const contexts: [Context<any>, unknown][] = [
      [PermissionsContext, { trackedWrite }],
      [LayoutContext, { view: 'editor' }],
      [
        ProjectContext,
        {
          projectSnapshot: {
            refresh: async () => {},
            getDocPaths: () => Object.keys(texts),
            getDocContents: (path: string) => texts[path],
          },
        },
      ],
      [CodeMirrorViewContext, view],
    ]
    render(
      <CommandRegistryProvider>
        {contexts.reduceRight<ReactNode>(
          (children, [{ Provider }, value]) => (
            <Provider value={value}>{children}</Provider>
          ),
          <Editor>
            <Controller />
            <Registry />
          </Editor>
        )}
      </CommandRegistryProvider>
    )
  }
  const open = (command: string) =>
    act(() => registry.get(command)!.handler!({}))
  const type = async (label: string, value: string) =>
    fireEvent.change(await screen.findByLabelText(t(label)), {
      target: { value },
    })
  const submit = (id: string) =>
    fireEvent.submit(document.getElementById(`${id}-form`)!)
  const text = () => view.state.doc.toString()
  const main = (body: string) =>
    `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`

  beforeEach(resetMeta)
  afterEach(function () {
    cleanup()
    view?.destroy()
    resetMeta()
  })

  it('puts a quantity into the formula at the cursor, with one undo', async function () {
    setup(main('$v = ¦$ is fast.'))
    open('insert-quantity')
    await type('units_quantity', '3e8 m/s')
    submit('units-quantity')
    expect(text()).to.equal(
      main('$v = \\qty{3e8}{\\metre\\per\\second}$ is fast.').replace(
        '\n\\begin',
        '\n\\usepackage{siunitx}\n\\begin'
      )
    )
    undo(view)
    expect(text()).to.equal(main('$v = $ is fast.'))
  })

  it('goes where the cursor is after others have typed', async function () {
    setup(main('One. ¦Two.'))
    open('insert-quantity')
    await type('units_quantity', '5 m')
    act(() =>
      view.dispatch({
        changes: {
          from: text().indexOf('One'),
          insert: 'Zero, written by a friend. ',
        },
      })
    )
    submit('units-quantity')
    expect(text()).to.contain(
      'Zero, written by a friend. One. \\qty{5}{\\metre}Two.'
    )
  })

  it('uses \\SI where the project does', async function () {
    setup('A chapter ¦.', {
      texts: {
        'main.tex': main('').replace(
          '\n\\begin',
          '\n\\usepackage{physics,siunitx}\n\\begin'
        ),
      },
    })
    open('insert-quantity')
    await type('units_quantity', '5 m')
    await waitFor(() =>
      expect(screen.getByTestId('units-code').textContent).to.equal(
        '\\SI{5}{\\metre}'
      )
    )
    submit('units-quantity')
    expect(text()).to.equal('A chapter \\SI{5}{\\metre}.')
  })

  it('opens the uncertainty dialog', async function () {
    setup(main('¦'))
    open('insert-uncertainty')
    await type('units_formula', 'x = 2+3')
    submit('units-uncertainty')
    expect(text()).to.contain('\n$x = \\num{5}$\n')
  })

  it('puts a reaction on lines of its own', async function () {
    setup(main('Rust: ¦'), { Controller: ChemistryToolsController })
    open('insert-reaction')
    await type('chemistry_reaction', '4Fe + 3O2 -> 2Fe2O3')
    submit('reaction')
    expect(text()).to.contain('\\usepackage[version=4]{mhchem}\n\\begin')
    expect(text()).to.contain(
      'Rust: \n\\begin{equation}\n    \\ce{4Fe + 3O2 -> 2Fe2O3}'
    )
    undo(view)
    expect(text()).to.equal(main('Rust: '))
  })

  it('offers nothing to those who can not write', function () {
    setup(main('¦'), { trackedWrite: false })
    expect(registry.get('insert-quantity')).to.equal(undefined)
    expect(registry.get('insert-uncertainty')).to.equal(undefined)
  })
})
