import { fireEvent, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import PdfPageNumberControl from '@/features/pdf-preview/components/pdf-page-number-control'

describe('<PdfPageNumberControl />', function () {
  it('restores the current page when blurred with an empty input', function () {
    const setPage = sinon.stub()
    render(
      <PdfPageNumberControl setPage={setPage} page={150} totalPages={300} />
    )

    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)

    expect(setPage).not.to.have.been.called
    expect(input.value).to.equal('150')
  })

  it('restores the current page when submitted with an empty input', function () {
    const setPage = sinon.stub()
    render(
      <PdfPageNumberControl setPage={setPage} page={150} totalPages={300} />
    )

    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.submit(input.closest('form')!)

    expect(setPage).not.to.have.been.called
    expect(input.value).to.equal('150')
  })

  it('clamps explicit out-of-range page numbers and submits valid ones', function () {
    const setPage = sinon.stub()
    render(
      <PdfPageNumberControl setPage={setPage} page={150} totalPages={300} />
    )

    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.submit(input.closest('form')!)
    expect(setPage).to.have.been.calledWith(1)
    expect(input.value).to.equal('1')

    setPage.resetHistory()
    fireEvent.change(input, { target: { value: '500' } })
    fireEvent.submit(input.closest('form')!)
    expect(setPage).to.have.been.calledWith(300)
    expect(input.value).to.equal('300')

    setPage.resetHistory()
    fireEvent.change(input, { target: { value: '42' } })
    fireEvent.submit(input.closest('form')!)
    expect(setPage).to.have.been.calledWith(42)
  })
})
