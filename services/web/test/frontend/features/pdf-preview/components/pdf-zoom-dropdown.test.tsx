import { fireEvent, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import PdfZoomDropdown from '@/features/pdf-preview/components/pdf-zoom-dropdown'

describe('<PdfZoomDropdown />', function () {
  async function openCustomZoomInput(setZoom: sinon.SinonStub, rawScale = 1) {
    render(
      <PdfZoomDropdown
        requestPresentationMode={sinon.stub()}
        setZoom={setZoom}
        rawScale={rawScale}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'PDF zoom level' }))
    return (await screen.findByRole('textbox')) as HTMLInputElement
  }

  for (const invalidValue of ['150%%', '%', '', '50%0']) {
    it(`rejects invalid custom zoom "${invalidValue}" and restores current zoom`, async function () {
      const setZoom = sinon.stub()
      const input = await openCustomZoomInput(setZoom, 1)

      fireEvent.change(input, { target: { value: invalidValue } })
      fireEvent.keyDown(input, { key: 'Enter' })

      expect(setZoom).not.to.have.been.called
      expect(input.value).to.equal('100%')
    })
  }

  it('applies valid custom zoom and clamps values to 10%-999%', async function () {
    const setZoom = sinon.stub()
    const input = await openCustomZoomInput(setZoom, 1)

    fireEvent.change(input, { target: { value: '150%' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(setZoom).to.have.been.calledWith('1.5')

    setZoom.resetHistory()
    fireEvent.change(input, { target: { value: '5%' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(setZoom).to.have.been.calledWith('0.1')

    setZoom.resetHistory()
    fireEvent.change(input, { target: { value: '1200%' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(setZoom).to.have.been.calledWith('9.99')
  })
})
