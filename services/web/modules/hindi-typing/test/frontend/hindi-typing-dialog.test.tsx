import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import HindiTypingDialog, {
  forgetField,
} from '../../frontend/js/components/hindi-typing-dialog'
import type { Insertion } from '../../frontend/js/hindi-insertion'
import type { MainFile } from '../../frontend/js/printing'

const t = (key: string, options?: Record<string, string>) =>
  i18n.t(key, options) as string

const MAIN =
  '\\documentclass{article}\n\\begin{document}\nHello \n\\end{document}\n'

describe('HindiTypingDialog', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    forgetField()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  function renderDialog({
    doc = MAIN,
    initial = '',
    compiler = 'pdflatex',
    main = null as MainFile | null,
  } = {}) {
    let result = ''
    const onInsert = sinon.spy(
      (make: (doc: string, from: number, to: number) => Insertion) => {
        const at = doc.indexOf('Hello ') + 6
        const { changes } = make(doc, at, at)
        result = [...changes]
          .sort((a, b) => b.from - a.from)
          .reduce(
            (text, { from, to, insert }) =>
              text.slice(0, from) + insert + text.slice(to),
            doc
          )
      }
    )
    const screen = render(
      <HindiTypingDialog
        initial={initial}
        compiler={compiler}
        readFile={() => doc}
        readProject={async () => main}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const input = screen.getByLabelText(
      t('hindi_typing_label')
    ) as HTMLTextAreaElement
    const type = (keys: string) => {
      for (const key of keys) {
        const at = input.selectionStart
        fireEvent.input(input, {
          target: {
            value: input.value.slice(0, at) + key + input.value.slice(at),
            selectionStart: at + 1,
            selectionEnd: at + 1,
          },
        })
      }
    }
    const insert = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    return { screen, input, type, insert, onInsert, result: () => result }
  }

  it('shows Hindi while typing, and inserts it with its font', async function () {
    const { screen, input, type, insert, result } = renderDialog()
    expect(insert().disabled).to.equal(true)
    type('namaste duniya')
    expect(input.value).to.equal('नमस्ते दुनिया')
    await screen.findByLabelText(t('hindi_typing_add_lines'))
    screen.getByText(t('hindi_typing_compiler_switches'))
    fireEvent.click(insert())
    expect(result()).to.equal(
      '\\documentclass{article}\n\\usepackage{polyglossia}\n' +
        '\\setotherlanguage{hindi}\n' +
        '\\newfontfamily\\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}\n' +
        '\\begin{document}\nHello \\texthindi{नमस्ते दुनिया}\n\\end{document}\n'
    )
  })

  it('leaves the preamble alone when asked to', async function () {
    const { screen, type, insert, result } = renderDialog()
    type('namaste')
    fireEvent.click(await screen.findByLabelText(t('hindi_typing_add_lines')))
    fireEvent.click(insert())
    expect(result()).not.to.contain('polyglossia')
  })

  it('changes the spelling with the arrows and remembers it', function () {
    const first = renderDialog()
    first.type('kam')
    fireEvent.keyDown(first.input, { key: 'ArrowDown' })
    expect(first.input.value).to.equal('काम')
    fireEvent.keyDown(first.input, { key: 'ArrowUp' })
    expect(first.input.value).to.equal('कम')
    fireEvent.click(first.screen.getByRole('button', { name: 'काम' }))
    first.type(' ')
    expect(first.input.value).to.equal('काम ')
    cleanup()
    forgetField()
    const second = renderDialog()
    second.type('kam')
    expect(second.input.value).to.equal('काम')
    fireEvent.click(second.screen.getByText(t('hindi_typing_forget')))
    second.type(' kam')
    expect(second.input.value).to.equal('काम कम')
  })

  it('takes back words with Ctrl+Z and brings them again', function () {
    const { input, type } = renderDialog()
    type('mera desh')
    fireEvent.keyDown(input, { key: 'z', ctrlKey: true })
    expect(input.value).to.equal('मेरा ')
    fireEvent.keyDown(input, { key: 'y', ctrlKey: true })
    expect(input.value).to.equal('मेरा देश')
  })

  it('keeps a word in English', function () {
    const { screen, input, type } = renderDialog()
    type('IIT')
    fireEvent.click(
      screen.getByRole('button', {
        name: t('hindi_typing_keep', { word: 'IIT' }),
      })
    )
    expect(input.value).to.equal('*IIT*')
    type(' mein')
    expect(input.value).to.equal('*IIT* में')
    expect(screen.getByTestId('hindi-typing-code').textContent).to.equal(
      'IIT \\texthindi{में}'
    )
  })

  it('leaves a phone keyboard alone until a word is done', function () {
    const { screen, input } = renderDialog()
    fireEvent.compositionStart(input)
    for (const value of ['k', 'ki', 'kit', 'kitab']) {
      fireEvent.input(input, {
        target: { value, selectionStart: value.length },
        isComposing: true,
      })
      expect(input.value).to.equal(value)
    }
    screen.getByRole('button', { name: 'किताब' })
    fireEvent.compositionEnd(input)
    expect(input.value).to.equal('किताब')
  })

  it('types a letter of the picture', function () {
    const { screen, input } = renderDialog()
    fireEvent.click(screen.getByText('क्ष'))
    expect(input.value).to.equal('क्ष')
  })

  it('writes numbers in Hindi on request', function () {
    const { screen, input, type } = renderDialog()
    type('12 ')
    fireEvent.click(screen.getByLabelText(t('hindi_typing_digits')))
    expect(input.value).to.equal('१२ ')
    type('3')
    expect(input.value).to.equal('१२ ३')
  })

  it('starts with the selected words', function () {
    const { input } = renderDialog({ initial: 'mera naam' })
    expect(input.value).to.equal('मेरा नाम')
  })

  it('says what the main file needs when the open file is a chapter', async function () {
    const main = (text: string) => ({
      path: 'thesis.tex',
      text,
      read: () => null,
    })
    const first = renderDialog({
      doc: 'Hello \n',
      compiler: 'latex',
      main: main(MAIN),
    })
    await first.screen.findByText(
      t('hindi_typing_lines_in_file', { file: 'thesis.tex' }),
      { exact: false }
    )
    first.screen.getByText(t('hindi_typing_compiler_change'))
    first.type('namaste')
    fireEvent.click(first.insert())
    expect(first.result()).to.equal('Hello \\texthindi{नमस्ते}\n')
    cleanup()

    const second = renderDialog({
      doc: 'Hello \n',
      compiler: 'xelatex',
      main: main(
        MAIN.replace('\\begin', '\\newfontfamily\\hindi{Mangal}\n\\begin')
      ),
    })
    await second.screen.findByText(t('hindi_typing_font_ready'))
    second.type('namaste')
    await waitFor(() =>
      expect(
        second.screen.getByTestId('hindi-typing-code').textContent
      ).to.equal('{\\hindi नमस्ते}')
    )
  })
})
