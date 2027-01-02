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
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import EquationToolsController from '../../frontend/js/components/equation-tools-controller'
import { setMathJaxLoader } from '../../frontend/js/draw'
import { inDocument, roughWidth, stateOf } from './helpers'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

// Draws nothing, but says how wide a formula is
const mathJax = {
  texReset() {},
  tex2svgPromise: async (latex: string) => {
    const element = document.createElement('div')
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', `${roughWidth(latex) / 10 / 0.442}ex`)
    element.append(svg)
    return element
  },
}

const CHAIN = '\\[ (a+b)^2 = ¦(a+b)(a+b) = a^2 + 2ab + b^2 = c \\]'

describe('EquationToolsController', function () {
  let view: EditorView
  let registry: Map<string, Command>

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function setup(marked: string, { trackedWrite = true, main = '' } = {}) {
    view = new EditorView({
      state: stateOf(marked, [history()]),
      parent: document.body,
    })
    const contexts: [Context<any>, unknown][] = [
      [PermissionsContext, { trackedWrite }],
      [LayoutContext, { view: 'editor' }],
      [
        ProjectContext,
        {
          project: { rootDocId: 'root' },
          projectSnapshot: {
            refresh: async () => {},
            getDocContents: () => main,
          },
        },
      ],
      [FileTreePathContext, { pathInFolder: () => 'main.tex' }],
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
            <EquationToolsController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
  }
  const open = async () => {
    await act(async () => {
      await registry.get('tidy-equation')!.handler!({})
    })
    await screen.findByRole('dialog')
  }
  const text = () => view.state.doc.toString()
  const button = (name: string) =>
    screen.getByRole('button', { name }) as HTMLButtonElement
  const apply = async (name = t('equation_tools_apply')) => {
    await waitFor(() => expect(button(name).disabled).to.equal(false))
    fireEvent.click(button(name))
  }

  beforeEach(function () {
    resetMeta()
    setMathJaxLoader(async () => mathJax as any)
  })
  afterEach(function () {
    cleanup()
    view?.destroy()
    setMathJaxLoader(null)
    resetMeta()
  })

  it('changes the formula and the preamble in one step', async function () {
    const doc = inDocument(CHAIN)
    setup(doc)
    await open()
    await waitFor(() =>
      expect(
        (
          screen.getByRole('radio', {
            name: new RegExp(t('equation_tools_steps')),
          }) as HTMLInputElement
        ).checked
      ).to.equal(true)
    )
    await apply()
    expect(text()).to.contain('\\usepackage{amsmath}\n\\begin{document}')
    expect(text()).to.contain('  (a+b)^2 &= (a+b)(a+b) \\\\\n')
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
    undo(view)
    expect(text()).to.equal(doc.replace('¦', ''))
  })

  it('corrects only the slips that are ticked', async function () {
    setup(inDocument('We have $sin x¦ <= 2*3$.'))
    await open()
    fireEvent.click(screen.getByRole('checkbox', { name: /\\leq/ }))
    await apply()
    expect(text()).to.contain('We have $\\sin x <= 2 \\times 3$.')
  })

  it('gives a formula a number and a label', async function () {
    setup(inDocument('\\label{old}\n\\[ x = 1¦ \\]'))
    await open()
    fireEvent.click(
      screen.getByRole('radio', { name: t('equation_tools_numbered') })
    )
    const label = screen.getByLabelText(t('equation_tools_label'))
    fireEvent.change(label, { target: { value: 'old' } })
    screen.getByText(t('equation_tools_label_used'))
    expect(button(t('equation_tools_apply')).disabled).to.equal(true)
    fireEvent.change(label, { target: { value: 'a}b' } })
    screen.getByText(t('equation_tools_label_signs'))
    fireEvent.change(label, { target: { value: 'eq:new' } })
    await apply()
    expect(text()).to.contain(
      '\\begin{equation}\n  \\label{eq:new}\n  x = 1\n\\end{equation}'
    )
  })

  it('follows the formula, and writes nothing when it was changed', async function () {
    setup(inDocument('$sin x¦$'))
    await open()
    act(() => view.dispatch({ changes: { from: 0, insert: '% a note\n' } }))
    const at = text().indexOf('sin')
    act(() => view.dispatch({ changes: { from: at, insert: 'y ' } }))
    const before = text()
    await apply()
    expect(text()).to.equal(before)
    screen.getByText(t('equation_tools_changed'))
    fireEvent.click(button(t('equation_tools_again')))
    act(() => view.dispatch({ changes: { from: 0, insert: '% another\n' } }))
    await apply()
    expect(text()).to.match(/^% another\n% a note\n/)
    expect(text()).to.contain('$y \\sin x$')
  })

  it('looks through several formulas and the whole file', async function () {
    const doc = inDocument('te¦xt $sin x$ and $a$ and\n$$ cos y $$')
    setup(doc)
    await open()
    screen.getByText(t('equation_tools_none'))
    fireEvent.click(button(t('equation_tools_whole_file')))
    screen.getByText(t('equation_tools_file_found', { number: 2 }))
    screen.getByText(t('equation_tools_of', { number: 1, all: 2, line: 3 }))
    fireEvent.click(button(t('equation_tools_next')))
    screen.getByText(t('equation_tools_of', { number: 2, all: 2, line: 4 }))
    await apply(t('equation_tools_apply_all', { number: 2 }))
    expect(text()).to.contain('$\\sin x$ and $a$ and\n\\[ \\cos y \\]')
    undo(view)
    expect(text()).to.equal(doc.replace('¦', ''))
  })

  it('says when there is nothing to do or the formula is broken', async function () {
    setup(inDocument('\\[ x = 1¦ \\]'))
    await open()
    await screen.findByText(t('equation_tools_fine'))
    expect(button(t('equation_tools_apply')).disabled).to.equal(true)
    cleanup()
    view.destroy()
    setup(inDocument('\\[ \\left( x¦ \\]'))
    await open()
    screen.getByText(t('equation_tools_problem_left_right'))
  })

  it('reads the line of the main file and says which package it needs', async function () {
    setup(CHAIN, {
      main: '\\documentclass[twocolumn]{article}\n\\usepackage[margin=2cm]{geometry}\n\\begin{document}\n\\end{document}',
    })
    await open()
    await screen.findByText(t('table_fit_main_needs'), { exact: false })
    await screen.findByText(/has 8\.\d cm/)
    await apply()
    expect(text()).to.match(/^\\begin\{align\*\}/)
  })

  it('is not offered to readers or when it is switched off', function () {
    setup(inDocument(CHAIN), { trackedWrite: false })
    expect(registry.has('tidy-equation')).to.equal(false)
    cleanup()
    view.destroy()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['equation-tools'],
    } as any)
    setup(inDocument(CHAIN))
    expect(registry.has('tidy-equation')).to.equal(false)
  })
})
