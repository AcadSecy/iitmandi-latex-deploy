import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import EquationPictureModal from '../../frontend/js/components/equation-picture-modal'
import { setMathJaxLoader, typeset } from '../../frontend/js/typeset'
import { copyPicture, fitting, MAX_SIDE } from '../../frontend/js/picture-files'
import {
  lightness,
  rememberChoice,
  rememberedChoice,
} from '../../frontend/js/look-memory'
import { startMathJax } from '../../../latex-practice/test/frontend/helpers/mathjax'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

describe('EquationPictureModal', function () {
  this.timeout(30000)
  let running: ReturnType<typeof startMathJax>
  before(function () {
    running = startMathJax()
    setMathJaxLoader((async () => running.MathJax) as any)
  })
  after(function () {
    setMathJaxLoader(null)
    return running.stop()
  })
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    delete (globalThis as any).ClipboardItem
    delete (navigator as any).clipboard
    localStorage.clear()
  })

  const canCopy = () => {
    ;(globalThis as any).ClipboardItem = class {
      constructor(public items: Record<string, unknown>) {}
    }
    const write = sinon.stub().resolves()
    const writeText = sinon.stub().resolves()
    Object.defineProperty(navigator, 'clipboard', {
      value: { write, writeText },
      configurable: true,
    })
    return { write, writeText }
  }

  function renderModal(initial = 'a^2') {
    const screen = render(
      <EquationPictureModal
        initial={initial}
        definitions={'\\newcommand{\\vect}[1]{\\mathbf{#1}}\n'}
        onClose={() => {}}
      />
    )
    const button = (key: string) =>
      screen.getByRole('button', { name: t(key) }) as HTMLButtonElement
    const svg = () =>
      decodeURIComponent(
        (
          screen.getByTestId('equation-picture-preview') as HTMLImageElement
        ).src.split(',')[1]
      )
    return { screen, button, svg }
  }

  it('draws the formula of the text', async function () {
    canCopy()
    const { screen, button, svg } = renderModal()
    await screen.findByTestId('equation-picture-preview')
    expect(svg()).to.contain('<title>a^2</title>')
    expect(svg()).to.contain('fill="#000000"')
    expect(svg()).to.not.contain('<rect')
    await waitFor(() =>
      expect(button('equation_picture_copy').disabled).to.equal(false)
    )
  })

  it('changes colour, background and size, and remembers them', async function () {
    canCopy()
    const { screen, svg } = renderModal()
    await screen.findByTestId('equation-picture-preview')
    const width = () => Number(/width="(\d+)"/.exec(svg())![1])
    const medium = width()
    fireEvent.click(screen.getByLabelText(t('equation_picture_large')))
    expect(width()).to.be.closeTo(2 * medium, 2)
    fireEvent.change(screen.getByLabelText(t('equation_picture_pick_colour')), {
      target: { value: '#cc2200' },
    })
    expect(svg()).to.contain('fill="#cc2200"')
    fireEvent.click(
      screen.getAllByLabelText(t('equation_picture_white')).at(-1)!
    )
    expect(svg()).to.match(/<rect [^>]*fill="#ffffff"/)
    expect(rememberedChoice()).to.deep.equal({
      size: 'large',
      colour: '#cc2200',
      isTransparent: false,
    })
    // white on white
    fireEvent.click(screen.getAllByLabelText(t('equation_picture_white'))[0])
    screen.getByText(t('equation_picture_invisible'))
  })

  it('says what is wrong and keeps the picture from being copied', async function () {
    canCopy()
    const { screen, button } = renderModal('')
    screen.getByText(t('equation_picture_empty'))
    const field = screen.getByLabelText(t('equation_picture_latex'))
    fireEvent.change(field, { target: { value: '\\frac{1}{' } })
    await screen.findByText(
      t('equation_picture_error', { error: 'Missing close brace' })
    )
    expect(button('equation_picture_copy').disabled).to.equal(true)
    expect(button('equation_picture_download_svg').disabled).to.equal(true)
    fireEvent.change(field, { target: { value: '\\foo x' } })
    await screen.findByText(
      t('equation_picture_unknown', { commands: '\\foo' })
    )
    fireEvent.change(field, { target: { value: '\\text{हिन्दी}' } })
    await screen.findByText(t('equation_picture_letters'))
  })

  it('offers the download where pictures can not be copied', async function () {
    const { screen, button } = renderModal()
    await screen.findByTestId('equation-picture-preview')
    screen.getByText(t('equation_picture_copy_unsupported'), { exact: false })
    screen.getByText(t('equation_picture_download_instead'), { exact: false })
    expect(
      screen.queryByRole('button', { name: t('equation_picture_copy') })
    ).to.equal(null)
    expect(button('equation_picture_download_png').className).to.contain(
      'btn-primary'
    )
  })

  it('copies the LaTeX', async function () {
    const { writeText } = canCopy()
    const { screen, button } = renderModal(' a^2 ')
    fireEvent.click(button('equation_picture_copy_latex'))
    await screen.findByText(t('equation_picture_latex_copied'))
    expect(writeText).to.have.been.calledOnceWith('a^2')
  })

  it('copies in browsers that take no promise', async function () {
    const { write } = canCopy()
    class Strict {
      constructor(public items: Record<string, unknown>) {
        if (items['image/png'] instanceof Promise) throw new TypeError()
      }
    }
    ;(globalThis as any).ClipboardItem = Strict
    const blob = new Blob(['x'])
    await copyPicture(Promise.resolve(blob))
    expect(write.firstCall.args[0][0].items['image/png']).to.equal(blob)
  })

  it('draws with the commands of the project, units and without numbers', async function () {
    const definitions = '\\newcommand{\\half}{\\frac12}'
    const own = await typeset('\\half', definitions)
    expect(own.unknown).to.deep.equal([])
    expect(own.drawing!.shapes.length).to.equal(3)
    // a red letter of the author is no unknown command
    expect((await typeset('{\\color{red}\\alpha}', '')).unknown).to.deep.equal(
      []
    )
    expect((await typeset('\\SI{5}{\\metre}', '')).unknown).to.deep.equal([])
    expect(
      (await typeset('\\begin{align}a&=b\\tag{1}\\\\c&=d\\end{align}', ''))
        .drawing
    ).to.not.equal(null)
  })

  it('keeps pictures within what browsers can draw', function () {
    expect(fitting(1000, 200)).to.equal(1)
    expect(fitting(2 * MAX_SIDE, 200)).to.equal(0.5)
    expect(8000 * 8000 * fitting(8000, 8000) ** 2).to.be.closeTo(4e7, 1)
  })

  it('forgets a choice that makes no sense', function () {
    rememberChoice({ size: 'huge', colour: 'red"', isTransparent: 1 } as any)
    expect(rememberedChoice()).to.deep.equal({
      size: 'medium',
      colour: '#000000',
      isTransparent: true,
    })
    rememberChoice({
      size: 'constructor',
      colour: '#123456',
      isTransparent: true,
    } as any)
    expect(rememberedChoice().size).to.equal('medium')
    rememberChoice({
      size: 'small',
      colour: ['#123456'],
      isTransparent: false,
    } as any)
    expect(rememberedChoice()).to.deep.equal({
      size: 'small',
      colour: '#000000',
      isTransparent: false,
    })
    expect(lightness('#ffffff')).to.be.closeTo(1, 1e-9)
    expect(lightness('#000000')).to.equal(0)
  })
})
