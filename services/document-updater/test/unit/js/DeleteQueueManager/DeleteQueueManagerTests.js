const { expect } = require('chai')
const sinon = require('sinon')
const SandboxedModule = require('sandboxed-module')

const MODULE_PATH = '../../../../app/js/DeleteQueueManager.js'

describe('DeleteQueueManager - flushAndDeleteOldProjects', function () {
  beforeEach(function () {
    this.queue = []
    this.RedisManager = {
      getNextProjectToFlushAndDelete: sinon.stub().callsFake((cutoff, cb) => {
        const projectId = this.queue.shift()
        cb(null, projectId, 1000, this.queue.length)
      }),
      queueFlushAndDeleteProject: sinon.stub().yields(null),
    }
    this.ProjectManager = {
      getProjectDocsTimestamps: sinon.stub().yields(null, [500]),
      flushAndDeleteProjectWithLocks: sinon.stub().yields(null),
    }
    this.metrics = { inc: sinon.stub(), globalGauge: sinon.stub() }
    this.DeleteQueueManager = SandboxedModule.require(MODULE_PATH, {
      requires: {
        '@overleaf/settings': {},
        './RedisManager': this.RedisManager,
        './ProjectManager': this.ProjectManager,
        './Metrics': this.metrics,
      },
    })
    this.flush = callback =>
      this.DeleteQueueManager.flushAndDeleteOldProjects(
        { timeout: 1000, min_delete_age: 0, limit: 10 },
        callback
      )
  })

  it('flushes the queued projects and leaves them out of the queue', function (done) {
    this.queue = ['project-1', 'project-2']
    this.flush((err, count) => {
      expect(err).to.not.exist
      expect(count).to.equal(2)
      expect(this.RedisManager.queueFlushAndDeleteProject).to.not.have.been
        .called
      done()
    })
  })

  it('leaves the next project queued when the flush limit is reached', function (done) {
    this.queue = ['project-1', 'project-2']
    this.DeleteQueueManager.flushAndDeleteOldProjects(
      { timeout: 1000, min_delete_age: 0, limit: 1 },
      (err, count) => {
        expect(err).to.not.exist
        expect(count).to.equal(1)
        expect(this.queue).to.deep.equal(['project-2'])
        done()
      }
    )
  })

  it('leaves a project alone that was changed after it was queued', function (done) {
    this.queue = ['project-1']
    this.ProjectManager.getProjectDocsTimestamps.yields(null, [500, 1500])
    this.flush((err, count) => {
      expect(err).to.not.exist
      expect(count).to.equal(0)
      expect(this.ProjectManager.flushAndDeleteProjectWithLocks).to.not.have
        .been.called
      done()
    })
  })

  it('queues a project again if its flush fails, and goes on', function (done) {
    this.queue = ['project-1', 'project-2']
    this.ProjectManager.flushAndDeleteProjectWithLocks
      .withArgs('project-1')
      .yields(new Error('web does not answer yet'))
    this.flush((err, count) => {
      expect(err).to.not.exist
      expect(count).to.equal(1)
      expect(
        this.RedisManager.queueFlushAndDeleteProject
      ).to.have.been.calledOnceWith('project-1')
      expect(this.metrics.inc).to.have.been.calledWith('queued-delete-error')
      done()
    })
  })

  it('goes on if the project cannot be queued again', function (done) {
    this.queue = ['project-1', 'project-2']
    this.ProjectManager.flushAndDeleteProjectWithLocks
      .withArgs('project-1')
      .yields(new Error('web does not answer yet'))
    this.RedisManager.queueFlushAndDeleteProject.yields(new Error('no redis'))
    this.flush((err, count) => {
      expect(err).to.not.exist
      expect(count).to.equal(1)
      done()
    })
  })

  it('queues a project again if reading timestamps fails, and goes on', function (done) {
    this.queue = ['project-1', 'project-2']
    this.ProjectManager.getProjectDocsTimestamps
      .withArgs('project-1')
      .yields(new Error('redis down'))
    this.flush((err, count) => {
      expect(err).to.not.exist
      expect(count).to.equal(1)
      expect(
        this.RedisManager.queueFlushAndDeleteProject
      ).to.have.been.calledOnceWith('project-1')
      expect(this.metrics.inc).to.have.been.calledWith('queued-delete-error')
      done()
    })
  })
})
