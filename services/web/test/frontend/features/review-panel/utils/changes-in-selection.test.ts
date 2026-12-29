import { expect } from 'chai'
import { EditorSelection } from '@codemirror/state'
import { numberOfChangesInSelection } from '@/features/review-panel/utils/changes-in-selection'
import type { Ranges } from '@/features/review-panel/context/ranges-context'
import type { UserId } from '@ol-types/user'

const user = 'user-1' as UserId

describe('numberOfChangesInSelection', function () {
  const replacementRanges: Ranges = {
    docId: 'doc-1',
    changes: [
      {
        id: 'ins-1',
        op: { p: 4, i: 'quux' },
        metadata: { user_id: user, ts: new Date('2025-01-01T00:00:00.000Z') },
      },
      {
        id: 'del-1',
        op: { p: 8, d: 'bar' },
        metadata: { user_id: user, ts: new Date('2025-01-01T00:00:00.000Z') },
      },
    ],
    comments: [],
  }

  it('counts an aggregated replacement once when both halves are selected', function () {
    expect(
      numberOfChangesInSelection(replacementRanges, EditorSelection.range(4, 9))
    ).to.equal(1)
  })

  it('counts the deletion when only the deletion half of a replacement is selected', function () {
    expect(
      numberOfChangesInSelection(replacementRanges, EditorSelection.range(8, 9))
    ).to.equal(1)
  })

  it('counts the deletion plus subsequent changes when the insert half is outside the selection', function () {
    const ranges: Ranges = {
      ...replacementRanges,
      changes: [
        ...replacementRanges.changes,
        {
          id: 'ins-2',
          op: { p: 10, i: '!' },
          metadata: { user_id: user, ts: new Date('2025-01-01T00:00:00.000Z') },
        },
      ],
    }
    expect(
      numberOfChangesInSelection(ranges, EditorSelection.range(8, 11))
    ).to.equal(2)
  })
})
