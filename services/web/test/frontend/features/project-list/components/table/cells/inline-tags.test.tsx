import { expect } from 'chai'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import {
  resetProjectListContextFetch,
  renderWithProjectListContext,
} from '../../../helpers/render-with-context'
import InlineTags from '../../../../../../../frontend/js/features/project-list/components/table/cells/inline-tags'
import {
  archivedProject,
  copyableProject,
} from '../../../fixtures/projects-data'

describe('<InlineTags />', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-tags', [
      {
        _id: '789fff789fff',
        name: 'My Test Tag',
        project_ids: [copyableProject.id, archivedProject.id],
      },
      {
        _id: '555eee555eee',
        name: 'Tag 2',
        project_ids: [copyableProject.id],
      },
      {
        _id: '444ddd444ddd',
        name: 'Tag 3',
        project_ids: [archivedProject.id],
      },
    ])
    this.projectId = copyableProject.id
  })

  afterEach(function () {
    resetProjectListContextFetch()
  })

  it('renders tags list for a project', function () {
    renderWithProjectListContext(<InlineTags projectId={this.projectId} />)
    screen.getByText('My Test Tag')
    screen.getByText('Tag 2')
    expect(screen.queryByText('Tag 3')).to.not.exist
  })

  it('handles removing a project from a tag', async function () {
    fetchMock.delete(
      `express:/tag/789fff789fff/project/${copyableProject.id}`,
      {
        status: 204,
      },
      { delay: 0 }
    )

    renderWithProjectListContext(<InlineTags projectId={this.projectId} />)
    const removeButton = screen.getByRole('button', {
      name: 'Remove tag My Test Tag',
    })
    fireEvent.click(removeButton)
    await waitFor(
      () =>
        expect(
          fetchMock.callHistory.called(
            `/tag/789fff789fff/project/${copyableProject.id}`,
            {
              method: 'DELETE',
            }
          )
        ).to.be.true
    )
    await waitFor(() => expect(screen.queryByText('My Test Tag')).to.not.exist)
    screen.getByText('Tag 2')
  })

  it('takes a tag away that was already deleted in another tab', async function () {
    fetchMock.delete(
      `express:/tag/789fff789fff/project/${copyableProject.id}`,
      { status: 404 }
    )

    renderWithProjectListContext(<InlineTags projectId={this.projectId} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove tag My Test Tag' })
    )
    await waitFor(() => expect(screen.queryByText('My Test Tag')).to.not.exist)
    expect(screen.queryByRole('dialog')).to.not.exist
  })

  it('keeps the tag and shows an error when removing fails', async function () {
    fetchMock.delete(
      `express:/tag/789fff789fff/project/${copyableProject.id}`,
      {
        status: 500,
      }
    )

    renderWithProjectListContext(<InlineTags projectId={this.projectId} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove tag My Test Tag' })
    )
    await waitFor(
      () =>
        expect(
          fetchMock.callHistory.called(
            `/tag/789fff789fff/project/${copyableProject.id}`,
            { method: 'DELETE' }
          )
        ).to.be.true
    )
    await screen.findByText('Sorry, something went wrong')
    screen.getByRole('button', { name: 'Select tag My Test Tag' })
  })

  it('still shows the error when another tag before it is removed while failing', async function () {
    let resolveFirst!: (val: { status: number }) => void
    let resolveSecond!: (val: { status: number }) => void
    fetchMock.delete(
      `express:/tag/789fff789fff/project/${copyableProject.id}`,
      () =>
        new Promise(resolve => {
          resolveFirst = resolve
        })
    )
    fetchMock.delete(
      `express:/tag/555eee555eee/project/${copyableProject.id}`,
      () =>
        new Promise(resolve => {
          resolveSecond = resolve
        })
    )

    renderWithProjectListContext(<InlineTags projectId={this.projectId} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove tag My Test Tag' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Tag 2' }))
    await waitFor(() => expect(resolveFirst).to.be.a('function'))
    await waitFor(() => expect(resolveSecond).to.be.a('function'))

    resolveFirst({ status: 204 })
    await waitFor(() => expect(screen.queryByText('My Test Tag')).to.be.null)

    resolveSecond({ status: 500 })
    await screen.findByText('Sorry, something went wrong')
    screen.getByRole('button', { name: 'Select tag Tag 2' })
  })

  it('keeps an open error dialog when an earlier tag is removed', async function () {
    let resolveFirst!: (val: { status: number }) => void
    let resolveSecond!: (val: { status: number }) => void
    fetchMock.delete(
      `express:/tag/789fff789fff/project/${copyableProject.id}`,
      () =>
        new Promise(resolve => {
          resolveFirst = resolve
        })
    )
    fetchMock.delete(
      `express:/tag/555eee555eee/project/${copyableProject.id}`,
      () =>
        new Promise(resolve => {
          resolveSecond = resolve
        })
    )

    renderWithProjectListContext(<InlineTags projectId={this.projectId} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove tag My Test Tag' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Tag 2' }))
    await waitFor(() => expect(resolveFirst).to.be.a('function'))
    await waitFor(() => expect(resolveSecond).to.be.a('function'))

    resolveSecond({ status: 500 })
    await screen.findByText('Sorry, something went wrong')

    resolveFirst({ status: 204 })
    await waitFor(() => expect(screen.queryByText('My Test Tag')).to.be.null)
    screen.getByText('Sorry, something went wrong')
  })
})
