import { expect } from 'chai'
import getChildrenLines, {
  containsOutlineLine,
} from '@/features/outline/util/get-children-lines'
import type { OutlineItemData } from '@/features/ide-react/types/outline'

const tree: OutlineItemData[] = [
  {
    level: 4,
    line: 1,
    title: 'One',
    children: [
      {
        level: 5,
        line: 5,
        title: 'One.A',
        children: [{ level: 6, line: 8, title: 'One.A.i' }],
      },
      { level: 5, line: 12, title: 'One.B' },
    ],
  },
  {
    level: 4,
    line: 20,
    title: 'Two',
    children: [{ level: 5, line: 25, title: 'Two.A' }],
  },
]

describe('outline children line helpers', function () {
  it('returns all descendant lines in post-order like before', function () {
    expect(getChildrenLines(undefined)).to.deep.equal([])
    expect(getChildrenLines(tree)).to.deep.equal([8, 5, 12, 1, 25, 20])
  })

  it('finds a line at any depth', function () {
    expect(containsOutlineLine(undefined, 1)).to.equal(false)
    expect(containsOutlineLine([], 1)).to.equal(false)
    expect(containsOutlineLine(tree, 8)).to.equal(true)
    expect(containsOutlineLine(tree, 25)).to.equal(true)
    expect(containsOutlineLine(tree, 999)).to.equal(false)
  })

  it('matches getChildrenLines().includes() on a deep nested outline', function () {
    let deep: OutlineItemData = { level: 9, line: 50, title: 'Leaf हिंदी' }
    for (let i = 49; i >= 1; i--) {
      deep = { level: 4, line: i, title: `Node ${i}`, children: [deep] }
    }
    const all = getChildrenLines([deep])
    expect(all).to.have.length(50)
    expect(all[0]).to.equal(50)
    expect(all[49]).to.equal(1)
    for (const line of [0, 1, 25, 50, 51]) {
      expect(containsOutlineLine([deep], line)).to.equal(all.includes(line))
    }
  })
})
