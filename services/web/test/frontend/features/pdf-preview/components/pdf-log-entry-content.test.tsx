import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import PdfLogEntryContent from '@/features/pdf-preview/components/pdf-log-entry-content'
import { LogEntry } from '@/features/pdf-preview/util/types'

const RAW = 'LaTeX Warning: Something that has no explanation on input line 5.'

describe('<PdfLogEntryContent />', function () {
  it('shows the message as the log has it when there is nothing else', function () {
    render(
      <PdfLogEntryContent rawContent="" logEntry={{ raw: RAW } as LogEntry} />
    )
    screen.getByText(RAW)
  })

  it('leaves it out when there is an explanation', function () {
    render(
      <PdfLogEntryContent
        rawContent=""
        formattedContent={<>Put the figure higher up.</>}
        logEntry={{ raw: RAW } as LogEntry}
      />
    )
    screen.getByText('Put the figure higher up.')
    expect(screen.queryByText(RAW)).to.equal(null)
  })
})
