import { expect } from 'chai'
import sinon from 'sinon'
import { act, renderHook } from '@testing-library/react'
import useAddOrRemoveLabels from '@/features/history/hooks/use-add-or-remove-labels'
import * as historyContext from '@/features/history/context/history-context'
import type { Label } from '@/features/history/services/types/label'

describe('useAddOrRemoveLabels', function () {
  const labelA: Label = {
    id: 'label-a',
    comment: 'first',
    version: 3,
    user_id: 'user-1',
    user_display_name: 'Student A',
    created_at: '2026-12-28T18:30:00.000Z',
    lastUpdatedTimestamp: null,
  }
  const labelB: Label = {
    id: 'label-b',
    comment: 'second',
    version: 3,
    user_id: 'user-1',
    user_display_name: 'Student A',
    created_at: '2026-12-28T18:35:00.000Z',
    lastUpdatedTimestamp: null,
  }

  let resetSelection: sinon.SinonStub
  let setUpdatesInfo: sinon.SinonStub
  let setLabels: sinon.SinonStub

  beforeEach(function () {
    resetSelection = sinon.stub()
    setUpdatesInfo = sinon.stub()
    setLabels = sinon.stub()
  })

  afterEach(function () {
    sinon.restore()
  })

  function stubContext(opts: {
    labelsOnly: boolean
    labels: Label[]
    selectedToV: number
  }) {
    sinon.stub(historyContext, 'useHistoryContext').returns({
      updatesInfo: {
        updates: [
          {
            fromV: 4,
            toV: 5,
            meta: { users: [], start_ts: 2000, end_ts: 2000 },
            labels: [],
            pathnames: ['main.tex'],
            project_ops: [],
          },
          {
            fromV: 2,
            toV: 3,
            meta: { users: [], start_ts: 1000, end_ts: 1000 },
            labels: opts.labels,
            pathnames: ['main.tex'],
            project_ops: [],
          },
        ],
        visibleUpdateCount: null,
        atEnd: true,
        freeHistoryLimitHit: false,
        nextBeforeTimestamp: undefined,
        loadingState: 'ready',
      },
      setUpdatesInfo,
      labels: opts.labels,
      setLabels,
      labelsOnly: opts.labelsOnly,
      selection: {
        updateRange: {
          fromV: opts.selectedToV - 1,
          toV: opts.selectedToV,
          fromVTimestamp: 1000,
          toVTimestamp: 1000,
        },
        comparing: false,
        files: [],
        previouslySelectedPathname: 'main.tex',
      },
      resetSelection,
    } as any)
  }

  it('keeps the selected version when deleting a label in all history view', function () {
    stubContext({ labelsOnly: false, labels: [labelA], selectedToV: 3 })
    const { result } = renderHook(() => useAddOrRemoveLabels())

    act(() => {
      result.current.removeUpdateLabel(labelA)
    })

    expect(resetSelection).to.not.have.been.called
  })

  it('resets the selection when deleting the last label on the selected version in labels-only view', function () {
    stubContext({ labelsOnly: true, labels: [labelA], selectedToV: 3 })
    const { result } = renderHook(() => useAddOrRemoveLabels())

    act(() => {
      result.current.removeUpdateLabel(labelA)
    })

    expect(resetSelection).to.have.been.calledOnce
  })

  it('keeps the selection when deleting one of two labels on the selected version in labels-only view', function () {
    stubContext({ labelsOnly: true, labels: [labelA, labelB], selectedToV: 3 })
    const { result } = renderHook(() => useAddOrRemoveLabels())

    act(() => {
      result.current.removeUpdateLabel(labelA)
    })

    expect(resetSelection).to.not.have.been.called
  })
})
