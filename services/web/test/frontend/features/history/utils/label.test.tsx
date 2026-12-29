import { expect } from 'chai'
import sinon from 'sinon'
import { render } from '@testing-library/react'
import {
  getVersionWithLabels,
  loadLabels,
} from '@/features/history/utils/label'
import HistoryDropdownContent from '@/features/history/components/change-list/dropdown/history-dropdown-content'
import * as historyContext from '@/features/history/context/history-context'
import * as permissionsContext from '@/features/ide-react/context/permissions-context'
import * as splitTestContext from '@/shared/context/split-test-context'
import * as layoutContext from '@/shared/context/layout-context'
import * as editorManagerContext from '@/features/ide-react/context/editor-manager-context'
import * as fileTreeDataContext from '@/shared/context/file-tree-data-context'
import * as errorBoundary from 'react-error-boundary'

describe('history labels with no updates', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('does not produce a pseudo label with version null or NaN when there are no updates', function () {
    const loaded = loadLabels([], [])
    expect(loaded).to.deep.equal([])
    expect(getVersionWithLabels(loaded)).to.deep.equal([])
  })

  it('renders HistoryDropdownContent without crashing when updates is empty', function () {
    sinon.stub(historyContext, 'useHistoryContext').returns({
      projectId: 'project-1',
      selection: {
        updateRange: null,
        comparing: false,
        files: [],
        previouslySelectedPathname: null,
      },
      updatesInfo: {
        updates: [],
        visibleUpdateCount: null,
        atEnd: true,
        freeHistoryLimitHit: false,
        nextBeforeTimestamp: undefined,
        loadingState: 'ready',
      },
    } as any)
    sinon.stub(permissionsContext, 'usePermissionsContext').returns({
      read: true,
      write: true,
      admin: true,
      comment: true,
      resolveOwnComments: true,
      resolveAllComments: true,
      trackedWrite: true,
      labelVersion: true,
    })
    sinon.stub(splitTestContext, 'useSplitTestContext').returns({
      splitTestVariants: {},
    } as any)
    sinon.stub(splitTestContext, 'useFeatureFlag').returns(false)
    sinon.stub(layoutContext, 'useLayoutContext').returns({
      restoreView: sinon.stub(),
    } as any)
    sinon.stub(editorManagerContext, 'useEditorManagerContext').returns({
      openDocWithId: sinon.stub(),
      openFileWithId: sinon.stub(),
    } as any)
    sinon.stub(fileTreeDataContext, 'useFileTreeData').returns({
      fileTreeData: {
        _id: 'root',
        name: 'rootFolder',
        docs: [],
        fileRefs: [],
        folders: [],
      },
    } as any)
    sinon.stub(errorBoundary, 'useErrorBoundary').returns({
      showBoundary: sinon.stub(),
    } as any)

    const { container } = render(
      <HistoryDropdownContent
        projectId="project-1"
        version={1}
        endTimestamp={1000}
        closeDropdownForItem={sinon.stub()}
      />
    )

    expect(
      container.querySelector('a[href="/project/project-1/version/1/zip"]')
    ).to.exist
  })
})
