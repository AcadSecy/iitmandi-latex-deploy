import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import TextConverterDialog, {
  forgetPasted,
} from '../../frontend/js/components/text-converter-dialog'
import type { MainFile } from '../../../hindi-typing/frontend/js/printing'
import { PDF_TEXT, WEB_PAGE } from './samples'

const t = (key: string) => i18n.t(key) as string
const MAIN = '\\documentclass{report}\n\\begin{document}\n\\end{document}\n'

describe('TextConverterDialog', function () {
  beforeEach(function () {
    resetMeta()
    forgetPasted()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderDialog({
    doc = MAIN,
    hasPreamble = true,
    main = null as MainFile | null,
  } = {}) {
    const onInsert = sinon.stub()
    const screen = render(
      <TextConverterDialog
        hasPreamble={hasPreamble}
        compiler="pdflatex"
        readFile={() => doc}
        readProject={async () => main}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const input = screen.getByLabelText(
      t('text_conv_your_text')
    ) as HTMLTextAreaElement
    const type = (value: string) =>
      fireEvent.change(input, { target: { value } })
    const latex = () => screen.getByTestId('text-converter-latex').textContent
    const insert = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    const paste = (text: string, html: string) => {
      const event = createEvent.paste(input)
      Object.defineProperty(event, 'clipboardData', {
        value: {
          getData: (type: string) => (type === 'text/html' ? html : text),
        },
      })
      fireEvent(input, event)
      return event
    }
    return { screen, input, type, latex, insert, paste, onInsert }
  }

  it('writes the LaTeX while the text changes, and inserts it', function () {
    const { type, latex, insert, onInsert } = renderDialog()
    expect(insert().disabled).to.equal(true)
    type('# A\n\n**b** [c](https://d.org)')
    expect(latex()).to.equal(
      '\\chapter{A}\n\n\\textbf{b} \\href{https://d.org}{c}'
    )
    fireEvent.click(insert())
    expect(onInsert).to.have.been.calledOnceWith(
      '\\chapter{A}\n\n\\textbf{b} \\href{https://d.org}{c}',
      { packages: [{ name: 'hyperref' }] },
      false
    )
  })

  it('changes headings and code on request', function () {
    const { screen, type, latex } = renderDialog()
    type('# A\n\n```python\nx = 1\n```')
    fireEvent.change(screen.getByLabelText(t('text_conv_top')), {
      target: { value: 'subsection' },
    })
    fireEvent.click(screen.getByLabelText(t('text_conv_numbered')))
    fireEvent.change(screen.getByLabelText(t('text_conv_code')), {
      target: { value: 'listings' },
    })
    expect(latex()).to.contain('\\subsection*{A}')
    expect(latex()).to.contain('\\begin{lstlisting}[language=Python')
  })

  it('reads another kind of text when asked', function () {
    const { screen, type, latex } = renderDialog()
    type('**a**')
    fireEvent.change(screen.getByLabelText(t('text_conv_kind')), {
      target: { value: 'plain' },
    })
    expect(latex()).to.equal('**a**')
  })

  it('takes the format of a web page, and gives it back after a change', function () {
    const { screen, input, type, latex, paste } = renderDialog()
    const event = paste('The Title and words', WEB_PAGE)
    expect(event.defaultPrevented).to.equal(true)
    expect(input.value).to.equal('The Title and words')
    expect(latex()).to.contain('\\chapter{The Title}')
    // nothing of the page gets into this one
    expect(document.querySelector('script, img[onerror]')).to.equal(null)
    type('The Title')
    expect(latex()).to.equal('The Title')
    fireEvent.click(screen.getByText(t('text_conv_format_back')))
    expect(latex()).to.contain('\\chapter{The Title}')
  })

  it('leaves plain text to the browser', function () {
    const { paste } = renderDialog()
    expect(
      paste('a b', '<meta charset="utf-8"><span>a b</span>').defaultPrevented
    ).to.equal(false)
  })

  it('points out what came from the pages of a PDF', function () {
    const { screen, type, latex } = renderDialog()
    type(PDF_TEXT)
    screen.getByText(t('text_conv_note_page_lines'))
    screen.getByText('increased')
    expect(latex()).not.to.contain('Journal of Applied')
    fireEvent.click(screen.getByLabelText(t('text_conv_drop_page_lines')))
    expect(latex()).to.contain('Journal of Applied')
  })

  it('offers a Hindi font when there is Hindi', function () {
    const { screen, type, latex, insert, onInsert } = renderDialog()
    type('a हिंदी b')
    expect(latex()).to.equal('a \\texthindi{हिंदी} b')
    fireEvent.click(insert())
    expect(onInsert.firstCall.args[2]).to.equal(true)
    fireEvent.click(screen.getByLabelText(t('text_conv_add_hindi')))
    expect(latex()).to.equal('a हिंदी b')
    screen.getByText(t('text_conv_note_hindi'))
  })

  it('names the packages for a file without a preamble', async function () {
    const { screen, type } = renderDialog({
      doc: '\\section{A}\n',
      hasPreamble: false,
      main: {
        path: 'main.tex',
        text: MAIN.replace('\\begin', '\\usepackage{amsmath}\n\\begin'),
        read: () => null,
      },
    })
    type('$\\text{a} \\in \\mathbb{R}$')
    await waitFor(() =>
      expect(screen.container.ownerDocument.body.textContent).to.contain(
        '\\usepackage{amssymb}'
      )
    )
  })

  it('shows an example, and clears it', function () {
    const { screen, input, latex } = renderDialog()
    fireEvent.click(screen.getByText(t('text_conv_example')))
    expect(latex()).to.contain('\\begin{tabular}{rr}')
    fireEvent.click(screen.getByText(t('clear')))
    expect(input.value).to.equal('')
    screen.getByText(t('text_conv_empty'))
  })
})
