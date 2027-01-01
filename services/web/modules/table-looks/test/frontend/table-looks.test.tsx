import type { Context, ReactNode } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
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
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import TableLooksController from '../../frontend/js/components/table-looks-controller'
import { inDocument, RESULTS } from './helpers'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

describe('TableLooksController', function () {
  let view: EditorView
  let registry: Map<string, Command>

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function setup(
    marked: string,
    {
      trackedWrite = true,
      main = '',
    }: { trackedWrite?: boolean; main?: string } = {}
  ) {
    view = new EditorView({
      state: EditorState.create({
        doc: marked.replace('¦', ''),
        selection: { anchor: Math.max(0, marked.indexOf('¦')) },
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
            <TableLooksController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
  }
  const open = async () => {
    await act(async () => {
      await registry.get('table-looks')!.handler!({})
    })
    await screen.findByRole('dialog')
  }
  const text = () => view.state.doc.toString()
  const apply = () =>
    fireEvent.click(screen.getByRole('button', { name: t('table_fit_apply') }))

  beforeEach(resetMeta)
  afterEach(function () {
    cleanup()
    view?.destroy()
    sinon.restore()
    resetMeta()
  })
  it('changes the table and the preamble in one step', async function () {
    const doc = inDocument(RESULTS)
    setup(doc)
    await open()
    fireEvent.click(
      screen.getByRole('radio', {
        name: new RegExp(`^${t('table_looks_stripes')}`),
      })
    )
    fireEvent.click(screen.getByRole('radio', { name: t('table_looks_teal') }))
    apply()
    expect(text()).to.contain(
      '\\documentclass{article}\n\\usepackage[table]{xcolor}\n'
    )
    expect(text()).to.contain('\\rowcolors{2}{}{teal!9}')
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
    undo(view)
    expect(text()).to.equal(doc.replace('¦', ''))
  })

  it('has more choices for a look', async function () {
    setup(inDocument(RESULTS))
    await open()
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('table_looks_bold_choice') })
    )
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('table_looks_numbers_choice') })
    )
    fireEvent.change(screen.getByLabelText(t('table_looks_air')), {
      target: { value: '1.3' },
    })
    fireEvent.change(screen.getByLabelText(t('table_looks_caption')), {
      target: { value: 'below' },
    })
    fireEvent.change(screen.getByLabelText('Alloy'), {
      target: { value: 'c' },
    })
    apply()
    expect(text()).to.contain(
      '\\begin{tabular}{>{\\bfseries}c S[table-format=1.2] S[table-format=4.0]}'
    )
    expect(text()).to.contain('\\renewcommand{\\arraystretch}{1.3}')
    expect(text()).to.match(/end\{tabular\}\n {2}\\caption\{Alloys\}/)
  })

  it('draws the rows of the table', async function () {
    setup(inDocument(RESULTS))
    await open()
    const picture = screen.getByTestId('table-looks-picture')
    expect(
      [...picture.querySelectorAll('tr')].map(row =>
        [...row.querySelectorAll('td')].map(cell => cell.textContent)
      )
    ).to.deep.equal([
      ['Alloy', 'Density', 'Strength'],
      ['Al 6061', '2.70', '276'],
      ['Ti-6Al-4V', '4.43', '880'],
      ['Steel', '7.9', '1250'],
    ])
    expect(picture.textContent).to.contain('Alloys')
  })

  it('follows the table, and writes nothing when it was changed', async function () {
    setup(inDocument(RESULTS))
    await open()
    act(() => view.dispatch({ changes: { from: 0, insert: '% a note\n' } }))
    const at = text().indexOf('Density')
    act(() => view.dispatch({ changes: { from: at, insert: 'The ' } }))
    const before = text()
    apply()
    expect(text()).to.equal(before)
    screen.getByText(t('table_fit_changed'))
    fireEvent.click(screen.getByRole('button', { name: t('table_fit_again') }))
    act(() => view.dispatch({ changes: { from: 0, insert: '% another\n' } }))
    apply()
    expect(text()).to.match(/^% another\n% a note\n/)
    expect(text()).to.contain('The Density')
    expect(text()).to.contain('\\toprule')
  })

  it('lists the tables of the file when the cursor is in none', async function () {
    setup(inDocument(`¦Text\n${RESULTS.replace('¦', '')}`))
    await open()
    fireEvent.click(screen.getByRole('button', { name: /Alloys/ }))
    await screen.findByTestId('table-looks-picture')
  })

  it('says what a chapter needs in the main file', async function () {
    setup(RESULTS, {
      main: '\\documentclass{beamer}\n\\begin{document}\n\\end{document}',
    })
    await open()
    fireEvent.click(
      screen.getByRole('radio', {
        name: new RegExp(`^${t('table_looks_modern')}`),
      })
    )
    await screen.findByText('\\PassOptionsToPackage{table}{xcolor}')
    screen.getByText(t('table_fit_main_needs'), { exact: false })
    apply()
    expect(text()).to.match(/^\\begin\{table\}/)
  })

  it('leaves a longtable as it is', async function () {
    setup(inDocument('\\begin{longtable}{l}¦a\\end{longtable}'))
    await open()
    screen.getByText(t('table_looks_other_kind'), { exact: false })
  })

  it('is not offered to readers or when it is switched off', function () {
    setup(inDocument(RESULTS), { trackedWrite: false })
    expect(registry.has('table-looks')).to.equal(false)
    cleanup()
    view.destroy()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['table-looks'],
    } as any)
    setup(inDocument(RESULTS))
    expect(registry.has('table-looks')).to.equal(false)
  })
})
