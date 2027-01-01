import { expect } from 'chai'
import { pasteRows, readMoment } from '../../frontend/js/gantt-paste'
import { GanttChart, MAX_ROWS } from '../../frontend/js/gantt-code'
import { starter } from '../../frontend/js/gantt-starters'

const now = new Date(2026, 7, 1)
const weeks = starter('empty', now)
const months = starter('btech', now)
const table = (...rows: string[][]) =>
  rows.map(cells => cells.join('\t')).join('\r\n')
const short = (chart: GanttChart) =>
  chart.rows.map(({ kind, name, start, end }) => [kind, name, start, end])

describe('readMoment', function () {
  it('reads numbers and dates as people write them', function () {
    const date = (
      year: number | null,
      month: number,
      day: number | null = null
    ) => ({ kind: 'date', year, month, day })
    const cases: [string, unknown][] = [
      ['3', { kind: 'number', value: 3 }],
      ['Week 12', { kind: 'number', value: 12 }],
      ['w4', { kind: 'number', value: 4 }],
      ['Sem 2', { kind: 'number', value: 2 }],
      ['2026-08-12', date(2026, 8, 12)],
      ['2026-08', date(2026, 8)],
      ['12/08/2026', date(2026, 8, 12)],
      ['1.9.26', date(2026, 9, 1)],
      ['12-Aug-26', date(2026, 8, 12)],
      ['12 August 2026', date(2026, 8, 12)],
      ['Aug 2026', date(2026, 8)],
      ["Aug '26", date(2026, 8)],
      ['Aug 12, 2026', date(2026, 8, 12)],
      ['sept', date(null, 9)],
      ['Q3 2026', date(2026, 7)],
      ['12/13/2026', null],
      ['2025-02-29', null],
      ['29/02/2025', null],
      ['31/02/2025', null],
      ['31/04/2026', null],
      ['2100-02-29', null],
      ['2024-02-29', date(2024, 2, 29)],
      ['2000-02-29', date(2000, 2, 29)],
      ['29 Feb', date(null, 2, 29)],
      ['Start', null],
      ['soon', null],
      ['', null],
    ]
    for (const [text, expected] of cases) {
      expect(readMoment(text), text).to.deep.equal(expected)
    }
  })
})

describe('pasteRows', function () {
  it('reads names with numbers, without the line of titles', function () {
    const { chart, added, skipped } = pasteRows(
      weeks,
      table(
        ['Task', 'Start', 'End'],
        ['Work', '', ''],
        ['Read', '1', '2'],
        ['Build', 'Week 3', 'Week 6'],
        ['Demo', '6', '']
      ),
      true
    )
    expect(short(chart)).to.deep.equal([
      ['group', 'Work', 1, 6],
      ['task', 'Read', 1, 2],
      ['task', 'Build', 3, 6],
      ['milestone', 'Demo', 6, 6],
    ])
    expect([chart.columns, added, skipped]).to.deep.equal([6, 4, []])
  })

  it('starts the chart at the first month of the rows', function () {
    const { chart } = pasteRows(
      months,
      table(['Survey', 'Nov 2026', 'Dec'], ['Tests', 'Jan', 'Mar']),
      true
    )
    expect(chart).to.include({ startYear: 2026, startPart: 11, columns: 5 })
    expect(short(chart)).to.deep.equal([
      ['task', 'Survey', 1, 2],
      ['task', 'Tests', 3, 5],
    ])
  })

  it('counts weeks from the first date', function () {
    const { chart } = pasteRows(
      weeks,
      table(
        ['A', '03/08/2026', '09/08/2026'],
        ['B', '10/08/2026', '25/08/2026']
      ),
      true
    )
    expect(short(chart)).to.deep.equal([
      ['task', 'A', 1, 1],
      ['task', 'B', 2, 4],
    ])
  })

  it('adds rows on the time of the chart and makes room', function () {
    const { chart } = pasteRows(
      months,
      table(['More', 'May 2027', 'July 2027']),
      false
    )
    expect(chart.columns).to.equal(12)
    expect(chart.rows).to.have.length(months.rows.length + 1)
    expect(chart.rows[chart.rows.length - 1]).to.include({ start: 10, end: 12 })
    expect(new Set(chart.rows.map(({ id }) => id)).size).to.equal(
      chart.rows.length
    )
  })

  it('names rows that it cannot read and swaps a turned round row', function () {
    const { chart, added, skipped } = pasteRows(
      weeks,
      table(['A', '1', '2'], ['B', 'soon', '3'], ['C', '5', '4']),
      true
    )
    expect(added).to.equal(2)
    expect(skipped).to.deep.equal(['B'])
    expect(chart.rows[1]).to.include({ start: 4, end: 5 })
  })

  it('keeps the chart when nothing can be read', function () {
    expect(pasteRows(weeks, ' \n', true)).to.deep.equal({
      chart: weeks,
      added: 0,
      skipped: [],
    })
  })

  it('takes no more rows than a chart holds', function () {
    const many = Array.from({ length: MAX_ROWS + 3 }, (_, i) => [
      `R${i}`,
      '1',
      '1',
    ])
    const { chart, skipped } = pasteRows(weeks, table(...many), true)
    expect(chart.rows).to.have.length(MAX_ROWS)
    expect(skipped).to.have.length(3)
  })
})
