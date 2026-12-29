import { fireEvent, render } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import useMouseWheelZoom from '@/features/pdf-preview/hooks/use-mouse-wheel-zoom'

function Harness({
  pdfJsWrapper,
  setScale,
}: {
  pdfJsWrapper: any
  setScale: (scale: string) => void
}) {
  useMouseWheelZoom(pdfJsWrapper, setScale)
  return null
}

function makeFakeWrapper(initialScale: number) {
  const container = document.createElement('div')
  container.getBoundingClientRect = () =>
    ({
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
    }) as DOMRect
  container.scrollBy = () => {}
  return {
    container,
    viewer: { currentScale: initialScale },
  }
}

describe('useMouseWheelZoom', function () {
  it('clamps zooming out at 10%', function () {
    const wrapper = makeFakeWrapper(0.1)
    const setScale = sinon.stub()
    render(<Harness pdfJsWrapper={wrapper} setScale={setScale} />)

    fireEvent.wheel(wrapper.container, { ctrlKey: true, deltaY: 200 })

    expect(wrapper.viewer.currentScale).to.equal(0.1)
    expect(setScale).to.have.been.calledOnceWith('0.1')
  })

  it('clamps zooming in at 999%', function () {
    const wrapper = makeFakeWrapper(9.99)
    const setScale = sinon.stub()
    render(<Harness pdfJsWrapper={wrapper} setScale={setScale} />)

    fireEvent.wheel(wrapper.container, { ctrlKey: true, deltaY: -200 })

    expect(wrapper.viewer.currentScale).to.equal(9.99)
    expect(setScale).to.have.been.calledOnceWith('9.99')
  })

  it('zooms normally inside the allowed range', function () {
    const wrapper = makeFakeWrapper(1)
    const setScale = sinon.stub()
    render(<Harness pdfJsWrapper={wrapper} setScale={setScale} />)

    fireEvent.wheel(wrapper.container, { ctrlKey: true, deltaY: -20 })

    expect(wrapper.viewer.currentScale).to.equal(1.2)
    expect(setScale).to.have.been.calledOnceWith('1.2')
  })
})
