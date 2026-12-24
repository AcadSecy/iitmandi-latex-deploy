import { act, renderHook } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import useDebounce from '../../../../frontend/js/shared/hooks/use-debounce'

describe('useDebounce', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
    })
  })

  afterEach(function () {
    clock.restore()
  })

  const setup = (maxWait?: number) => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 100, maxWait),
      { initialProps: { value: 0 } }
    )
    const wait = (ms: number) => act(() => void clock.tick(ms))
    wait(100)
    // a new value every 50 ms
    const change = (from: number, to: number) => {
      for (let value = from; value <= to; value++) {
        rerender({ value })
        wait(50)
      }
    }
    return { result, wait, change }
  }

  it('returns the value after a pause', function () {
    const { result, wait, change } = setup()
    change(1, 3)
    expect(result.current).to.equal(0)
    wait(50)
    expect(result.current).to.equal(3)
  })

  it('waits as long as the value changes', function () {
    const { result, change } = setup()
    change(1, 100)
    expect(result.current).to.equal(0)
  })

  it('returns the latest value at least every maxWait ms', function () {
    const { result, wait, change } = setup(1000)
    change(1, 19)
    expect(result.current).to.equal(0)
    change(20, 21)
    expect(result.current).to.be.within(20, 21)
    change(22, 60)
    expect(result.current).to.be.within(40, 60)
    change(61, 61)
    wait(50)
    expect(result.current).to.equal(61)
  })
})
