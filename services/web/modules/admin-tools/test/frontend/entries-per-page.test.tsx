import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UserListProvider } from '../../frontend/js/user-list/context/user-list-context'
import UserListSummary from '../../frontend/js/user-list/components/user-list-summary'
import { ProjectListProvider } from '../../frontend/js/project-list/context/project-list-context'
import ProjectListSummary from '../../frontend/js/project-list/components/project-list-summary'
import { UserIdentityProvider } from '../../frontend/js/user-list/context/user-identity-context'

describe('the number of rows on a page of an admin list', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [],
      totalSize: 0,
    })
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob', {
      projects: [],
      totalSize: 0,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.delete('ol-prefetchedUsersBlob' as any)
    window.metaAttributesCache.delete('ol-prefetchedProjectsBlob')
  })

  it('can be changed from the keyboard in the list of people', async function () {
    render(
      <UserListProvider>
        <UserListSummary />
      </UserListProvider>
    )
    await userEvent.tab()
    expect(document.activeElement).to.equal(
      screen.getByRole('button', { name: '20' })
    )
    await userEvent.keyboard('{Enter}')
    await userEvent.click(await screen.findByRole('menuitem', { name: '40' }))
    screen.getByRole('button', { name: '40' })
  })

  it('can be changed from the keyboard in the list of projects', async function () {
    render(
      <UserIdentityProvider users={[]}>
        <ProjectListProvider projectsOwnerId={null}>
          <ProjectListSummary />
        </ProjectListProvider>
      </UserIdentityProvider>
    )
    await userEvent.tab()
    expect(document.activeElement).to.equal(
      screen.getByRole('button', { name: '20' })
    )
  })
})
