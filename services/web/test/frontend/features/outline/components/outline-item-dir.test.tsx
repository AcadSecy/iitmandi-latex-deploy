import { expect } from 'chai'
import { cleanup, render, screen } from '@testing-library/react'
import OutlineItem from '@/features/outline/components/outline-item'

describe('OutlineItem text direction', function () {
  afterEach(function () {
    cleanup()
  })

  it('uses auto direction for heading titles', function () {
    render(
      <OutlineItem
        outlineItem={{
          title: 'مقدمة (1)',
          line: 1,
          level: 1,
        }}
        jumpToLine={() => {}}
      />
    )

    expect(
      screen.getByRole('button', { name: 'مقدمة (1)' }).getAttribute('dir')
    ).to.equal('auto')
  })
})
