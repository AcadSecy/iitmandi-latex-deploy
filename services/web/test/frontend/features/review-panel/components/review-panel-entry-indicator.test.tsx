import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import { EntryIndicator } from '@/features/review-panel/components/review-panel-entry-indicator'

describe('<EntryIndicator />', function () {
  it('has a name and opens with the keyboard', function () {
    const open = sinon.stub()
    render(<EntryIndicator type="comment" handleOpen={open} />)
    const mark = screen.getByRole('button', { name: 'Comment' })
    fireEvent.keyDown(mark, { key: 'a' })
    expect(open).not.to.have.been.called
    fireEvent.keyDown(mark, { key: 'Enter' })
    fireEvent.keyDown(mark, { key: ' ' })
    expect(open).to.have.been.calledTwice
  })

  it('names the mark of a suggested change', function () {
    render(<EntryIndicator type="edit" />)
    screen.getByRole('button', { name: 'Change' })
  })
})
