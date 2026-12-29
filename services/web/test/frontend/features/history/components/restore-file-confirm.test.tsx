import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import ToolbarRestoreFileToVersionButton from '@/features/history/components/diff-view/toolbar/toolbar-restore-file-to-version-button'
import * as historyContext from '@/features/history/context/history-context'
import * as useRestoreSelectedFileModule from '@/features/history/context/hooks/use-restore-selected-file'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { formatTime } from '@/features/utils/format-date'

const OCT_4_TS = Date.UTC(2026, 9, 4, 10, 0, 0)
const OCT_10_TS = Date.UTC(2026, 9, 10, 15, 30, 0)

function renderButton(selection: any, updates: any[]) {
  sinon.stub(historyContext, 'useHistoryContext').returns({
    updatesInfo: {
      updates,
      visibleUpdateCount: updates.length,
      atEnd: true,
      nextBeforeTimestamp: undefined,
      freeHistoryLimitHit: false,
      loadingState: 'ready',
    },
  } as any)
  sinon
    .stub(useRestoreSelectedFileModule, 'useRestoreSelectedFile')
    .returns({ restoreSelectedFile: sinon.stub(), isLoading: false } as any)

  return render(
    <SplitTestProvider>
      <ToolbarRestoreFileToVersionButton selection={selection} />
    </SplitTestProvider>
  )
}

describe('<ToolbarRestoreFileToVersionButton />', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('shows the deletedAtV update timestamp instead of range toVTimestamp for a removed file', function () {
    const file = {
      pathname: 'chapters/intro.tex',
      operation: 'removed' as const,
      deletedAtV: 4,
      editable: true,
    }
    renderButton(
      {
        selectedFile: file,
        files: [file],
        updateRange: {
          fromV: 1,
          toV: 10,
          fromVTimestamp: Date.UTC(2026, 9, 1, 9, 0, 0),
          toVTimestamp: OCT_10_TS,
        },
        comparing: true,
      },
      [
        {
          fromV: 3,
          toV: 4,
          meta: { end_ts: OCT_4_TS, users: [] },
          labels: [],
          pathnames: ['chapters/intro.tex'],
          project_ops: [],
        },
      ]
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Restore this version' })
    )
    const oct4Date = formatTime(OCT_4_TS, 'Do MMMM')
    const oct4Time = formatTime(OCT_4_TS, 'h:mm a')
    screen.getByText(
      `Your current file will restore to the version from ${oct4Date} at ${oct4Time}.`
    )
    const oct10Date = formatTime(OCT_10_TS, 'Do MMMM')
    expect(screen.queryByText(new RegExp(oct10Date))).to.be.null
  })

  it('does not show the wrong range end timestamp when the deletedAtV update is not loaded', function () {
    const file = {
      pathname: 'chapters/intro.tex',
      operation: 'removed' as const,
      deletedAtV: 4,
      editable: true,
    }
    renderButton(
      {
        selectedFile: file,
        files: [file],
        updateRange: {
          fromV: 1,
          toV: 10,
          fromVTimestamp: Date.UTC(2026, 9, 1, 9, 0, 0),
          toVTimestamp: OCT_10_TS,
        },
        comparing: true,
      },
      []
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Restore this version' })
    )
    screen.getByText(
      'Your file will be restored to its state just before it was deleted.'
    )
    const oct10Date = formatTime(OCT_10_TS, 'Do MMMM')
    expect(screen.queryByText(new RegExp(oct10Date))).to.be.null
  })

  it('keeps showing range toVTimestamp when restoring a file that was not removed', function () {
    const file = {
      pathname: 'main.tex',
      operation: 'edited' as const,
    }
    renderButton(
      {
        selectedFile: file,
        files: [file],
        updateRange: {
          fromV: 1,
          toV: 10,
          fromVTimestamp: Date.UTC(2026, 9, 1, 9, 0, 0),
          toVTimestamp: OCT_10_TS,
        },
        comparing: true,
      },
      []
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Restore this version' })
    )
    const oct10Date = formatTime(OCT_10_TS, 'Do MMMM')
    const oct10Time = formatTime(OCT_10_TS, 'h:mm a')
    screen.getByText(
      `Your current file will restore to the version from ${oct10Date} at ${oct10Time}.`
    )
  })
})
