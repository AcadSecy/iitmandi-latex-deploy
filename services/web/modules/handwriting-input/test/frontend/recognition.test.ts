import { expect } from 'chai'
import {
  createRecognitionScheduler,
  Ink,
  Outcome,
  Recognition,
  Stroke,
} from '../../frontend/js/recognition'

// Timers and recognizer are driven by hand, so the order of events is exact.
function setup() {
  const pending: { strokes: Ink; resolve: (r: Recognition) => void }[] = []
  const timers: { fn: () => void; cleared: boolean }[] = []
  const outcomes: Outcome[] = []
  const scheduler = createRecognitionScheduler(
    strokes =>
      new Promise(resolve => {
        pending.push({ strokes, resolve })
      }),
    outcome => outcomes.push(outcome),
    {
      set: fn => {
        const t = { fn, cleared: false }
        timers.push(t)
        return t
      },
      clear: t => {
        if (t) (t as { cleared: boolean }).cleared = true
      },
    }
  )
  const firePause = () => {
    for (const t of timers.filter(t => !t.cleared)) {
      t.cleared = true
      t.fn()
    }
  }
  return { scheduler, pending, timers, outcomes, firePause }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const ink = (n: number): Stroke[] =>
  Array.from({ length: n }, (_, i) => [{ x: i, y: i }])

describe('handwriting recognition scheduler', function () {
  it('asks once after a pause and reports the result', async function () {
    const { scheduler, pending, outcomes, firePause } = setup()
    scheduler.inkChanged(ink(1))
    scheduler.inkChanged(ink(2))
    expect(pending).to.have.length(0)
    firePause()
    expect(pending).to.have.length(1)
    expect(pending[0].strokes).to.have.length(2)
    pending[0].resolve({ latex: 'x^2', confidence: 0.9 })
    await tick()
    expect(outcomes).to.deep.equal([
      { status: 'result', result: { latex: 'x^2', confidence: 0.9 } },
    ])
  })

  it('drops a slow answer once newer ink exists', async function () {
    const { scheduler, pending, outcomes, firePause } = setup()
    scheduler.inkChanged(ink(1))
    firePause()
    scheduler.inkChanged(ink(2))
    firePause()
    pending[1].resolve({ latex: 'x^2', confidence: 0.9 })
    await tick()
    pending[0].resolve({ latex: 'x', confidence: 0.9 })
    await tick()
    expect(
      outcomes.map(o => o.status === 'result' && o.result.latex)
    ).to.deep.equal(['x^2'])
  })

  it('drops a slow answer after the user edits the LaTeX', async function () {
    const { scheduler, pending, outcomes, firePause } = setup()
    scheduler.inkChanged(ink(1))
    firePause()
    scheduler.userEdited()
    pending[0].resolve({ latex: 'x', confidence: 0.9 })
    await tick()
    expect(outcomes).to.have.length(0)
  })

  it('recognizes again when the user writes after editing', async function () {
    const { scheduler, pending, outcomes, firePause } = setup()
    scheduler.inkChanged(ink(1))
    scheduler.userEdited()
    scheduler.inkChanged(ink(2))
    firePause()
    pending[0].resolve({ latex: 'y', confidence: null })
    await tick()
    expect(outcomes).to.have.length(1)
  })

  it('asks nothing for empty ink and drops answers after Clear', async function () {
    const { scheduler, pending, outcomes, firePause } = setup()
    scheduler.inkChanged(ink(1))
    firePause()
    scheduler.inkChanged([])
    firePause()
    expect(pending).to.have.length(1)
    pending[0].resolve({ latex: 'x', confidence: 0.9 })
    await tick()
    expect(outcomes).to.have.length(0)
  })

  it('reports a failed recognition', async function () {
    const outcomes: Outcome[] = []
    const scheduler = createRecognitionScheduler(
      () => Promise.reject(new Error('down')),
      o => outcomes.push(o),
      { set: fn => (fn(), 0), clear: () => {} }
    )
    scheduler.inkChanged(ink(1))
    await tick()
    expect(outcomes[0].status).to.equal('error')
  })
})
