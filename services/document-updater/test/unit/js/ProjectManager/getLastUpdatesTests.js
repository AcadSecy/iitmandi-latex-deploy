const { expect } = require('chai')
const sinon = require('sinon')
const SandboxedModule = require('sandboxed-module')

const MODULE_PATH = '../../../../app/js/ProjectManager.js'

describe('ProjectManager - getLastUpdates', function () {
  beforeEach(function () {
    this.docs = {
      'project-1': ['doc-1', 'doc-2', 'doc-3'],
      'project-2': [],
      'project-3': ['doc-4'],
    }
    this.updates = {
      'doc-1': { lastUpdatedAt: 1000, lastUpdatedBy: 'user-1' },
      'doc-2': { lastUpdatedAt: 3000, lastUpdatedBy: 'user-2' },
      'doc-3': { lastUpdatedAt: 2000, lastUpdatedBy: 'user-3' },
      // opened, not changed
      'doc-4': { lastUpdatedAt: null, lastUpdatedBy: null },
    }
    this.RedisManager = {
      promises: {
        getDocIdsInProjects: sinon.spy(async ids =>
          ids.map(id => this.docs[id])
        ),
        getDocsLastUpdates: sinon.spy(async ids =>
          ids.map(id => this.updates[id])
        ),
      },
    }
    this.ProjectManager = SandboxedModule.require(MODULE_PATH, {
      requires: {
        './RedisManager': this.RedisManager,
        './ProjectHistoryRedisManager': {},
        './DocumentManager': {},
        './HistoryManager': {},
        './Metrics': {},
      },
    })
  })

  it('gives the newest change of each project that has one', async function () {
    const updates = await this.ProjectManager.promises.getLastUpdates([
      'project-1',
      'project-2',
      'project-3',
    ])
    expect(updates).to.deep.equal({
      'project-1': { lastUpdatedAt: 3000, lastUpdatedBy: 'user-2' },
    })
    expect(this.RedisManager.promises.getDocIdsInProjects.callCount).to.equal(1)
    expect(this.RedisManager.promises.getDocsLastUpdates.callCount).to.equal(1)
  })

  it('skips Redis when there are no projects or no loaded docs', async function () {
    expect(await this.ProjectManager.promises.getLastUpdates([])).to.deep.equal(
      {}
    )
    expect(this.RedisManager.promises.getDocIdsInProjects.callCount).to.equal(0)

    expect(
      await this.ProjectManager.promises.getLastUpdates(['project-2'])
    ).to.deep.equal({})
    expect(this.RedisManager.promises.getDocsLastUpdates.callCount).to.equal(0)
  })

  it('deduplicates doc ids across projects', async function () {
    this.docs['project-4'] = ['doc-2', 'doc-1']
    const updates = await this.ProjectManager.promises.getLastUpdates([
      'project-1',
      'project-4',
    ])
    expect(updates).to.deep.equal({
      'project-1': { lastUpdatedAt: 3000, lastUpdatedBy: 'user-2' },
      'project-4': { lastUpdatedAt: 3000, lastUpdatedBy: 'user-2' },
    })
    expect(
      this.RedisManager.promises.getDocsLastUpdates.firstCall.args[0]
    ).to.deep.equal(['doc-1', 'doc-2', 'doc-3'])
  })
})
