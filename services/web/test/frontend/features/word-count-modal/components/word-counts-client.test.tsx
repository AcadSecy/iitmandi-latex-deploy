import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import { WordCountsClient } from '@/features/word-count-modal/components/word-counts-client'

describe('<WordCountsClient /> narrow phone layout', function () {
  it('wraps the table in table-responsive and avoids fixed pixel widths wider than a 360px phone', function () {
    render(
      <WordCountsClient
        data={{
          encode: 'utf-8',
          outside: 0,
          elements: 0,
          errors: 0,
          textWords: 1200,
          textCharacters: 7400,
          headWords: 30,
          headCharacters: 180,
          abstractWords: 80,
          abstractCharacters: 500,
          captionWords: 20,
          captionCharacters: 110,
          footnoteWords: 10,
          footnoteCharacters: 60,
          otherWords: 5,
          otherCharacters: 25,
          headers: 4,
          mathInline: 12,
          mathDisplay: 3,
          messages: '',
        }}
      />
    )

    const table = screen.getByRole('table')
    expect(table.closest('.table-responsive')).to.not.be.null

    const fixedWidths = [...table.querySelectorAll('th, td')].reduce(
      (sum, cell) => sum + (parseFloat((cell as HTMLElement).style.width) || 0),
      0
    )
    expect(fixedWidths).to.be.at.most(312)
  })
})
