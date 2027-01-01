import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import QrCodeModal from '../../frontend/js/components/qr-code-modal'
import { QrInput } from '../../frontend/js/qr-code'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

describe('QrCodeModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal(initial: Partial<QrInput> = {}, hasPreamble = true) {
    const onInsert = sinon.stub()
    const screen = render(
      <QrCodeModal
        hasPreamble={hasPreamble}
        initial={initial}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const insert = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    const type = (value: string) =>
      fireEvent.change(document.getElementById('qr-code-content')!, {
        target: { value },
      })
    return { screen, onInsert, insert, type }
  }

  it('shows and inserts a link', async function () {
    const { screen, onInsert, insert, type } = renderModal()
    expect(insert().disabled).to.equal(true)
    type('example.org/a_b')
    await screen.findByTestId('qr-code-preview')
    // says what was added
    screen.getByText('https://example.org/a_b')
    fireEvent.change(screen.getByLabelText(t('qr_caption')), {
      target: { value: 'Scan me' },
    })
    fireEvent.submit(document.getElementById('qr-code-form')!)
    expect(onInsert).to.have.been.calledOnceWith(
      '\\begin{center}\n  \\qrcode*[height=2.5cm]{https://example.org/a\\_b}\\\\[6pt]\n  Scan me\n\\end{center}'
    )
  })

  it('starts with the selected link', function () {
    const { insert } = renderModal({
      kind: 'link',
      content: 'https://example.org',
    })
    expect(insert().disabled).to.equal(false)
  })

  it('warns when phones read the code badly, and makes it larger', async function () {
    const { screen, type, insert } = renderModal()
    fireEvent.click(screen.getByLabelText(t('qr_text')))
    type('word '.repeat(40))
    fireEvent.click(
      await screen.findByRole('button', { name: t('qr_use_size', { size: 3 }) })
    )
    expect(screen.queryByText(t('qr_dense'))).to.equal(null)
    expect(insert().disabled).to.equal(false)
    screen.getByLabelText(t('qr_size', { size: 3 }))
  })

  it('refuses letters and lengths that do not work', function () {
    const { screen, type, insert } = renderModal()
    fireEvent.click(screen.getByLabelText(t('qr_text')))
    type('caf\u00e9')
    screen.getByText(t('qr_letters', { letters: '\u00e9' }))
    expect(insert().disabled).to.equal(true)
    type('x'.repeat(500))
    screen.getByText(t('qr_too_long', { length: 500, most: 400 }))
    expect(insert().disabled).to.equal(true)
  })

  it('checks an email address once it is left', function () {
    const { screen, type, insert } = renderModal()
    fireEvent.click(screen.getByLabelText(t('qr_email')))
    type('name@')
    expect(screen.queryByText(t('qr_email_invalid'))).to.equal(null)
    fireEvent.blur(document.getElementById('qr-code-content')!)
    screen.getByText(t('qr_email_invalid'))
    type('name@example.org')
    fireEvent.change(screen.getByLabelText(t('qr_subject')), {
      target: { value: 'Hello you' },
    })
    expect(insert().disabled).to.equal(false)
    expect(screen.getByTestId('qr-code-code').textContent).to.include(
      '{mailto:name@example.org?subject=Hello\\%20you}'
    )
  })

  it('says which package a file without a preamble needs', function () {
    const { screen } = renderModal({}, false)
    screen.getByText(t('qr_no_preamble'))
  })
})
