import { expect } from 'chai'
import {
  anchorPoint,
  Body,
  Force,
  inclineCorners,
  Item,
  Link,
  linkPath,
} from '../../frontend/js/model'
import {
  addForces,
  components,
  dragHandle,
  dragItem,
  itemAt,
  moveItem,
  newForce,
  newItem,
  newLine,
  putItem,
  quickForce,
  removeItem,
  snapPoint,
  snapSpot,
} from '../../frontend/js/edit'
import { STARTERS } from '../../frontend/js/starters'
import { block, byId, force, link, pulley, slope } from './helpers'

const LOOK = { ink: 'red' } as const

describe('drawing a force diagram', function () {
  it('sets a block on the slope, turned like it', function () {
    const body = newItem('block', { x: 3, y: 2.3 }, [slope()]) as Body
    expect(body.angle).to.equal(30)
    // its bottom is on the line y = x tan 30
    const foot = anchorPoint(body, 'south')
    expect(foot.y).to.be.closeTo(foot.x * Math.tan(Math.PI / 6), 0.01)
  })

  it('sets a block on a slope that rises to the left', function () {
    const incline = slope({ at: { x: 8, y: 0 }, flip: true })
    const body = newItem('block', { x: 5, y: 2.3 }, [incline]) as Body
    expect(body.angle).to.equal(-30)
    const foot = anchorPoint(body, 'south')
    expect(foot.y).to.be.closeTo((8 - foot.x) * Math.tan(Math.PI / 6), 0.01)
  })

  it('sets a ball on the floor and a block on a block', function () {
    const floor: Item = {
      id: 9,
      kind: 'floor',
      at: { x: 0, y: 1 },
      length: 9,
      solid: 'left',
    }
    const ball = newItem('ball', { x: 3, y: 1.4 }, [floor]) as Body
    expect(ball.at.y - ball.width / 2).to.be.closeTo(1, 0.001)
    const upper = newItem('block', { x: 3, y: 4 }, [block()]) as Body
    expect(upper.at.y).to.equal(4)
    expect(anchorPoint(upper, 'south').y).to.equal(3.5)
  })

  it('takes along what stands on a slope when it gets steeper', function () {
    const items: Item[] = [slope()]
    const body = { ...newItem('block', { x: 3, y: 2.3 }, items), id: 1 } as Body
    items.push(body)
    for (const name of ['weight', 'normal', 'friction'] as const) {
      items.push(...quickForce(name, body, items, LOOK))
    }
    const [weight, normal, friction] = items.slice(2) as Force[]
    expect([weight.angle, normal.angle, friction.angle]).to.deep.equal([
      270, 120, 30,
    ])
    expect(normal.length).to.be.closeTo(1.8 * Math.cos(Math.PI / 6), 0.01)
    expect(friction.length).to.be.closeTo(0.9, 0.01)

    const after = putItem(items, slope({ angle: 45 }))
    const moved = byId<Body>(after, 1)
    expect(moved.angle).to.equal(45)
    const foot = anchorPoint(moved, 'south')
    expect(foot.y).to.be.closeTo(foot.x, 0.02)
    const angles = (after.slice(2) as Force[]).map(({ angle }) => angle)
    expect(angles).to.deep.equal([270, 135, 45])
    const lengths = (after.slice(2) as Force[]).map(({ length }) => length)
    expect(lengths[0]).to.equal(1.8)
    expect(lengths[1]).to.be.closeTo(1.8 * Math.SQRT1_2, 0.01)
    expect(lengths[2]).to.be.closeTo(1.8 * Math.SQRT1_2, 0.01)
  })

  it('mirrors what stands on a slope with it', function () {
    const items = STARTERS[0].items
    const incline = items[0]
    if (incline.kind !== 'incline') throw new Error()
    const after = putItem(items, { ...incline, at: { x: 6, y: 0 }, flip: true })
    const angles = after.flatMap(item =>
      item.kind === 'force' ? [item.angle] : []
    )
    expect(angles).to.deep.equal([270, 60, 150])
    expect(after.find(item => item.kind === 'block')).to.include({ angle: -30 })
  })

  it('keeps the rope along the slope when the angle changes', function () {
    const items = STARTERS[6].items
    const incline = items[0]
    if (incline.kind !== 'incline') throw new Error()
    const after = putItem(items, { ...incline, angle: 40 })
    const rope = after.find(item => item.kind === 'rope') as Link
    const path = linkPath(after, rope)!
    expect(path.arc!.start).to.be.closeTo(130, 1)
    // the other mass hangs straight down
    expect(path.b.x).to.be.closeTo(path.arc!.centre.x + path.arc!.radius, 0.03)
  })

  it('moves what hangs on a pulley with it', function () {
    const items = STARTERS[1].items
    const wheel = items.find(item => item.kind === 'pulley') as Body
    const after = moveItem(items, wheel.id, 1, 0)
    const blocks = (all: Item[]) =>
      all.flatMap(item => (item.kind === 'block' ? [item.at.x] : []))
    expect(blocks(after)).to.deep.equal(blocks(items).map(x => x + 1))
  })

  it('moves a beam with its loads and supports', function () {
    const items = STARTERS[5].items
    const rod = items.find(item => item.kind === 'rod')!
    const after = moveItem(items, rod.id, 0, 1)
    expect(after.find(item => item.kind === 'pin')).to.deep.include({
      at: { x: 0, y: 3 },
    })
    for (const item of after) {
      if (item.kind === 'force') expect(item.at).to.include({ y: 3 })
    }
    // a support slides along and leaves the beam where it is
    const roller = items.find(item => item.kind === 'roller')!
    const slid = dragItem(items, roller.id, { x: 6, y: 2 })
    expect(byId<Item>(slid, roller.id)).to.deep.include({ at: { x: 6, y: 2 } })
    expect(byId<Link>(slid, rod.id).b).to.deep.equal({ x: 8, y: 2 })
  })

  it('starts arrows at the centre or the edge of a body', function () {
    const items = [block()]
    expect(snapSpot({ x: 3.1, y: 3 }, items, 'force')).to.deep.equal({
      of: 1,
      anchor: 'center',
    })
    expect(snapSpot({ x: 3.95, y: 3.1 }, items, 'force')).to.deep.equal({
      of: 1,
      anchor: 'east',
    })
    expect(snapSpot({ x: 6.1, y: 3.1 }, items, 'force')).to.deep.equal({
      x: 6,
      y: 3,
    })
  })

  it('gives an arrow a round direction, or that of its slope', function () {
    const body = block({ angle: 37 })
    const from = { of: 1, anchor: 'center' } as const
    const towards = (angle: number, items: Item[]) =>
      newForce(
        from,
        {
          x: 3 + 2 * Math.cos((angle * Math.PI) / 180),
          y: 3 + 2 * Math.sin((angle * Math.PI) / 180),
        },
        items,
        LOOK
      )!
    expect(towards(88, [block()]).angle).to.equal(90)
    expect(towards(125, [body]).angle).to.equal(127)
    expect(towards(52, [block()]).angle).to.equal(52)
    expect(towards(52, [block()]).length).to.equal(2)
    expect(newForce(from, { x: 3.1, y: 3 }, [block()], LOOK)).to.equal(null)
  })

  it('resolves a weight into its parts on the slope', function () {
    const items = STARTERS[0].items
    const weight = items.find(
      item => item.kind === 'force' && item.label === 'mg'
    ) as Force
    const [along, across] = components(weight, items)
    expect(along).to.include({ angle: 210, label: 'mg\\sin\\theta' })
    expect(along.length).to.be.closeTo(0.9, 0.001)
    expect(across).to.include({ angle: 300, label: 'mg\\cos\\theta' })
    expect(across.length).to.be.closeTo(1.56, 0.001)
  })

  it('resolves a slanted force into level and upright parts', function () {
    const slanted = force({ angle: 120, length: 2, label: '\\vec F_1' })
    const [x, y] = components(slanted, [block(), slanted])
    expect(x).to.include({ angle: 180, length: 1 })
    expect(y).to.include({ angle: 90, length: 1.73 })
    expect(components(force(), [block()])).to.deep.equal([])
    const plain = components(force({ angle: 30, label: 'F' }), [block()])
    expect(plain.map(({ label }) => label)).to.deep.equal(['F_x', 'F_y'])
  })

  it('draws tension along each rope, away from the body', function () {
    const items = STARTERS[6].items
    const [first, second] = items.filter(
      (item): item is Body => item.kind === 'block'
    )
    expect(quickForce('tension', first, items, LOOK)[0].angle).to.be.closeTo(
      30,
      0.5
    )
    expect(quickForce('tension', second, items, LOOK)[0].angle).to.be.closeTo(
      90,
      0.5
    )
  })

  it('keeps tension along its rope when the slope changes', function () {
    const items = [...STARTERS[6].items]
    const body = items.find(item => item.kind === 'block') as Body
    const incline = items[0]
    if (incline.kind !== 'incline') throw new Error()
    const [tension] = quickForce('tension', body, items, LOOK)
    const after = putItem([...items, tension], { ...incline, angle: 40 })
    expect(byId<Force>(after, tension.id).angle).to.be.closeTo(40, 1)
  })

  it('does not add the same force twice', function () {
    const items: Item[] = [block()]
    const once = addForces(items, quickForce('weight', block(), items, LOOK))
    expect(addForces(once, quickForce('weight', block(), once, LOOK))).to.equal(
      once
    )
  })

  it('removes the arrows and ropes of a body with it', function () {
    const items = [
      block(),
      pulley(),
      force(),
      link({ of: 1, anchor: 'auto' }, { x: 0, y: 0 }),
    ]
    expect(removeItem(items, 1).map(({ id }) => id)).to.deep.equal([5])
  })

  it('makes lines from two points, and nothing from one', function () {
    expect(
      newLine('floor', { x: 5, y: 1 }, { x: 1, y: 2 }, [])
    ).to.deep.include({ at: { x: 1, y: 1 }, length: 4 })
    expect(newLine('wall', { x: 5, y: 1 }, { x: 5, y: 1 }, [])).to.equal(null)
    expect(newLine('rope', { x: 5, y: 1 }, { x: 5, y: 1 }, [])).to.equal(null)
  })

  it('finds the angle between two lines', function () {
    const items = [
      link({ x: 1, y: 1 }, { x: 5, y: 1 }),
      link({ x: 1, y: 1 }, { x: 4, y: 4 }, { id: 8 }),
    ]
    expect(newItem('angle', { x: 1.1, y: 1 }, items)).to.deep.include({
      at: { x: 1, y: 1 },
      start: 0,
      end: 45,
    })
    expect(newItem('angle', { x: 0, y: 0 }, [slope()])).to.deep.include({
      start: 0,
      end: 30,
    })
  })

  it('snaps to corners, then to lines, then to the grid', function () {
    const [, top] = inclineCorners(slope())
    expect(snapPoint({ x: 5.9, y: 3.4 }, [slope()])).to.deep.equal(top)
    const on = snapPoint({ x: 3, y: 1.8 }, [slope()])
    expect(on.y).to.be.closeTo(on.x * Math.tan(Math.PI / 6), 0.01)
    expect(snapPoint({ x: 3.1, y: 7.1 }, [slope()])).to.deep.equal({
      x: 3,
      y: 7,
    })
  })

  it('selects an arrow before the body under it', function () {
    const items = [block(), force()]
    expect(itemAt({ x: 3, y: 2.7 }, items)?.id).to.equal(4)
    expect(itemAt({ x: 3.6, y: 3.2 }, items)?.id).to.equal(1)
    expect(itemAt({ x: 9, y: 9 }, items)).to.equal(null)
  })

  it('changes an arrow by its tip and a block by its corner', function () {
    const items: Item[] = [block(), force()]
    const after = dragHandle(items, items[1], 'end', { x: 5, y: 3.05 })
    expect(byId<Force>(after, 4)).to.include({ angle: 0, length: 2 })
    const bigger = dragHandle(items, items[0], 'size', { x: 4.5, y: 4.5 })
    expect(byId<Body>(bigger, 1)).to.deep.include({
      width: 3,
      height: 2,
      at: { x: 3, y: 3.5 },
    })
  })
})
