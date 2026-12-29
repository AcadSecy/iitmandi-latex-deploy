import { expect } from 'chai'
import { positionItems } from '@/features/review-panel/utils/position-items'

describe('positionItems', function () {
  afterEach(function () {
    positionItems.cancel()
  })

  it('still positions and shows items when previousFocusedItemIndex is past the end', function () {
    const container = document.createElement('div')
    for (let i = 0; i < 2; i++) {
      const entry = document.createElement('div')
      entry.className = 'review-panel-entry'
      entry.dataset.pos = String(i * 10)
      entry.dataset.top = String(i * 100)
      entry.style.visibility = 'hidden'
      container.appendChild(entry)
    }

    positionItems(container, 14, 'doc-1')
    const result = positionItems.flush()

    expect(result).to.deep.equal({ docId: 'doc-1', activeItemIndex: 1 })
    const entries = Array.from(
      container.querySelectorAll<HTMLDivElement>('.review-panel-entry')
    )
    expect(entries.map(el => el.style.visibility)).to.deep.equal([
      'visible',
      'visible',
    ])
    expect(entries.every(el => el.style.top.endsWith('px'))).to.equal(true)
  })
})
