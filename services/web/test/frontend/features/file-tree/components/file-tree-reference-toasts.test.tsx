import { expect } from 'chai'
import sinon from 'sinon'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GlobalToasts } from '@/features/ide-react/components/global-toasts'
import {
  EditorManager,
  EditorManagerContext,
} from '@/features/ide-react/context/editor-manager-context'
import { showFileReferenceWarningToast } from '@/features/file-tree/components/file-tree-reference-toasts'

function renderToasts(openDocWithId: sinon.SinonStub) {
  const editorManager = { openDocWithId } as unknown as EditorManager
  return render(
    <EditorManagerContext.Provider value={editorManager}>
      <GlobalToasts />
    </EditorManagerContext.Provider>
  )
}

describe('file-tree reference warning toast', function () {
  it('shows old and new path and opens a single referring file at the line', async function () {
    const openDocWithId = sinon.stub().resolves()
    renderToasts(openDocWithId)

    act(() => {
      showFileReferenceWarningToast({
        oldPath: 'intro.tex',
        newPath: 'background.tex',
        references: [
          {
            docId: 'main-id',
            path: 'main.tex',
            line: 12,
            oldPath: 'intro.tex',
            newPath: 'background.tex',
          },
        ],
      })
    })

    expect(
      screen.getByText(
        'intro.tex is now background.tex, but main.tex (line 12) still uses the old path.'
      )
    ).to.exist

    await userEvent.click(
      screen.getByRole('button', { name: 'Open main.tex at line 12' })
    )
    expect(openDocWithId).to.have.been.calledOnceWithExactly('main-id', {
      gotoLine: 12,
    })
  })

  it('caps multiple referring files at 3 and reports the remainder', async function () {
    const openDocWithId = sinon.stub().resolves()
    renderToasts(openDocWithId)

    act(() => {
      showFileReferenceWarningToast({
        oldPath: 'fig.png',
        newPath: 'images/fig.png',
        references: [1, 2, 3, 4, 5].map(n => ({
          docId: `doc-${n}`,
          path: `ch${n}.tex`,
          line: n * 2,
          oldPath: 'fig.png',
          newPath: 'images/fig.png',
        })),
      })
    })

    expect(
      screen.getByText(
        'fig.png is now images/fig.png, but it is still used in:'
      )
    ).to.exist
    expect(screen.getAllByRole('button', { name: /^Open / })).to.have.lengthOf(
      3
    )
    expect(screen.getByText('And 2 more files.')).to.exist

    await userEvent.click(
      screen.getByRole('button', { name: 'Open ch2.tex at line 4' })
    )
    expect(openDocWithId).to.have.been.calledOnceWithExactly('doc-2', {
      gotoLine: 4,
    })
  })
})
