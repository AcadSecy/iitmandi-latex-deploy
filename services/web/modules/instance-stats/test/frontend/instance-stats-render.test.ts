import { expect } from 'chai'
import sinon from 'sinon'
import { renderChart } from '../../frontend/js/features/instance-stats/render'
import { STAT_CONFIG } from '../../frontend/js/features/instance-stats/config'

describe('instance stats chart layout', function () {
  const MB = 1024 * 1024
  let newPlot: sinon.SinonStub

  beforeEach(function () {
    newPlot = sinon.stub().resolves()
    window.Plotly = { newPlot }
  })

  afterEach(function () {
    delete window.Plotly
  })

  const getStat = (metric: string) =>
    STAT_CONFIG.find(item => item.metric === metric)!

  it('groups Redis disk and RAM instead of stacking them', async function () {
    await renderChart(getStat('redis_storage'), [
      { day: Date.UTC(2026, 11, 1), values: [400 * MB, 200 * MB] },
    ])
    const layout = newPlot.firstCall.args[2]
    expect(layout.barmode).to.equal('group')
    expect(layout.yaxis.range).to.deep.equal([0, 400])
  })

  it('keeps user segmentation stacked', async function () {
    await renderChart(getStat('user_count'), [
      { day: Date.UTC(2026, 11, 1), values: [120, 80] },
    ])
    const layout = newPlot.firstCall.args[2]
    expect(layout.barmode).to.equal('stack')
    expect(layout.yaxis.range).to.deep.equal([0, 200])
  })

  it('does not collapse the y-axis to [0, 0] when empty or all zero', async function () {
    await renderChart(getStat('project_count'), [])
    expect(newPlot.firstCall.args[2].yaxis.range).to.equal(undefined)
    await renderChart(getStat('project_count'), [
      { day: Date.UTC(2026, 11, 1), values: [0] },
    ])
    expect(newPlot.secondCall.args[2].yaxis.range).to.equal(undefined)
  })

  it('handles missing series values and NaN without emitting [0, NaN]', async function () {
    await renderChart(getStat('redis_storage'), [
      { day: Date.UTC(2026, 11, 1), values: [400 * MB] },
    ])
    expect(newPlot.firstCall.args[2].barmode).to.equal('group')
    expect(newPlot.firstCall.args[2].yaxis.range).to.deep.equal([0, 400])

    await renderChart(getStat('redis_storage'), [
      { day: Date.UTC(2026, 11, 1), values: [Number.NaN, 200 * MB] },
    ])
    expect(newPlot.secondCall.args[2].yaxis.range).to.equal(undefined)
    expect(newPlot.secondCall.args[2].yaxis.rangemode).to.equal('tozero')
  })

  it('handles 5000 points across multiple days without error', async function () {
    const points = Array.from({ length: 5000 }, (_, i) => ({
      day: Date.UTC(2020, 0, 1) + i * 86400000,
      values: [i * MB, (5000 - i) * MB],
    }))
    await renderChart(getStat('redis_storage'), points)
    expect(newPlot.firstCall.args[2].barmode).to.equal('group')
    expect(newPlot.firstCall.args[2].yaxis.range).to.deep.equal([0, 5000])
  })
})
