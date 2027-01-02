import { ComponentProps } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { readPageSize } from '../../../table-fit/frontend/js/page-size'
import ExcelTableDialog, {
  forgetFile,
} from '../../frontend/js/components/excel-table-dialog'
import { makeXlsx, rowsXml } from './make-file'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'
const BOOK = makeXlsx({
  Marks: rowsXml([
    ['Name', 'Physics', 'Maths'],
    ['Asha', 91, 85],
    ['Ravi', 78, 88],
  ]),
  Sheet2: rowsXml([
    ['a', 'b'],
    [1, 2],
  ]),
  Nothing: '<sheetData/>',
})

describe('ExcelTableDialog', function () {
  beforeEach(function () {
    resetMeta()
    forgetFile()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderDialog(
    props: Partial<ComponentProps<typeof ExcelTableDialog>> = {}
  ) {
    const onInsert = sinon.stub()
    const screen = render(
      <ExcelTableDialog
        hasPreamble
        documentText={MAIN}
        page={readPageSize(MAIN)}
        projectFiles={['data/marks.xlsx', 'b.csv']}
        readProjectFile={async () => BOOK}
        onInsert={onInsert}
        onCancel={() => {}}
        {...props}
      />
    )
    const choose = (file: File) =>
      fireEvent.change(screen.getByTestId('excel-table-file'), {
        target: { files: [file] },
      })
    const openProjectFile = async () => {
      fireEvent.change(screen.getByLabelText(t('excel_table_from_project')), {
        target: { value: 'data/marks.xlsx' },
      })
      await screen.findByTestId('excel-table-grid')
    }
    const submit = () => {
      fireEvent.submit(document.getElementById('excel-table-form')!)
      return onInsert.lastCall?.args[0] as string
    }
    return { screen, onInsert, choose, openProjectFile, submit }
  }
  /** jsdom has no arrayBuffer on its files */
  const fileOf = (bytes: Uint8Array, name: string) => {
    const file = new File([], name)
    Object.defineProperty(file, 'size', { value: bytes.length })
    file.arrayBuffer = async () => bytes.slice().buffer as ArrayBuffer
    return file
  }

  it('opens a file from the computer and writes the table', async function () {
    const { screen, choose, submit, onInsert } = renderDialog()
    choose(fileOf(BOOK, 'My marks.xlsx'))
    await screen.findByTestId('excel-table-preview')
    screen.getByText('My marks.xlsx')
    const code = submit()
    expect(code).to.match(/Name & Physics & Maths \\\\\n +\\midrule/)
    expect(code).to.contain('\\caption{Marks}')
    expect(code).to.contain('\\label{tab:data}')
    expect(onInsert.lastCall.args[1].packages).to.deep.equal([
      { name: 'booktabs' },
    ])
  })

  it('takes a file that is dropped', async function () {
    const { screen } = renderDialog()
    fireEvent.drop(screen.getByText(t('excel_table_drop_title')), {
      dataTransfer: { types: ['Files'], files: [fileOf(BOOK, 'a.xlsx')] },
    })
    await screen.findByTestId('excel-table-preview')
  })

  it('takes the chosen cells only', async function () {
    const { screen, openProjectFile, submit } = renderDialog()
    await openProjectFile()
    const field = screen.getByLabelText(t('excel_table_cells'))
    fireEvent.change(field, { target: { value: 'a2:B3' } })
    const code = submit()
    expect(code).to.contain('Asha & 91 \\\\')
    expect(code).to.not.contain('Maths')
    fireEvent.change(field, { target: { value: 'A1:Z99' } })
    expect(field.getAttribute('aria-invalid')).to.equal('true')
    expect(submit()).to.equal(code)
  })

  it('moves over the cells with the keyboard', async function () {
    const { screen, openProjectFile } = renderDialog()
    await openProjectFile()
    const grid = screen.getByTestId('excel-table-grid')
    const cells = () =>
      (screen.getByLabelText(t('excel_table_cells')) as HTMLInputElement).value
    expect(cells()).to.equal('A1:C3')
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    expect(cells()).to.equal('A2')
    fireEvent.keyDown(grid, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(grid, { key: 'ArrowDown', shiftKey: true })
    expect(cells()).to.equal('A2:B3')
    expect(
      document.querySelectorAll('[role=gridcell][aria-selected=true]')
    ).to.have.length(4)
    fireEvent.keyDown(grid, { key: 'a', ctrlKey: true })
    expect(cells()).to.equal('A1:C3')
  })

  it('drags over cells and takes whole rows', async function () {
    const { screen, openProjectFile } = renderDialog()
    await openProjectFile()
    const cells = () =>
      (screen.getByLabelText(t('excel_table_cells')) as HTMLInputElement).value
    const at = (place: string) =>
      document.querySelector(`[data-place="${place}"]`)!
    fireEvent.pointerDown(at('1,1'), { button: 0, pointerType: 'mouse' })
    expect(cells()).to.equal('B2')
    fireEvent.pointerUp(at('1,1'))
    fireEvent.pointerDown(at('2,-1'), { button: 0, pointerType: 'mouse' })
    expect(cells()).to.equal('A3:C3')
    fireEvent.pointerUp(at('2,-1'))
    fireEvent.pointerDown(at('-1,2'), { button: 0, pointerType: 'mouse' })
    expect(cells()).to.equal('C1:C3')
  })

  it('changes the sheet and the look', async function () {
    const { screen, openProjectFile, submit } = renderDialog()
    await openProjectFile()
    fireEvent.click(screen.getByLabelText('Sheet2'))
    await waitFor(() => expect(submit()).to.match(/a & b \\\\/))
    // a name that says nothing is no caption
    expect(submit()).to.not.contain('\\caption')
    fireEvent.change(screen.getByLabelText(t('excel_table_lines')), {
      target: { value: 'all' },
    })
    fireEvent.click(screen.getByLabelText(t('excel_table_long')))
    expect(submit()).to.contain('\\begin{longtable}{|r|r|}')
    fireEvent.click(screen.getByLabelText('Nothing'))
    await screen.findByText(t('excel_table_empty_sheet'))
  })

  it('says why a file can not be read, and keeps the one before', async function () {
    const { screen, choose, openProjectFile } = renderDialog()
    const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])
    choose(fileOf(old, 'a.xls'))
    await screen.findByText(t('excel_table_problem_old'))
    await openProjectFile()
    choose(fileOf(old, 'a.xls'))
    await screen.findByText(t('excel_table_problem_old'))
    screen.getByTestId('excel-table-preview')
  })

  it('has no long tables in slides, and says what a chapter needs', async function () {
    const beamer = MAIN.replace('article', 'beamer')
    const { screen, openProjectFile } = renderDialog({
      hasPreamble: false,
      page: readPageSize(beamer),
    })
    await openProjectFile()
    expect(screen.queryByLabelText(t('excel_table_long'))).to.equal(null)
    await screen.findByText(t('excel_table_no_preamble'))
    screen.getByText('\\usepackage{booktabs}')
  })

  it('keeps the file for the next table', async function () {
    const first = renderDialog()
    await first.openProjectFile()
    first.screen.unmount()
    const second = renderDialog()
    second.screen.getByTestId('excel-table-preview')
  })
})
