import { expect } from 'chai'
import {
  areOverflowSetsEqual,
  computeToolbarOverflow,
  OverflowItemElement,
} from '../../../../../frontend/js/features/source-editor/utils/toolbar-overflow'

function makeItem(
  id: string,
  mobile = false
): OverflowItemElement & { hidden: boolean } {
  const classes = new Set<string>()
  const item = {
    dataset: { overflow: id },
    hasAttribute: (name: string) => mobile && name === 'data-overflow-mobile',
    classList: {
      add: (token: string) => {
        classes.add(token)
      },
      remove: (token: string) => {
        classes.delete(token)
      },
    },
    get hidden() {
      return classes.has('overflow-hidden')
    },
  }
  return item
}

describe('editor toolbar overflow helpers', function () {
  it('leaves compact mode off when regular overflow makes the toolbar fit', function () {
    const undoRedo = makeItem('group-undo-redo', true)
    const format = makeItem('group-format', true)
    const math = makeItem('group-math')
    const search = makeItem('search', true)
    const items = [undoRedo, format, math, search]
    let compact = true

    const result = computeToolbarOverflow(
      items,
      () => !math.hidden,
      next => {
        compact = next
      }
    )

    expect(compact).to.equal(false)
    expect(result.compact).to.equal(false)
    expect([...result.overflowedItems]).to.deep.equal(['group-math'])
    expect(math.hidden).to.equal(true)
    expect(format.hidden).to.equal(false)
    expect(search.hidden).to.equal(false)
    expect(undoRedo.hidden).to.equal(false)
  })

  it('enables compact mode before hiding mobile-priority groups', function () {
    const undoRedo = makeItem('group-undo-redo', true)
    const format = makeItem('group-format', true)
    const math = makeItem('group-math')
    const search = makeItem('search', true)
    const items = [undoRedo, format, math, search]
    let compact = false

    const result = computeToolbarOverflow(
      items,
      () => !math.hidden || !compact,
      next => {
        compact = next
      }
    )

    expect(compact).to.equal(true)
    expect(result.compact).to.equal(true)
    expect([...result.overflowedItems]).to.deep.equal(['group-math'])
    expect(math.hidden).to.equal(true)
    expect(search.hidden).to.equal(false)
    expect(format.hidden).to.equal(false)
    expect(undoRedo.hidden).to.equal(false)
  })

  it('overflows search, formatting, and undo/redo right-to-left when compact mode still overflows', function () {
    const undoRedo = makeItem('group-undo-redo', true)
    const format = makeItem('group-format', true)
    const math = makeItem('group-math')
    const search = makeItem('search', true)
    const items = [undoRedo, format, math, search]
    let compact = false

    const result = computeToolbarOverflow(
      items,
      () =>
        !math.hidden || !search.hidden || !format.hidden || !undoRedo.hidden,
      next => {
        compact = next
      }
    )

    expect(compact).to.equal(true)
    expect(result.compact).to.equal(true)
    expect([...result.overflowedItems]).to.deep.equal([
      'group-math',
      'search',
      'group-format',
      'group-undo-redo',
    ])
    expect(items.every(item => item.hidden)).to.equal(true)
  })

  it('uses compact mode without overflow for read-only panes when compact fits', function () {
    const search = makeItem('search', true)
    let compact = false

    const result = computeToolbarOverflow(
      [search],
      () => !compact,
      next => {
        compact = next
      }
    )

    expect(compact).to.equal(true)
    expect(result.compact).to.equal(true)
    expect([...result.overflowedItems]).to.deep.equal([])
    expect(search.hidden).to.equal(false)
  })

  it('restores overflowed groups and disables compact mode when space becomes available again', function () {
    const undoRedo = makeItem('group-undo-redo', true)
    const format = makeItem('group-format', true)
    const math = makeItem('group-math')
    const search = makeItem('search', true)
    const items = [undoRedo, format, math, search]
    for (const item of items) {
      item.classList.add('overflow-hidden')
    }
    let compact = true

    const result = computeToolbarOverflow(
      items,
      () => false,
      next => {
        compact = next
      }
    )

    expect(compact).to.equal(false)
    expect(result.compact).to.equal(false)
    expect([...result.overflowedItems]).to.deep.equal([])
    expect(items.every(item => !item.hidden)).to.equal(true)
  })

  it('ignores groups without an overflow id', function () {
    const unlabeled = makeItem('')
    const math = makeItem('group-math')
    let compact = false

    const result = computeToolbarOverflow(
      [unlabeled, math],
      () => !math.hidden,
      next => {
        compact = next
      }
    )

    expect([...result.overflowedItems]).to.deep.equal(['group-math'])
    expect(unlabeled.hidden).to.equal(false)
  })

  it('compares overflow sets by membership', function () {
    expect(
      areOverflowSetsEqual(new Set(['a', 'b']), new Set(['b', 'a']))
    ).to.equal(true)
    expect(areOverflowSetsEqual(new Set(['a']), new Set(['a', 'b']))).to.equal(
      false
    )
    expect(areOverflowSetsEqual(new Set(['a']), new Set(['b']))).to.equal(false)
  })
})
