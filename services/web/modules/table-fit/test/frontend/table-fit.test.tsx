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
import TableFitController from '../../frontend/js/components/table-fit-controller'
import { ARTICLE, document as documentOf, NUMBERS, SENTENCES } from './helpers'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

describe('TableFitController', function () {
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
            <TableFitController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
  }
  const open = async () => {
    await act(async () => {
      await registry.get('fit-table')!.handler!({})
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
    const doc = documentOf(SENTENCES)
    setup(doc)
    await open()
    const best = screen.getByRole('radio', { checked: true })
    expect((best as HTMLInputElement).value).to.equal('wrap')
    expect(screen.getByTestId('table-fit-after').textContent).to.contain(
      '\\begin{tabularx}{\\linewidth}'
    )
    apply()
    expect(text()).to.contain('\\usepackage{tabularx}\n\\begin{document}')
    expect(text()).to.contain('\\end{tabularx}')
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
    undo(view)
    expect(text()).to.equal(doc.replace('¦', ''))
  })

  it('shows each way and why some do not work', async function () {
    setup(
      documentOf(
        `\\begin{frame}${SENTENCES}\\end{frame}`,
        '\\documentclass{beamer}'
      )
    )
    await open()
    screen.getByText(t('table_fit_beamer_turn'))
    fireEvent.click(
      screen.getByRole('radio', { name: new RegExp(t('table_fit_turn')) })
    )
    expect(
      (
        screen.getByRole('button', {
          name: t('table_fit_apply'),
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
    fireEvent.click(
      screen.getByRole('radio', { name: new RegExp(t('table_fit_shrink')) })
    )
    expect(screen.getByTestId('table-fit-after').textContent).to.contain(
      '\\resizebox'
    )
  })

  it('lets the student choose the columns', async function () {
    setup(documentOf(SENTENCES))
    await open()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cost' }))
    expect(
      screen.getByTestId('table-fit-after').textContent!.replace(/\s/g, '')
    ).to.contain('>{\\centering\\arraybackslash}X')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cost' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Description' }))
    expect(screen.queryByTestId('table-fit-after')).to.equal(null)
  })

  it('follows the table, and writes nothing when it was changed', async function () {
    setup(documentOf(SENTENCES))
    await open()
    // typing above the table only moves it
    act(() => view.dispatch({ changes: { from: 0, insert: '% a note\n' } }))
    const at = text().indexOf('Cost')
    act(() => view.dispatch({ changes: { from: at, insert: 'The ' } }))
    const before = text()
    apply()
    expect(text()).to.equal(before)
    screen.getByText(t('table_fit_changed'))
    fireEvent.click(screen.getByRole('button', { name: t('table_fit_again') }))
    await screen.findByRole('checkbox', { name: 'The Cost' })
    act(() => view.dispatch({ changes: { from: 0, insert: '% another\n' } }))
    apply()
    expect(text()).to.match(/^% another\n% a note\n/)
    expect(text()).to.contain('\\begin{tabularx}{\\linewidth}{|l|')
  })

  it('lists the tables of the file when the cursor is in none', async function () {
    setup(documentOf(`¦Text\n${NUMBERS.replace('¦', '')}`))
    await open()
    screen.getByText(t('table_fit_none'))
    fireEvent.click(screen.getByRole('button', { name: /Alloys/ }))
    await screen.findByRole('radio', { checked: true })
    expect(view.state.selection.main.head).to.equal(
      text().indexOf('\\begin{tabular}')
    )
  })

  it('says when there are no tables, and when one is fitted already', async function () {
    setup(documentOf('¦Text'))
    await open()
    screen.getByText(t('table_fit_no_tables'))
    cleanup()
    view.destroy()
    setup(documentOf('\\begin{longtable}{l}¦a\\end{longtable}'))
    await open()
    screen.getByText(new RegExp('already fitted'))
  })

  it('reads the page and the packages from the main file of a chapter', async function () {
    setup(SENTENCES, {
      main: `${ARTICLE}\n\\usepackage[margin=2cm]{geometry}\n\\begin{document}\n\\end{document}`,
    })
    await open()
    await screen.findByText(/the line has only 17 cm|the line has 17 cm/)
    fireEvent.click(
      screen.getByRole('radio', { name: new RegExp(t('table_fit_wrap')) })
    )
    screen.getByText(t('table_fit_main_needs'), { exact: false })
    apply()
    expect(text()).not.to.contain('\\usepackage')
    expect(text()).to.contain('\\end{tabularx}')
  })

  it('is not offered to readers or when it is switched off', function () {
    setup(documentOf(SENTENCES), { trackedWrite: false })
    expect(registry.has('fit-table')).to.equal(false)
    cleanup()
    view.destroy()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['table-fit'],
    } as any)
    setup(documentOf(SENTENCES))
    expect(registry.has('fit-table')).to.equal(false)
  })

  it('writes nothing when a remote edit wraps or comments out the table edge', async function () {
    const bare = `\\begin{ta¦bular}{ll}\na & ${'word '.repeat(30)}\\\\\nc & d\n\\end{tabular}`
    setup(documentOf(bare))
    await open()
    const from = text().indexOf('\\begin{tabular}')
    const to = text().indexOf('\\end{tabular}') + '\\end{tabular}'.length
    act(() =>
      view.dispatch({
        changes: [
          { from, to: from, insert: '\\resizebox{\\linewidth}{!}{' },
          { from: to, to, insert: '}' },
        ],
      })
    )
    const wrapped = text()
    apply()
    expect(text()).to.equal(wrapped)
    screen.getByText(t('table_fit_changed'))

    cleanup()
    view.destroy()
    setup(documentOf(bare))
    await open()
    const start = text().indexOf('\\begin{tabular}')
    act(() => view.dispatch({ changes: { from: start, insert: '% ' } }))
    const commented = text()
    apply()
    expect(text()).to.equal(commented)
  })
})
