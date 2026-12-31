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
        getDocIdsInProject: sinon.spy(async id => this.docs[id]),
        getDocLastUpdate: sinon.spy(async id => this.updates[id]),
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
  })
})
