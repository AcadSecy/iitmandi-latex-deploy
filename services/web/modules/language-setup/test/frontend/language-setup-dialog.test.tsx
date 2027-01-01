import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { Text } from '@codemirror/state'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import LanguageSetupDialog, {
  type MakeChanges,
} from '../../frontend/js/components/language-setup-dialog'
import type { MainFile } from '../../../hindi-typing/frontend/js/printing'

const t = (key: string, options?: Record<string, string>) =>
  String(i18n.t(key, options ?? {}))
const MAIN =
  '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n'

describe('<LanguageSetupDialog/>', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  function show({
    doc = MAIN,
    now = doc,
    main = null,
    compiler = 'pdflatex',
  }: {
    doc?: string
    now?: string
    main?: MainFile | null
    compiler?: string
  } = {}) {
    let result: string | null = null
    const openMain = sinon.stub()
    render(
      <LanguageSetupDialog
        text={Text.of(doc.split('\n'))}
        compiler={compiler}
        readProject={async () => main}
        openMain={openMain}
        onInsert={(make: MakeChanges) => {
          const made = make(now, now.indexOf('Hello.') + 6)
          if (!made) return false
          result = [...made.changes]
            .sort((a, b) => b.from - a.from)
            .reduce(
              (text, { from, to, insert }) =>
                text.slice(0, from) + insert + text.slice(to),
              now
            )
          return true
        }}
        onCancel={() => {}}
      />
    )
    return { result: () => result, openMain }
  }
  const pick = (name: RegExp) =>
    fireEvent.click(screen.getByRole('radio', { name }))

  it('adds a language with its sample line', function () {
    const { result } = show()
    pick(/Tamil/)
    screen.getByText(t('language_setup_compiler_switches'))
    fireEvent.click(screen.getByRole('button', { name: 'Add Tamil' }))
    expect(result()).to.include('\\setotherlanguage{tamil}')
    expect(result()).to.include('\\texttamil{')
  })

  it('leaves the sample line out', function () {
    const { result } = show()
    pick(/Tamil/)
    fireEvent.click(screen.getByLabelText(t('language_setup_with_sample')))
    fireEvent.click(screen.getByRole('button', { name: 'Add Tamil' }))
    expect(result()).not.to.include('\\texttamil{')
  })

  it('makes French the language of the whole document', function () {
    const { result } = show()
    pick(/French/)
    pick(/whole document/)
    fireEvent.click(screen.getByRole('button', { name: 'Add French' }))
    expect(result()).to.include('\\usepackage[english,french]{babel}')
    expect(result()).to.include('\nCette ligne')
  })

  it('says when the language is there already', function () {
    show({
      doc: MAIN.replace(
        '\\begin{document}',
        '\\usepackage[ngerman,english]{babel}\n\\begin{document}'
      ),
    })
    pick(/German/)
    screen.getByText(t('language_setup_ready', { language: 'German' }))
    screen.getByRole('button', { name: t('language_setup_write_sample') })
  })

  it('shows the lines for the main file in a chapter', async function () {
    const { openMain } = show({
      doc: '\\chapter{One}\nHello.\n',
      main: { path: 'main.tex', text: MAIN, read: () => null },
    })
    pick(/Telugu/)
    await screen.findByText(
      t('language_setup_lines_in_main', { file: 'main.tex' })
    )
    expect(
      (screen.getByRole('button', { name: 'Add Telugu' }) as HTMLButtonElement)
        .disabled
    ).to.equal(true)
    fireEvent.click(
      screen.getByRole('button', { name: t('language_setup_open_main') })
    )
    expect(openMain).to.have.been.calledOnce
  })

  it('writes the sample in a chapter once the main file is ready', async function () {
    const { result } = show({
      doc: '\\chapter{One}\nHello.\n',
      main: {
        path: 'main.tex',
        text: MAIN.replace(
          '\\begin{document}',
          '\\usepackage{polyglossia}\n\\setotherlanguage{telugu}\n\\begin{document}'
        ),
        read: () => null,
      },
    })
    pick(/Telugu/)
    fireEvent.click(
      await screen.findByRole('button', {
        name: t('language_setup_write_sample'),
      })
    )
    await waitFor(() => expect(result()).to.include('Hello.\n\\texttelugu{'))
  })

  it('refuses when the text has become another one', function () {
    const { result } = show({
      now: MAIN.replace(
        '\\begin{document}',
        '\\usepackage[british]{babel}\n\\begin{document}'
      ),
    })
    pick(/French/)
    fireEvent.click(screen.getByRole('button', { name: 'Add French' }))
    expect(result()).to.equal(null)
    screen.getByText(t('language_setup_changed'))
  })
})
