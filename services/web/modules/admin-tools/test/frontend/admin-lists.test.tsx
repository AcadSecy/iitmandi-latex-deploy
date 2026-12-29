import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import {
  act,
  fireEvent,
  render as renderUi,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import {
  UserListProvider,
  useUserListContext,
} from '../../frontend/js/user-list/context/user-list-context'
import { UserIdentityProvider } from '../../frontend/js/user-list/context/user-identity-context'
import {
  ProjectListProvider,
  useProjectListContext,
} from '../../frontend/js/project-list/context/project-list-context'
import ProjectSortByDropdown from '../../frontend/js/project-list/components/dropdown/sort-by-dropdown'

// 45 people: Person 01 to Person 45, twenty to a page
const users: any[] = Array.from({ length: 45 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  return {
    id: `user-${n}`,
    email: `mail${n}@example.com`,
    firstName: 'Person',
    lastName: `Number ${n}`,
    isAdmin: i === 0,
    authMethods: ['local'],
    deleted: false,
    inactive: false,
    signUpDate: '2026-01-01T00:00:00.000Z',
  }
})

const projects: any[] = Array.from({ length: 45 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  return {
    id: `project-${n}`,
    name: `Paper ${n}`,
    owner: 'user-01',
    lastUpdated: `2026-01-01T10:${n}:00.000Z`,
    deleted: false,
    trashed: false,
    inactive: false,
  }
}).reverse()

describe('admin user list', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users,
      totalSize: users.length,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.delete('ol-prefetchedUsersBlob' as any)
  })

  const render = () =>
    renderHook(() => useUserListContext(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <UserListProvider>{children}</UserListProvider>
      ),
    }).result

  it('goes back to the first page when the search changes on a later page', function () {
    const list = render()
    act(() => list.current.setSearchText('mail'))
    act(() => list.current.setCurrentPage(3))
    act(() => list.current.setSearchText('mail07'))
    expect(list.current.visibleUsers.map(u => u.id)).to.deep.equal(['user-07'])
  })

  it('returns to the page it was on when the search is cleared', function () {
    const list = render()
    act(() => list.current.setCurrentPage(2))
    act(() => list.current.setSearchText('mail07'))
    act(() => list.current.setSearchText(''))
    expect(list.current.currentPage).to.equal(2)
  })

  it('returns to the page it was on when the search is cleared under StrictMode', function () {
    const list = renderHook(() => useUserListContext(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <UserListProvider>{children}</UserListProvider>
        </StrictMode>
      ),
    }).result
    act(() => list.current.setCurrentPage(2))
    act(() => list.current.setSearchText('mail07'))
    act(() => list.current.setSearchText(''))
    expect(list.current.currentPage).to.equal(2)
  })

  it('ignores spaces-only search when keeping track of the page', function () {
    const list = render()
    act(() => list.current.setCurrentPage(2))
    act(() => list.current.setSearchText('   '))
    expect(list.current.currentPage).to.equal(2)
    act(() => list.current.setSearchText('mail07'))
    act(() => list.current.setSearchText('   '))
    expect(list.current.currentPage).to.equal(2)
  })

  it('finds a person by their full name, with a space after it', function () {
    const list = render()
    act(() => list.current.setSearchText('person number 12 '))
    expect(list.current.visibleUsers.map(u => u.id)).to.deep.equal(['user-12'])
  })

  it('shows the last page that is left when a page empties', function () {
    const list = render()
    act(() => list.current.setCurrentPage(3))
    act(() => {
      for (const user of users.slice(40)) list.current.removeUserFromView(user)
    })
    expect(list.current.currentPage).to.equal(2)
    expect(list.current.visibleUsers).to.have.length(20)
  })

  it('selects nobody after the filter changes, on any page', function () {
    const list = render()
    act(() => list.current.toggleSelectedUser('user-30', true))
    act(() => list.current.selectFilter('admin'))
    expect(list.current.selectedUsers).to.deep.equal([])
  })

  it('only includes selected users from the visible page', function () {
    const list = render()
    act(() => list.current.selectFilter('all'))
    act(() => list.current.selectOrUnselectAllUsers(true))
    expect(list.current.selectedUsers).to.have.length(20)
    act(() => list.current.setCurrentPage(2))
    expect(list.current.selectedUsers).to.deep.equal([])
  })

  it('clears selected users when the search changes and on removal', function () {
    const list = render()
    act(() => list.current.selectFilter('all'))
    act(() => list.current.toggleSelectedUser('user-02', true))
    expect(list.current.selectedUsers).to.have.length(1)
    act(() => list.current.setSearchText('mail07'))
    expect(list.current.selectedUsers).to.deep.equal([])
    act(() => list.current.toggleSelectedUser('user-07', true))
    expect(list.current.selectedUsers).to.have.length(1)
    act(() => list.current.removeUserFromView(users[6]))
    expect(list.current.selectedUserIds.has('user-07')).to.equal(false)
    expect(list.current.selectedUsers).to.deep.equal([])
  })
})

describe('admin project list', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob', {
      projects,
      totalSize: projects.length,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.delete('ol-prefetchedProjectsBlob')
  })

  const render = () =>
    renderHook(() => useProjectListContext(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <UserIdentityProvider users={users}>
          <ProjectListProvider projectsOwnerId={null}>
            {children}
          </ProjectListProvider>
        </UserIdentityProvider>
      ),
    }).result

  it('keeps the chosen order after a project is changed', function () {
    const list = render()
    act(() => list.current.setSort({ by: 'title', order: 'asc' }))
    expect(list.current.visibleProjects[0].name).to.equal('Paper 01')
    const changed = { ...list.current.visibleProjects[5], inactive: true }
    act(() => list.current.updateProjectViewData(changed))
    expect(list.current.visibleProjects[0].name).to.equal('Paper 01')
    expect(list.current.visibleProjects[5].name).to.equal('Paper 06')
  })

  it('goes back to the first page when the search changes on a later page', function () {
    const list = render()
    act(() => list.current.setSearchText('paper'))
    act(() => list.current.setCurrentPage(3))
    act(() => list.current.setSearchText('paper 09 '))
    expect(list.current.visibleProjects.map(p => p.name)).to.deep.equal([
      'Paper 09',
    ])
  })

  it('returns to the page it was on when the search is cleared under StrictMode', function () {
    const list = renderHook(() => useProjectListContext(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <UserIdentityProvider users={users}>
            <ProjectListProvider projectsOwnerId={null}>
              {children}
            </ProjectListProvider>
          </UserIdentityProvider>
        </StrictMode>
      ),
    }).result
    act(() => list.current.setCurrentPage(2))
    act(() => list.current.setSearchText('paper 09'))
    act(() => list.current.setSearchText('   '))
    expect(list.current.currentPage).to.equal(2)
  })

  it('shows the last page that is left when a page empties', function () {
    const list = render()
    act(() => list.current.setCurrentPage(3))
    act(() => {
      for (const p of projects.slice(40)) list.current.removeProjectFromView(p)
    })
    expect(list.current.currentPage).to.equal(2)
    expect(list.current.visibleProjects).to.have.length(20)
  })

  it('skips projects without a name when searching', function () {
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob', {
      projects: [
        ...projects,
        {
          id: 'project-null',
          name: null,
          owner: 'user-01',
          lastUpdated: '2026-01-01T10:00:00.000Z',
          deleted: false,
          trashed: false,
          inactive: false,
        },
        {
          id: 'project-hindi',
          name: 'हिंदी शोध पत्र',
          owner: 'user-01',
          lastUpdated: '2026-01-01T10:00:00.000Z',
          deleted: false,
          trashed: false,
          inactive: false,
        },
        {
          id: 'project-regex',
          name: 'a+b*(c)?[1]\\^$',
          owner: 'user-01',
          lastUpdated: '2026-01-01T10:00:00.000Z',
          deleted: false,
          trashed: false,
          inactive: false,
        },
        {
          id: 'project-long',
          name: 'z'.repeat(3000),
          owner: 'user-01',
          lastUpdated: '2026-01-01T10:00:00.000Z',
          deleted: false,
          trashed: false,
          inactive: false,
        },
      ],
      totalSize: projects.length + 4,
    })
    const list = render()
    act(() => list.current.setSearchText('paper 09'))
    expect(list.current.visibleProjects.map(p => p.id)).to.deep.equal([
      'project-09',
    ])
    act(() => list.current.setSearchText(' हिंदी '))
    expect(list.current.visibleProjects.map(p => p.id)).to.deep.equal([
      'project-hindi',
    ])
    act(() => list.current.setSearchText('a+b*(c)?[1]\\^$'))
    expect(list.current.visibleProjects.map(p => p.id)).to.deep.equal([
      'project-regex',
    ])
    act(() => list.current.setSearchText('z'.repeat(3000)))
    expect(list.current.visibleProjects.map(p => p.id)).to.deep.equal([
      'project-long',
    ])
  })

  it('shows Owner on the sort dropdown after sorting by owner', function () {
    localStorage.clear()
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob', {
      projects: [],
      totalSize: 0,
    })
    renderUi(
      <UserIdentityProvider users={[]}>
        <ProjectListProvider projectsOwnerId={null}>
          <ProjectSortByDropdown />
        </ProjectListProvider>
      </UserIdentityProvider>
    )
    const toggle = screen.getByRole('button', { name: 'Sort projects' })
    for (const label of ['Title', 'Owner', 'Last modified']) {
      fireEvent.click(toggle)
      fireEvent.click(screen.getByRole('menuitem', { name: label }))
      expect(toggle.textContent?.trim()).to.equal(label)
    }
  })

  it('fetches /admin/projects instead of /admin/user/null/projects when prefetch is missing', async function () {
    window.metaAttributesCache.delete('ol-prefetchedProjectsBlob')
    fetchMock.post('/admin/projects', { projects, totalSize: projects.length })
    try {
      const list = render()
      await waitFor(() =>
        expect(list.current.visibleProjects).to.have.length(20)
      )
      expect(fetchMock.callHistory.calls('/admin/projects')).to.have.lengthOf(1)
      expect(
        fetchMock.callHistory.calls('/admin/user/null/projects')
      ).to.have.lengthOf(0)
    } finally {
      fetchMock.removeRoutes().clearHistory()
    }
  })
})
