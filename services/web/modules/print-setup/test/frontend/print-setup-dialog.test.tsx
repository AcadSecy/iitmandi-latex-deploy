import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { Text } from '@codemirror/state'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import PrintSetupDialog from '../../frontend/js/components/print-setup-dialog'

const t = (key: string) => i18n.t(key as never) as string
const REPORT =
  '\\documentclass{report}\n\\begin{document}\nHi\n\\end{document}\n'

describe('<PrintSetupDialog/>', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function show(doc = REPORT) {
    let result: string | null = null
    const openMain = sinon.stub()
    render(
      <PrintSetupDialog
        text={Text.of(doc.split('\n'))}
        readFiles={async () => ({ path: 'main.tex', read: () => null })}
        openMain={openMain}
        onApply={change => {
          result = change(doc)
        }}
        onCancel={() => {}}
      />
    )
    return { result: () => result, openMain }
  }
  const apply = () =>
    screen.getByRole('button', {
      name: t('print_setup_apply'),
    }) as HTMLButtonElement

  it('has nothing to do at first', function () {
    show()
    screen.getByText(t('print_setup_nothing'))
    expect(apply().disabled).to.equal(true)
  })

  it('makes a bound book with one press, and shows the lines', function () {
    const { result } = show()
    fireEvent.click(
      screen.getByRole('button', { name: t('print_setup_for_book') })
    )
    screen.getByText('\\documentclass[twoside,openright]{report}')
    screen.getByText(t('print_setup_new_margins'))
    expect(screen.getByRole('img').getAttribute('aria-label')).to.include(
      '12 mm'
    )
    fireEvent.click(apply())
    expect(result()).to.include('bindingoffset=12mm')
  })

  it('begins chapters on the right only with two sides', function () {
    show()
    const box = screen.getByLabelText(
      t('print_setup_chapters_right')
    ) as HTMLInputElement
    expect(box.disabled).to.equal(true)
    fireEvent.click(
      screen.getByRole('radio', {
        name: new RegExp(t('print_setup_two_sides')),
      })
    )
    expect(box.disabled).to.equal(false)
  })

  it('switches the proofreading copy on and off', function () {
    const { result } = show()
    const box = screen.getByLabelText(t('print_setup_proof'))
    fireEvent.click(box)
    fireEvent.click(screen.getByLabelText(t('print_setup_proof_spacing')))
    fireEvent.click(apply())
    expect(result()).to.include('\\linenumbers')
    expect(result()).not.to.include('\\doublespacing')
    fireEvent.click(box)
    screen.getByText(t('print_setup_nothing'))
  })

  it('moves the binding with the slider', function () {
    const { result } = show()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '8' } })
    fireEvent.click(apply())
    expect(result()).to.include('bindingoffset=8mm')
  })

  it('says what is missing', function () {
    const { openMain } = show('\\chapter{One}')
    screen.getByText(t('print_setup_not_main_file'))
    fireEvent.click(
      screen.getByRole('button', { name: t('print_setup_open_main') })
    )
    expect(openMain).to.have.been.calledOnce
    cleanup()
    show(REPORT.replace('report', 'beamer'))
    screen.getByText(t('print_setup_own_pages'))
  })
})
