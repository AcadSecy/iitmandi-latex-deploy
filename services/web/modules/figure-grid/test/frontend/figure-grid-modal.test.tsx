import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import type { Folder } from '../../../../types/folder'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import FigureGridModal, {
  FigureGridModalProps,
} from '../../frontend/js/components/figure-grid-modal'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN =
  '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\label{fig:one}\n\\end{document}\n'

describe('FigureGridModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal(
    names: string[],
    props: Partial<FigureGridModalProps> = {}
  ) {
    const onInsert = sinon.stub()
    const files = {
      _id: 'root',
      name: 'rootFolder',
      docs: [],
      folders: [],
      fileRefs: names.map(name => ({ _id: name, name, hash: name })),
    } as unknown as Folder
    const screen = render(
      <FigureGridModal
        files={files}
        previewByPath={path => ({ url: `/blob/${path}`, extension: 'png' })}
        mainPath="main.tex"
        main={MAIN}
        hasPreamble
        otherTexts={['\\label{fig:two}']}
        editor={{ text: () => MAIN, before: () => MAIN }}
        selection=""
        onInsert={onInsert}
        onCancel={() => {}}
        {...props}
      />
    )
    const pick = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
    const insert = () =>
      screen.queryByRole('button', { name: t('insert') }) as HTMLButtonElement
    const code = () => screen.getByTestId('figure-grid-code').textContent!
    return { screen, onInsert, pick, insert, code }
  }

  it('says how to upload pictures when there are none', function () {
    const { screen, insert } = renderModal(['notes.csv', 'a.svg'])
    screen.getByText(t('figure_grid_empty'))
    screen.getByText(t('figure_grid_empty_upload'))
    screen.getByText(/a\.svg/)
    expect(insert()).to.equal(null)
  })

  it('says it too when the project only has the logo', function () {
    const { screen } = renderModal(['iitmandi-logo.jpg'])
    screen.getByText(t('figure_grid_few'))
    screen.getByText(t('figure_grid_empty_upload'))
  })

  it('inserts the chosen pictures with their captions', function () {
    const { screen, onInsert, pick, insert, code } = renderModal([
      'one.png',
      'two.png',
      'three.png',
    ])
    expect(insert().disabled).to.equal(true)
    pick('two.png')
    screen.getByText(t('figure_grid_one_more'))
    pick('one.png')
    expect(insert().disabled).to.equal(false)
    fireEvent.change(screen.getByLabelText(/\(a\) two\.png/), {
      target: { value: '100%' },
    })
    fireEvent.change(screen.getByLabelText(t('figure_grid_whole_caption')), {
      target: { value: 'Both' },
    })
    fireEvent.submit(document.getElementById('figure-grid-form')!)
    expect(onInsert).to.have.been.calledOnce
    const [inserted, needs] = onInsert.firstCall.args
    expect(inserted).to.equal(code())
    expect(inserted.indexOf('two.png')).to.be.lessThan(
      inserted.indexOf('one.png')
    )
    expect(inserted).to.contain('\\caption{100\\%}\n    \\label{fig:two-2}')
    expect(inserted).to.contain('\\label{fig:one-2}')
    expect(inserted).to.contain('\\caption{Both}')
    expect(needs).to.deep.equal({ packages: [{ name: 'subcaption' }] })
  })

  it('changes the order with the buttons and keeps the captions', function () {
    const { screen, pick, code } = renderModal(['one.png', 'two.png'])
    pick('one.png')
    pick('two.png')
    fireEvent.change(screen.getByLabelText(/\(a\) one\.png/), {
      target: { value: 'First' },
    })
    fireEvent.click(
      screen.getByRole('button', {
        name: t('figure_grid_later', { name: 'one.png' }),
      })
    )
    expect(
      (screen.getByLabelText(/\(b\) one\.png/) as HTMLInputElement).value
    ).to.equal('First')
    expect(code().indexOf('two.png')).to.be.lessThan(code().indexOf('one.png'))
    fireEvent.click(
      screen.getByRole('button', {
        name: t('figure_grid_remove', { name: 'two.png' }),
      })
    )
    expect(screen.queryByTestId('figure-grid-code')).to.equal(null)
  })

  it('offers layouts for the number of pictures, and six at most', function () {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(n => `pic-${n}.png`)
    const { screen, pick, code } = renderModal(names)
    names.slice(0, 3).forEach(pick)
    fireEvent.click(
      screen.getByRole('radio', {
        name: t('figure_grid_rows', { rows: '1, 2' }),
      })
    )
    expect(code()).to.contain('\\medskip')
    names.slice(3).forEach(pick)
    const files = screen.getAllByRole('button', { name: /^pic-/ })
    expect(
      files.filter(file => file.getAttribute('aria-pressed') === 'true')
    ).to.have.length(6)
  })

  it('takes no file with a name that LaTeX can not read', function () {
    const { screen, pick } = renderModal(['a#1.png', 'b.png'])
    pick('a#1.png')
    expect(screen.queryByText(t('figure_grid_one_more'))).to.equal(null)
    screen.getByText(t('figure_grid_bad_names'))
  })

  it('refuses a formula with a mistake', function () {
    const { screen, pick, insert } = renderModal(['one.png', 'two.png'])
    pick('one.png')
    pick('two.png')
    fireEvent.change(screen.getByLabelText(t('figure_grid_whole_caption')), {
      target: { value: '$x_{1$' },
    })
    screen.getByText(t('figure_grid_math'))
    expect(insert().disabled).to.equal(true)
  })

  it('offers both columns of the page in two columns', function () {
    const { screen, pick, code } = renderModal(['one.png', 'two.png'], {
      main: MAIN.replace('{article}', '[twocolumn]{article}'),
    })
    pick('one.png')
    pick('two.png')
    expect(code()).to.contain('\\begin{figure}[htbp]')
    fireEvent.click(screen.getByLabelText(t('figure_grid_across')))
    expect(code()).to.contain('\\begin{figure*}[tp]')
  })

  it('says what the main file needs, and searches in many pictures', function () {
    const names = Array.from({ length: 15 }, (_, i) => `n${i + 10}.png`)
    const { screen, pick } = renderModal(names, {
      hasPreamble: false,
      main: null,
    })
    fireEvent.change(screen.getByLabelText(t('figure_grid_search')), {
      target: { value: 'N12' },
    })
    expect(screen.getAllByRole('button', { name: /^n\d/ })).to.have.length(1)
    pick('n12.png')
    fireEvent.change(screen.getByLabelText(t('figure_grid_search')), {
      target: { value: '' },
    })
    pick('n13.png')
    within(screen.getByText(t('figure_grid_main_needs'))).getByText(
      /subcaption/
    )
  })
})
