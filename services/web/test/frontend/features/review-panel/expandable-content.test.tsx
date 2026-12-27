import { expect } from 'chai'
import { cleanup, render } from '@testing-library/react'
import { ExpandableContent } from '@/features/review-panel/components/review-panel-expandable-content'

describe('ExpandableContent', function () {
  afterEach(function () {
    cleanup()
  })

  it('uses auto direction for Urdu, Arabic and mixed text', function () {
    const { container } = render(
      <ExpandableContent content="مقدمة (1) हिंदी" />
    )
    const content = container.querySelector('.review-panel-expandable-content')
    expect(content?.getAttribute('dir')).to.equal('auto')
  })

  it('does not split a Devanagari conjunct or surrogate pair when truncating', function () {
    const text = 'अक्ष\u200dत्र'
    const { container } = render(
      <ExpandableContent content={text} contentLimit={4} />
    )
    const content = container.querySelector('.review-panel-expandable-content')
    expect(content?.textContent).to.equal('अ...')

    cleanup()
    const pair = 'ab\uD801\uDC37cd'
    const res = render(<ExpandableContent content={pair} contentLimit={3} />)
    const pairEl = res.container.querySelector(
      '.review-panel-expandable-content'
    )
    expect(pairEl?.textContent).to.equal('ab...')
  })
})
