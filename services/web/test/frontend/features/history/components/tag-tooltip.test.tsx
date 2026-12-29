import { expect } from 'chai'
import sinon from 'sinon'
import { render, screen } from '@testing-library/react'
import TagTooltip from '@/features/history/components/change-list/tag-tooltip'
import * as historyContext from '@/features/history/context/history-context'
import * as editorContext from '@/shared/context/editor-context'
import * as permissionsContext from '@/features/ide-react/context/permissions-context'
import * as splitTestContext from '@/shared/context/split-test-context'
import type { LoadedLabel } from '@/features/history/services/types/label'

describe('<TagTooltip />', function () {
  const ownLabel: LoadedLabel = {
    id: 'label-1',
    comment: 'Draft 1',
    version: 5,
    user_id: 'user-1',
    user_display_name: 'Student A',
    created_at: '2026-12-28T18:30:00.000Z',
    lastUpdatedTimestamp: null,
  }

  beforeEach(function () {
    sinon.stub(historyContext, 'useHistoryContext').returns({
      projectId: 'project-1',
      labels: [ownLabel],
      updatesInfo: { updates: [] },
      setUpdatesInfo: sinon.stub(),
      setLabels: sinon.stub(),
      labelsOnly: false,
      setLabelsOnly: sinon.stub(),
      selection: {
        updateRange: null,
        comparing: false,
        files: [],
        previouslySelectedPathname: null,
      },
      setSelection: sinon.stub(),
      resetSelection: sinon.stub(),
      fetchNextBatchOfUpdates: sinon.stub(),
      loadingFileDiffs: false,
      userHasFullFeature: true,
      currentUserIsOwner: false,
    } as any)
    sinon.stub(editorContext, 'useEditorContext').returns({
      isProjectOwner: false,
    } as any)
    sinon.stub(splitTestContext, 'useFeatureFlag').returns(false)
  })

  afterEach(function () {
    sinon.restore()
  })

  it('hides the delete button on the current user label when the user only has view rights', function () {
    sinon.stub(permissionsContext, 'usePermissionsContext').returns({
      read: true,
      write: false,
      admin: false,
      comment: true,
      resolveOwnComments: false,
      resolveAllComments: false,
      trackedWrite: false,
      labelVersion: false,
    })

    render(
      <TagTooltip showTooltip={false} currentUserId="user-1" label={ownLabel} />
    )

    expect(screen.queryByRole('button', { name: /delete/i })).to.equal(null)
  })

  it('shows the delete button on the current user label when the user can label versions', function () {
    sinon.stub(permissionsContext, 'usePermissionsContext').returns({
      read: true,
      write: false,
      admin: false,
      comment: true,
      resolveOwnComments: true,
      resolveAllComments: false,
      trackedWrite: true,
      labelVersion: true,
    })

    render(
      <TagTooltip showTooltip={false} currentUserId="user-1" label={ownLabel} />
    )

    expect(screen.getByRole('button', { name: /delete/i })).to.exist
  })
})
