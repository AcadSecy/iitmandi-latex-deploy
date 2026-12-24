import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import CreateTagModal from '../../../../../../frontend/js/features/project-list/components/modals/create-tag-modal'
import { EditTagModal } from '../../../../../../frontend/js/features/project-list/components/modals/edit-tag-modal'
import { ManageTagModal } from '../../../../../../frontend/js/features/project-list/components/modals/manage-tag-modal'
import {
  renderWithProjectListContext,
  resetProjectListContextFetch,
} from '../../helpers/render-with-context'

const tags = [
  { _id: 'tag-1', user_id: 'fake_user', name: 'Thesis', project_ids: [] },
  { _id: 'tag-2', user_id: 'fake_user', name: 'Papers', project_ids: [] },
]

describe('the colours in the tag dialogs', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-tags', tags)
  })

  afterEach(function () {
    resetProjectListContextFetch()
  })

  const dialogs: [string, () => React.ReactElement][] = [
    [
      'create',
      () => (
        <CreateTagModal
          id="c"
          show
          onCreate={sinon.stub()}
          onClose={() => {}}
        />
      ),
    ],
    [
      'edit',
      () => (
        <EditTagModal
          id="e"
          tag={tags[1]}
          onEdit={sinon.stub()}
          onClose={() => {}}
        />
      ),
    ],
    [
      'manage',
      () => (
        <ManageTagModal
          id="m"
          tag={tags[1]}
          onEdit={sinon.stub()}
          onDelete={sinon.stub()}
          onClose={() => {}}
        />
      ),
    ],
  ]

  for (const [name, dialog] of dialogs) {
    describe(`${name} dialog`, function () {
      it('lets a colour be chosen by keyboard, and says which one is', async function () {
        renderWithProjectListContext(dialog())
        const colours = within(screen.getByRole('group', { name: 'Tag color' }))
        const purple = colours.getByRole('button', { name: /^Purple/ })
        fireEvent.keyDown(purple, { key: ' ' })
        await waitFor(() =>
          expect(purple.getAttribute('aria-pressed')).to.equal('true')
        )
        expect(
          colours
            .getAllByRole('button')
            .filter(button => button.getAttribute('aria-pressed') === 'true')
        ).to.have.length(1)
      })
    })
  }
})
