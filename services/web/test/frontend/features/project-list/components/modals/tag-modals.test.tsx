import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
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

describe('tag dialogs', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-tags', tags)
    fetchMock.post('express:/tag', { _id: 'tag-3', name: 'New' }, { delay: 20 })
    fetchMock.post('express:/tag/:tagId/edit', 204)
  })

  afterEach(function () {
    resetProjectListContextFetch()
  })

  const type = (value: string) => {
    const field = screen.getByRole('textbox')
    fireEvent.change(field, { target: { value } })
    return field.closest('form')!
  }
  const saved = () =>
    fetchMock.callHistory
      .calls()
      .filter(call => /\/tag(\/|$)/.test(call.url))
      .map(call => JSON.parse(call.options.body as string).name)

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
    describe(name, function () {
      it('says why a name cannot be used, and Enter does not send it', async function () {
        renderWithProjectListContext(dialog())
        fireEvent.submit(type('x'.repeat(51)))
        screen.getByText(/cannot exceed 50 characters/)
        fireEvent.submit(type(' Thesis '))
        screen.getByText(/already exists/)
        fireEvent.submit(type('   '))
        const save = screen.getByRole('button', { name: /^(Create|Save)$/ })
        expect((save as HTMLButtonElement).disabled).to.equal(true)
        expect(saved()).to.deep.equal([])
      })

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

      it('sends a good name once, without the spaces around it', async function () {
        renderWithProjectListContext(dialog())
        const form = type(' Lab notes ')
        fireEvent.submit(form)
        fireEvent.submit(form)
        await waitFor(() => expect(saved()).to.have.length.above(0))
        expect(saved()).to.deep.equal(['Lab notes'])
      })
    })
  }
})
