import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import DialogGuard from '../../frontend/js/components/dialog-guard'

const t = (key: string) => i18n.t(key)

describe('DialogGuard', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('says so when the dialog fails, and leaves the rest of the page', function () {
    const onClose = sinon.stub()
    sinon.stub(console, 'error')
    const Broken = () => {
      throw new Error('not loaded')
    }
    const screen = render(
      <>
        <p>The editor</p>
        <DialogGuard tool="qr-code" title="QR code" onClose={onClose}>
          <Broken />
        </DialogGuard>
      </>
    )
    screen.getByText('The editor')
    screen.getByText(t('toolbox_dialog_failed'))
    fireEvent.click(screen.getAllByRole('button', { name: t('close') }).pop()!)
    expect(onClose.called).to.equal(true)
  })
})
