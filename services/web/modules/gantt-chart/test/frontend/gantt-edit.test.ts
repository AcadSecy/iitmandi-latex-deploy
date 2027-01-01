import { expect } from 'chai'
import {
  GanttChart,
  MAX_COLUMNS,
  MAX_ROWS,
  Row,
} from '../../frontend/js/gantt-code'
import {
  addRow,
  dragRow,
  possibleSources,
  removeRow,
  reorderRow,
  setAfter,
  setColumns,
  setKind,
  setPlace,
  setScale,
} from '../../frontend/js/gantt-edit'
import { starter } from '../../frontend/js/gantt-starters'

const make = (
  places: [start: number, end: number, after?: number, kind?: Row['kind']][],
  columns = 12
): GanttChart => ({
  ...starter('empty', new Date(2026, 7, 1)),
  columns,
  rows: places.map(([start, end, after, kind], index) => ({
    id: index + 1,
    kind: kind ?? 'task',
    name: `Row ${index + 1}`,
    start,
    end,
    progress: 0,
    after: after ?? null,
  })),
})
const places = (chart: GanttChart) =>
  chart.rows.map(({ start, end }) => [start, end])

describe('dragging rows of a Gantt chart', function () {
  it('moves a bar and stops at both ends of the chart', function () {
    const chart = make([[3, 5]])
    expect(places(dragRow(chart, 1, 'move', 2))).to.deep.equal([[5, 7]])
    expect(places(dragRow(chart, 1, 'move', -9))).to.deep.equal([[1, 3]])
    expect(places(dragRow(chart, 1, 'move', 99))).to.deep.equal([[10, 12]])
  })

  it('changes either end, to one column at least', function () {
    const chart = make([[3, 5]])
    expect(places(dragRow(chart, 1, 'start', -1))).to.deep.equal([[2, 5]])
    expect(places(dragRow(chart, 1, 'start', 9))).to.deep.equal([[5, 5]])
    expect(places(dragRow(chart, 1, 'end', 99))).to.deep.equal([[3, 12]])
    expect(places(dragRow(chart, 1, 'end', -9))).to.deep.equal([[3, 3]])
  })

  it('moves a milestone as a whole', function () {
    const chart = make([[4, 4, undefined, 'milestone']])
    expect(places(dragRow(chart, 1, 'end', 2))).to.deep.equal([[6, 6]])
  })

  it('moves the rows that wait, one after the other', function () {
    const chart = make([
      [1, 2],
      [3, 4, 1],
      [4, 4, 2, 'milestone'],
      [6, 6, 2],
      [3, 3],
    ])
    expect(places(dragRow(chart, 1, 'end', 2))).to.deep.equal([
      [1, 4],
      [5, 6],
      [6, 6],
      [7, 7],
      [3, 3],
    ])
    // room for the gap, so nothing else moves
    expect(places(dragRow(chart, 1, 'move', -1))[1]).to.deep.equal([3, 4])
  })

  it('leaves rows alone that already overlapped, and stops at the end', function () {
    expect(
      places(
        dragRow(
          make([
            [1, 4],
            [3, 5, 1],
          ]),
          1,
          'end',
          1
        )
      )
    ).to.deep.equal([
      [1, 5],
      [3, 5],
    ])
    expect(
      places(
        dragRow(
          make([
            [1, 9],
            [10, 12, 1],
          ]),
          1,
          'end',
          3
        )
      )
    ).to.deep.equal([
      [1, 12],
      [10, 12],
    ])
  })
})

describe('changing rows of a Gantt chart', function () {
  it('keeps start before end when one is chosen', function () {
    const chart = make([[3, 5]])
    expect(places(setPlace(chart, 1, 'start', 8))).to.deep.equal([[8, 8]])
    expect(places(setPlace(chart, 1, 'end', 2))).to.deep.equal([[2, 2]])
    expect(places(setPlace(chart, 1, 'end', 7))).to.deep.equal([[3, 7]])
  })

  it('makes a row wait and moves it when it is too early', function () {
    const chart = make([
      [1, 4],
      [2, 3],
    ])
    const linked = setAfter(chart, 2, 1)
    expect(linked.rows[1]).to.include({ start: 5, end: 6, after: 1 })
    expect(setAfter(linked, 2, null).rows[1].after).to.equal(null)
  })

  it('offers no row that would close a circle', function () {
    const chart = make([
      [1, 2],
      [3, 4, 1],
      [5, 6, 2],
      [1, 6, undefined, 'group'],
    ])
    const ids = (index: number) =>
      possibleSources(chart, chart.rows[index]).map(({ id }) => id)
    expect(ids(0)).to.deep.equal([])
    expect(ids(1)).to.deep.equal([1])
    expect(ids(2)).to.deep.equal([1, 2])
  })

  it('drops links when a row becomes a group or goes away', function () {
    const chart = make([
      [1, 2],
      [3, 4, 1],
      [5, 6, 2],
    ])
    const group = setKind(chart, 2, 'group')
    expect(group.rows.map(({ after }) => after)).to.deep.equal([
      null,
      null,
      null,
    ])
    const removed = removeRow(chart, 1)
    expect(removed.rows.map(({ after }) => after)).to.deep.equal([null, 2])
    expect(setKind(chart, 2, 'milestone').rows[1]).to.include({
      start: 4,
      end: 4,
    })
  })

  it('adds a row below another, after it in time', function () {
    const { chart, id } = addRow(
      make([
        [1, 3],
        [8, 9],
      ]),
      'task',
      'New',
      1
    )
    expect(chart.rows.map(row => row.id)).to.deep.equal([1, 3, 2])
    expect(chart.rows[1]).to.include({ id, name: 'New', start: 4, end: 5 })
    expect(addRow(make([]), 'milestone', '').chart.rows[0]).to.include({
      end: 1,
    })
    expect(addRow(make([[10, 12]]), 'task', '').chart.rows[1]).to.include({
      start: 12,
      end: 12,
    })
  })

  it('stops at the largest number of rows', function () {
    const chart = make(Array.from({ length: MAX_ROWS }, () => [1, 1]))
    expect(addRow(chart, 'task', '').chart).to.equal(chart)
  })

  it('changes the order', function () {
    const chart = make([
      [1, 1],
      [2, 2],
      [3, 3],
    ])
    const order = (id: number, to: number) =>
      reorderRow(chart, id, to).rows.map(row => row.id)
    expect(order(1, 2)).to.deep.equal([2, 3, 1])
    expect(order(3, -1)).to.deep.equal([3, 1, 2])
    expect(reorderRow(chart, 1, 0)).to.equal(chart)
  })
})

describe('the time of a Gantt chart', function () {
  it('cuts rows to a smaller number of columns', function () {
    const chart = setColumns(
      make([
        [3, 5],
        [9, 12],
      ]),
      6
    )
    expect(places(chart)).to.deep.equal([
      [3, 5],
      [6, 6],
    ])
    expect(setColumns(chart, 500).columns).to.equal(MAX_COLUMNS.weeks)
    expect(setColumns(chart, NaN).columns).to.equal(2)
  })

  it('carries a plan to another scale', function () {
    const months = starter('btech', new Date(2026, 7, 1))
    const quarters = setScale(months, 'quarters')
    expect(quarters).to.include({ columns: 4, startYear: 2026, startPart: 3 })
    expect(setScale(quarters, 'months')).to.include({
      columns: 12,
      startPart: 7,
    })
    for (const { start, end } of quarters.rows) {
      expect(start).to.be.within(1, end)
      expect(end).to.be.at.most(4)
    }
    expect(setScale(months, 'months')).to.equal(months)
  })
})
