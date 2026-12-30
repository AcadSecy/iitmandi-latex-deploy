import { expect } from 'chai'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import { useEffect } from 'react'
import TagsDropdown from '../../../../../../../../frontend/js/features/project-list/components/table/project-tools/buttons/tags-dropdown'
import { useProjectListContext } from '../../../../../../../../frontend/js/features/project-list/context/project-list-context'
import {
  renderWithProjectListContext,
  resetProjectListContextFetch,
} from '../../../../helpers/render-with-context'
import {
  archiveableProject,
  copyableProject,
} from '../../../../fixtures/projects-data'

function TagsDropdownWithSelection({
  projectIds,
  showAll = false,
}: {
  projectIds: string[]
  showAll?: boolean
}) {
  const {
    toggleSelectedProject,
    selectedProjects,
    tags,
    showAllProjects,
    hiddenProjectsCount,
  } = useProjectListContext()

  useEffect(() => {
    if (showAll && hiddenProjectsCount > 0) {
      showAllProjects()
    }
  }, [showAll, hiddenProjectsCount, showAllProjects])

  useEffect(() => {
    for (const id of projectIds) {
      toggleSelectedProject(id, true)
    }
  }, [projectIds, toggleSelectedProject])

  return (
    <>
      <TagsDropdown />
      <div data-testid="selected-count">{selectedProjects.length}</div>
      <div data-testid="tag-state">
        {tags.map(t => `${t.name}:${(t.project_ids ?? []).length}`).join(',')}
      </div>
    </>
  )
}

const twoProjectIds = [copyableProject.id, archiveableProject.id]
const oneProjectId = [copyableProject.id]
const noProjectIds: string[] = []

describe('<TagsDropdown />', function () {
  afterEach(function () {
    resetProjectListContextFetch()
  })

  it('keeps projects untagged and shows an error when adding a tag fails', async function () {
    window.metaAttributesCache.set('ol-tags', [
      { _id: 'tag-1', name: 'Theses', project_ids: [] },
    ])
    fetchMock.post('express:/tag/tag-1/projects', { status: 500 })

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={twoProjectIds} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('2')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(
      await screen.findByLabelText('Add or remove project from tag Theses')
    )

    await waitFor(
      () =>
        expect(fetchMock.callHistory.called('/tag/tag-1/projects')).to.be.true
    )
    await screen.findByText('Sorry, something went wrong')
    expect(screen.getByTestId('tag-state').textContent).to.equal('Theses:0')
  })

  it('keeps projects tagged and shows an error when removing a tag fails', async function () {
    window.metaAttributesCache.set('ol-tags', [
      {
        _id: 'tag-1',
        name: 'Theses',
        project_ids: twoProjectIds,
      },
    ])
    fetchMock.post('express:/tag/tag-1/projects/remove', { status: 500 })

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={twoProjectIds} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('2')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(
      await screen.findByLabelText('Add or remove project from tag Theses')
    )

    await waitFor(
      () =>
        expect(fetchMock.callHistory.called('/tag/tag-1/projects/remove')).to.be
          .true
    )
    await screen.findByText('Sorry, something went wrong')
    expect(screen.getByTestId('tag-state').textContent).to.equal('Theses:2')
  })

  it('does not call addProjectsToTag when creating a tag with no projects selected', async function () {
    window.metaAttributesCache.set('ol-tags', [])
    fetchMock.post('express:/tag', {
      status: 200,
      body: { _id: 'new-tag', name: 'Batch 2026', project_ids: [] },
    })
    fetchMock.post('express:/tag/new-tag/projects', { status: 204 })

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={noProjectIds} />
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(await screen.findByText('Create new tag'))
    fireEvent.change(screen.getByLabelText('New tag name'), {
      target: { value: 'Batch 2026' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() =>
      expect(screen.getByTestId('tag-state').textContent).to.equal(
        'Batch 2026:0'
      )
    )
    expect(fetchMock.callHistory.called('/tag/new-tag/projects')).to.be.false
  })

  it('adds the created tag without marking projects tagged when assigning fails', async function () {
    window.metaAttributesCache.set('ol-tags', [])
    fetchMock.post('express:/tag', {
      status: 200,
      body: { _id: 'new-tag', name: 'Batch 2026', project_ids: [] },
    })
    fetchMock.post('express:/tag/new-tag/projects', { status: 500 })

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={oneProjectId} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('1')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(await screen.findByText('Create new tag'))
    fireEvent.change(screen.getByLabelText('New tag name'), {
      target: { value: 'Batch 2026' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(
      () =>
        expect(fetchMock.callHistory.called('/tag/new-tag/projects')).to.be.true
    )
    await screen.findByText('Sorry, something went wrong')
    expect(screen.getByTestId('tag-state').textContent).to.equal('Batch 2026:0')
  })

  it('sends only one request on a synchronous double-click', async function () {
    window.metaAttributesCache.set('ol-tags', [
      { _id: 'tag-1', name: 'Theses', project_ids: [] },
    ])
    let resolveReq!: (val: { status: number }) => void
    fetchMock.post(
      'express:/tag/tag-1/projects',
      () =>
        new Promise(resolve => {
          resolveReq = resolve
        })
    )

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={twoProjectIds} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('2')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    const item = await screen.findByLabelText(
      'Add or remove project from tag Theses'
    )
    act(() => {
      fireEvent.click(item)
      fireEvent.click(item)
    })

    await waitFor(() => expect(resolveReq).to.be.a('function'))
    resolveReq({ status: 204 })
    await waitFor(() =>
      expect(screen.getByTestId('tag-state').textContent).to.equal('Theses:2')
    )
    expect(fetchMock.callHistory.calls('/tag/tag-1/projects')).to.have.lengthOf(
      1
    )
  })

  it('handles 100 selected projects when adding a tag', async function () {
    const hundredProjects = Array.from({ length: 100 }, (_, i) => ({
      ...copyableProject,
      id: `proj-${String(i).padStart(3, '0')}`,
      name: `Project ${i}`,
    }))
    const hundredIds = hundredProjects.map(p => p.id)
    window.metaAttributesCache.set('ol-tags', [
      { _id: 'tag-1', name: 'Batch', project_ids: [] },
    ])
    fetchMock.post('express:/tag/tag-1/projects', { status: 204 })

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={hundredIds} showAll />,
      { projects: hundredProjects }
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('100')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(
      await screen.findByLabelText('Add or remove project from tag Batch')
    )
    await waitFor(
      () =>
        expect(fetchMock.callHistory.called('/tag/tag-1/projects')).to.be.true
    )
    await waitFor(() =>
      expect(screen.getByTestId('tag-state').textContent).to.equal('Batch:100')
    )
  })

  it('shows the error modal if the dropdown is closed while the request runs', async function () {
    window.metaAttributesCache.set('ol-tags', [
      { _id: 'tag-1', name: 'Theses', project_ids: [] },
    ])
    let resolveReq!: (val: { status: number }) => void
    fetchMock.post(
      'express:/tag/tag-1/projects',
      () =>
        new Promise(resolve => {
          resolveReq = resolve
        })
    )

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={twoProjectIds} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('2')
    )
    const toggle = screen.getByLabelText('Tags')
    fireEvent.click(toggle)
    fireEvent.click(
      await screen.findByLabelText('Add or remove project from tag Theses')
    )
    await waitFor(() => expect(resolveReq).to.be.a('function'))
    fireEvent.click(toggle)
    resolveReq({ status: 500 })
    await screen.findByText('Sorry, something went wrong')
    expect(screen.getByTestId('tag-state').textContent).to.equal('Theses:0')
  })

  it('keeps text typed into Create new tag when previous tag assign finishes', async function () {
    window.metaAttributesCache.set('ol-tags', [])
    fetchMock.post('express:/tag', {
      status: 200,
      body: { _id: 'new-tag', name: 'Batch 2026', project_ids: [] },
    })
    let resolveAssign!: (val: { status: number }) => void
    fetchMock.post(
      'express:/tag/new-tag/projects',
      () =>
        new Promise(resolve => {
          resolveAssign = resolve
        })
    )

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={oneProjectId} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('1')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(await screen.findByText('Create new tag'))
    fireEvent.change(screen.getByLabelText('New tag name'), {
      target: { value: 'Batch 2026' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(resolveAssign).to.be.a('function'))
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(await screen.findByText('Create new tag'))
    const input = await screen.findByLabelText<HTMLInputElement>('New tag name')
    fireEvent.change(input, { target: { value: 'Second' } })
    resolveAssign({ status: 204 })
    await waitFor(() =>
      expect(screen.getByTestId('tag-state').textContent).to.equal(
        'Batch 2026:1'
      )
    )
    expect(
      screen.getByLabelText<HTMLInputElement>('New tag name').value
    ).to.equal('Second')
  })

  it('disables the newly created tag while assign is in flight so two error dialogs do not stack', async function () {
    window.metaAttributesCache.set('ol-tags', [])
    fetchMock.post('express:/tag', {
      status: 200,
      body: { _id: 'new-tag', name: 'Batch 2026', project_ids: [] },
    })
    let calls = 0
    const resolvers: Array<(val: { status: number }) => void> = []
    fetchMock.post(
      'express:/tag/new-tag/projects',
      () =>
        new Promise(resolve => {
          calls++
          resolvers.push(resolve)
        })
    )

    renderWithProjectListContext(
      <TagsDropdownWithSelection projectIds={oneProjectId} />
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('1')
    )
    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(await screen.findByText('Create new tag'))
    fireEvent.change(screen.getByLabelText('New tag name'), {
      target: { value: 'Batch 2026' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(calls).to.equal(1))
    const item = await screen.findByLabelText<HTMLButtonElement>(
      'Add or remove project from tag Batch 2026'
    )
    expect(item.getAttribute('aria-disabled')).to.equal('true')
    fireEvent.click(item)
    expect(calls).to.equal(1)
    for (const r of resolvers) r({ status: 500 })
    await screen.findByText('Sorry, something went wrong')
    expect(
      screen.queryAllByText('Sorry, something went wrong')
    ).to.have.lengthOf(1)
  })

  it('adds 400 selected projects to a tag without mutating the previous tag', async function () {
    const manyProjects = Array.from({ length: 400 }, (_, i) => ({
      ...copyableProject,
      id: `proj-${String(i).padStart(3, '0')}`,
      name: `Project ${i}`,
    }))
    const allIds = manyProjects.map(p => p.id)
    window.metaAttributesCache.set('ol-tags', [
      { _id: 'tag-0', name: 'Batch', project_ids: [] },
    ])
    fetchMock.post('express:/tag/tag-0/projects', { status: 204 })

    let capturedTags: Array<{ _id: string; project_ids?: string[] }> = []
    function Probe() {
      const { tags } = useProjectListContext()
      capturedTags = tags
      return null
    }

    renderWithProjectListContext(
      <>
        <Probe />
        <TagsDropdownWithSelection projectIds={allIds} showAll />
      </>,
      { projects: manyProjects }
    )
    await waitFor(() =>
      expect(screen.getByTestId('selected-count').textContent).to.equal('400')
    )
    const prevTag = capturedTags[0]

    fireEvent.click(screen.getByLabelText('Tags'))
    fireEvent.click(
      await screen.findByLabelText('Add or remove project from tag Batch')
    )
    await waitFor(() =>
      expect(screen.getByTestId('tag-state').textContent).to.equal('Batch:400')
    )
    expect(prevTag.project_ids).to.deep.equal([])
  })
})
