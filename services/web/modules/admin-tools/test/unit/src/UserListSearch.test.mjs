import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'

const APP = '../../../../../app/src'
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/UserListController.mjs'
)

// Every module the controller loads, so that nothing opens a connection
const OTHER_MODULES = [
  'infrastructure/mongodb',
  'models/User',
  'models/DeletedProject',
  'Features/Authentication/SessionManager',
  'Features/Collaborators/OwnershipTransferHandler',
  'Features/Editor/EditorRealTimeController',
  'Features/Email/EmailHandler',
  'Features/Errors/ErrorController',
  'Features/Errors/HttpErrorHandler',
  'Features/Project/ProjectDeleter',
  'Features/Project/ProjectGetter',
  'Features/Project/UserSettingsHelper',
  'Features/Security/OneTimeTokenHandler',
  'Features/User/UserDeleter',
  'Features/User/UserRegistrationHandler',
  'Features/User/UserSessionsManager',
  'Features/User/UserUpdater',
]

const PEOPLE = [
  { email: 'asha@example.com', first_name: 'Asha', last_name: 'Devi' },
  { email: 'new@example.com' },
  { email: 'bala@example.com', first_name: 'Bala', last_name: 'Rao' },
  { email: 'chetan@example.com', first_name: 'Chetan', last_name: 'Anand' },
]

describe('The list of people for admins', function () {
  beforeEach(async function (ctx) {
    const mock = (name, value) =>
      vi.doMock(path.join(import.meta.dirname, APP, `${name}.mjs`), () => value)
    for (const name of OTHER_MODULES) {
      mock(name, {
        default: {},
        DeletedProject: {},
        ObjectId: {},
        User: {},
        db: {},
      })
    }
    ctx.people = PEOPLE
    ctx.deletedPeople = []
    mock('Features/User/UserGetter', {
      default: {
        promises: {
          getUsers: async () =>
            ctx.people.map((person, i) => ({ _id: `user-${i}`, ...person })),
        },
      },
    })
    mock('models/DeletedUser', {
      DeletedUser: { aggregate: async () => ctx.deletedPeople },
    })
    const Controller = (await import(modulePath)).default
    ctx.list = async body => {
      const res = { json: vi.fn() }
      const next = vi.fn()
      await Controller.getUsersJson({ body }, res, next)
      expect(next).not.toHaveBeenCalled()
      return res.json.mock.calls[0][0].users.map(user => user.email)
    }
  })

  it('finds a person by name, without the people who have no name yet', async function (ctx) {
    expect(await ctx.list({ filters: { search: 'asha' } })).to.deep.equal([
      'asha@example.com',
    ])
  })

  it('finds a person who has no name yet by their address', async function (ctx) {
    expect(await ctx.list({ filters: { search: 'NEW@' } })).to.deep.equal([
      'new@example.com',
    ])
  })

  it('sorts by name in both directions', async function (ctx) {
    const byName = [
      'chetan@example.com',
      'asha@example.com',
      'bala@example.com',
      'new@example.com',
    ]
    expect(
      await ctx.list({ sort: { by: 'name', order: 'asc' } })
    ).to.deep.equal(byName)
    expect(
      await ctx.list({ sort: { by: 'name', order: 'desc' } })
    ).to.deep.equal([...byName].reverse())
  })

  it('finds a person by their full name and ignores spaces around the search', async function (ctx) {
    expect(await ctx.list({ filters: { search: ' Asha Devi ' } })).to.deep.equal([
      'asha@example.com',
    ])
  })

  it('treats a search of only spaces as no search', async function (ctx) {
    ctx.deletedPeople = [
      { _id: 'deleted-1', email: 'gone@example.com', deletedAt: new Date() },
    ]
    expect(await ctx.list({ filters: { search: '   ' } })).to.have.length(5)
  })

  it('sorts people whose name is an empty string last when ascending', async function (ctx) {
    ctx.people = [
      { email: 'empty@example.com', first_name: '', last_name: '' },
      { email: 'asha@example.com', first_name: 'Asha', last_name: 'Devi' },
      { email: 'bala@example.com', first_name: 'Bala', last_name: 'Rao' },
    ]
    expect(
      await ctx.list({ sort: { by: 'name', order: 'asc' } })
    ).to.deep.equal([
      'asha@example.com',
      'bala@example.com',
      'empty@example.com',
    ])
  })
})
