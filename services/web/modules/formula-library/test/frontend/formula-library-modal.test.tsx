import { ComponentProps } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import FormulaLibraryModal from '../../frontend/js/components/formula-library-modal'
import { readFavourites } from '../../frontend/js/favourites'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'

describe('FormulaLibraryModal', function () {
  const Observer = window.IntersectionObserver
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    // nothing is on a screen, so no formula is drawn
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
    } as unknown as typeof IntersectionObserver
  })
  afterEach(function () {
    cleanup()
    window.IntersectionObserver = Observer
    localStorage.clear()
  })

  function open(
    props: Partial<ComponentProps<typeof FormulaLibraryModal>> = {}
  ) {
    const onInsert = sinon.stub()
    render(
      <FormulaLibraryModal
        hasPreamble
        main={MAIN}
        labels={new Set()}
        selection=""
        onInsert={onInsert}
        onCancel={() => {}}
        {...props}
      />
    )
    return onInsert
  }
  // by selector, as roles take seconds in a list of this length
  const box = () =>
    document.getElementById('formula-library-search') as HTMLInputElement
  const choose = async (id: string, words: string) => {
    search(words)
    const card = () => document.querySelector(`[data-formula="${id}"]`)!
    await waitFor(() => expect(card()).to.exist)
    fireEvent.click(card())
  }
  const star = (key: string) =>
    fireEvent.click(screen.getByLabelText(t(key, { name: 'Ohm law' })))
  const search = (value: string) =>
    fireEvent.change(box(), { target: { value } })
  const names = () =>
    [...document.querySelectorAll('.formula-library-name')].map(
      name => name.textContent
    )
  const insert = () =>
    screen.getByText(t('insert')).closest('button') as HTMLButtonElement
  const submit = () =>
    fireEvent.submit(document.getElementById('formula-library-form')!)

  it('finds a formula and inserts it', async function () {
    const onInsert = open()
    expect(insert().disabled).to.equal(true)
    search('bayes')
    await waitFor(() => expect(names()[0]).to.equal('Bayes theorem'))
    await choose('bayes', 'bayes')
    fireEvent.click(screen.getByLabelText(t('formula_library_display')))
    expect(insert().disabled).to.equal(false)
    submit()
    const [code, needs, look] = onInsert.firstCall.args
    expect(look).to.equal('display')
    expect(code).to.match(/^\\\[\n {2}P\(A \\mid B\)/)
    expect(needs).to.deep.equal({})
  })

  it('numbers it, with a label that is free, and explains it', async function () {
    const onInsert = open({ labels: new Set(['eq:bayes']) })
    await choose('bayes', 'bayes')
    fireEvent.click(screen.getByLabelText(t('formula_library_numbered')))
    fireEvent.click(screen.getByLabelText(t('formula_library_explain')))
    const label = screen.getByLabelText(
      t('formula_library_label')
    ) as HTMLInputElement
    expect(label.value).to.equal('eq:bayes-2')
    fireEvent.change(label, { target: { value: 'eq:bayes' } })
    screen.getByText(t('formula_library_label_taken'))
    expect(insert().disabled).to.equal(true)
    fireEvent.change(label, { target: { value: 'my label' } })
    screen.getByText(t('formula_library_label_problem'))
    fireEvent.change(label, { target: { value: 'mine' } })
    submit()
    const [code, needs] = onInsert.firstCall.args
    expect(code).to.contain('\\label{mine}')
    expect(code).to.contain('\\end{equation}\nwhere $P(A)$ is')
    expect(needs.packages[0].name).to.equal('amsmath')
  })

  it('keeps favourites in this browser', async function () {
    open()
    await choose('ohm-law', 'ohm')
    star('formula_library_keep')
    search('')
    expect(readFavourites()).to.deep.equal(['ohm-law'])
    fireEvent.click(
      screen.getByText(t('formula_library_favourites'), {
        selector: '.formula-library-places span',
      })
    )
    await waitFor(() => expect(names()).to.deep.equal(['Ohm law']))
    star('formula_library_forget')
    screen.getByText(t('formula_library_no_favourites'))
  })

  it('survives odd things in the store', function () {
    localStorage.setItem('formula-library-favourites', '{"a":1}')
    expect(readFavourites()).to.deep.equal([])
    localStorage.setItem('formula-library-favourites', '["gone", 3, "bayes"]')
    open()
    expect(readFavourites()).to.deep.equal(['gone', 'bayes'])
  })

  it('starts with the selected words', function () {
    open({ selection: 'Ohm' })
    expect(box().value).to.equal('Ohm')
    expect(names()[0]).to.equal('Ohm law')
  })

  it('says what the main file needs', async function () {
    open({ hasPreamble: false, main: null })
    await choose('binomial-theorem', 'binomial')
    screen.getByText('\\usepackage{amsmath}')
    cleanup()
    open({
      hasPreamble: false,
      main: MAIN.replace('\n', '\n\\usepackage{mathtools}\n'),
    })
    await choose('binomial-theorem', 'binomial')
    expect(screen.queryByText('\\usepackage{amsmath}')).to.equal(null)
  })

  it('goes from the search to the list and through it with the arrows', function () {
    open()
    const field = box()
    field.focus()
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    const cards = document.querySelectorAll('.formula-library-choose')
    expect(document.activeElement).to.equal(cards[0])
    fireEvent.keyDown(cards[0], { key: 'ArrowDown' })
    expect(document.activeElement).to.equal(cards[1])
    fireEvent.keyDown(cards[1], { key: 'ArrowUp' })
    fireEvent.keyDown(cards[0], { key: 'ArrowUp' })
    expect(document.activeElement).to.equal(field)
  })

  it('says when nothing is found', async function () {
    open()
    search('qqqzzz')
    await waitFor(() => screen.getByText(t('formula_library_nothing')))
  })
})
