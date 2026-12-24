import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import ReadingCheck from '../../frontend/js/components/reading-check'
import { padHeight } from '../../frontend/js/components/handwriting-controller'

const reading = {
  latex: 'x^{9}+\\alpha',
  confidence: 0.4,
  unsure: [
    [3, 4],
    [6, 12],
  ] as [number, number][],
  others: ['x^{q}+\\alpha', 'x^{9}+a'],
}

describe('handwriting reading check', function () {
  it('marks the doubtful symbols in the LaTeX', function () {
    const { container } = render(
      <ReadingCheck
        reading={reading}
        latex={reading.latex}
        onChoose={() => {}}
      />
    )
    const marks = [...container.querySelectorAll('mark')]
    expect(marks.map(m => m.textContent)).to.deep.equal(['9', '\\alpha'])
    expect(container.querySelector('code')?.textContent).to.equal(reading.latex)
  })

  it('offers the other readings and shows which one is chosen', function () {
    const onChoose = sinon.spy()
    const { rerender } = render(
      <ReadingCheck
        reading={reading}
        latex={reading.latex}
        onChoose={onChoose}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'x^{9}+a' }))
    expect(onChoose).to.have.been.calledOnceWith('x^{9}+a')
    rerender(
      <ReadingCheck reading={reading} latex="x^{9}+a" onChoose={onChoose} />
    )
    expect(
      screen
        .getAllByRole('button')
        .filter(b => b.getAttribute('aria-pressed') === 'true')
        .map(b => b.getAttribute('aria-label'))
    ).to.deep.equal(['x^{9}+a'])
    // the marks belong to the first reading only
    expect(document.querySelector('mark')).to.equal(null)
  })

  it('stays away when the reading is sure', function () {
    const { container } = render(
      <ReadingCheck
        reading={{ ...reading, unsure: [] }}
        latex={reading.latex}
        onChoose={() => {}}
      />
    )
    expect(container.textContent).to.equal('')
  })

  it('deduplicates repeated alternative readings', function () {
    render(
      <ReadingCheck
        reading={{
          ...reading,
          others: [reading.latex, 'x^{q}+\\alpha', 'x^{q}+\\alpha', ''],
        }}
        latex={reading.latex}
        onChoose={() => {}}
      />
    )
    expect(
      screen.getAllByRole('button').map(b => b.getAttribute('aria-label'))
    ).to.deep.equal([reading.latex, 'x^{q}+\\alpha'])
  })

  it('lets the pad grow with the writing, up to a limit', function () {
    expect(padHeight([])).to.equal(240)
    expect(padHeight([[{ x: 0, y: 100 }]])).to.equal(240)
    expect(padHeight([[{ x: 0, y: 300 }]])).to.equal(390)
    expect(padHeight([[{ x: 0, y: 5000 }]])).to.equal(640)
  })
})
