import { vi, expect, describe, beforeEach, afterEach, it } from 'vitest'

import sinon from 'sinon'
import fsPromises from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import { EventEmitter } from 'node:events'

const modulePath = Path.join(
  import.meta.dirname,
  '../../../app/js/DockerRunner.mjs'
)

describe('DockerRunner', () => {
  beforeEach(async ctx => {
    let container
    ctx.container = container = {}

    ctx.Settings = {
      clsi: { docker: {} },
      path: {},
    }
    const Docker = (function () {
      const Docker = class Docker {
        static initClass() {
          this.prototype.getContainer = sinon.stub().returns(container)
          this.prototype.createContainer = sinon.stub().yields(null, container)
          this.prototype.listContainers = sinon.stub()
        }
      }
      Docker.initClass()
      return Docker
    })()

    vi.doMock('@overleaf/settings', () => ({
      default: ctx.Settings,
    }))

    vi.doMock('dockerode', () => ({
      default: Docker,
    }))

    vi.doMock('fs', () => ({
      default: (ctx.fs = {
        stat: sinon.stub().yields(null, {
          isDirectory() {
            return true
          },
        }),
      }),
    }))

    const Timer = class Timer {
      done() {}
    }

    vi.doMock('@overleaf/metrics', () => ({
      default: {
        Timer,
      },
    }))

    ctx.LastProjectAccess = {
      getLastProjectAccessTime: sinon
        .stub()
        .returns(Date.now() - 24 * 60 * 60 * 1000),
    }

    vi.doMock('../../../app/js/LastProjectAccess', () => ctx.LastProjectAccess)

    vi.doMock('../../../app/js/LockManager', () => ({
      default: {
        runWithLock(key, runner, callback) {
          return runner(callback)
        },
      },
    }))

    ctx.DockerRunner = (await import(modulePath)).default
    ctx.Docker = Docker
    ctx.getContainer = Docker.prototype.getContainer
    ctx.createContainer = Docker.prototype.createContainer
    ctx.listContainers = Docker.prototype.listContainers

    ctx.directory = '/local/compile/directory'
    ctx.mainFile = 'main-file.tex'
    ctx.compiler = 'pdflatex'
    ctx.image = 'example.com/overleaf/image:2016.2'
    ctx.env = {}
    ctx.callback = sinon.stub()
    ctx.project_id = 'project-id-123'
    ctx.volumes = { '/some/host/dir/compiles/directory': '/compile' }
    ctx.Settings.clsi.docker.image = ctx.defaultImage = 'default-image'
    ctx.Settings.path.sandboxedCompilesHostDirCompiles =
      '/some/host/dir/compiles'
    ctx.Settings.path.sandboxedCompilesHostDirOutput = '/some/host/dir/output'
    ctx.compileGroup = 'compile-group'
    return (ctx.Settings.clsi.docker.env = { PATH: 'mock-path' })
  })

  afterEach(ctx => {
    ctx.DockerRunner.stopContainerMonitor()
  })

  describe('run', () => {
    beforeEach(async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner._getContainerOptions = sinon
          .stub()
          .returns((ctx.options = { mockoptions: 'foo' }))
        ctx.DockerRunner._fingerprintContainer = sinon
          .stub()
          .returns((ctx.fingerprint = 'fingerprint'))

        ctx.containerName = `project-${ctx.project_id}-${ctx.fingerprint}`

        ctx.command = ['mock', 'command', '--outdir=$COMPILE_DIR']
        ctx.command_with_dir = ['mock', 'command', '--outdir=/compile']
        ctx.timeout = 42000
        return resolve()
      })
    })

    describe('successfully', () => {
      beforeEach(async ctx => {
        await new Promise((resolve, reject) => {
          ctx.DockerRunner._runAndWaitForContainer = sinon
            .stub()
            .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
          return ctx.DockerRunner.run(
            ctx.project_id,
            ctx.command,
            ctx.directory,
            ctx.image,
            ctx.timeout,
            ctx.env,
            ctx.compileGroup,
            null,
            (err, output) => {
              ctx.callback(err, output)
              return resolve()
            }
          )
        })
      })

      it('should generate the options for the container', ctx => {
        return ctx.DockerRunner._getContainerOptions
          .calledWith(ctx.command_with_dir, ctx.image, ctx.volumes, ctx.timeout)
          .should.equal(true)
      })

      it('should generate the fingerprint from the returned options', ctx => {
        return ctx.DockerRunner._fingerprintContainer
          .calledWith(ctx.options)
          .should.equal(true)
      })

      it('should do the run', ctx => {
        return ctx.DockerRunner._runAndWaitForContainer
          .calledWith(ctx.options, ctx.volumes, ctx.timeout)
          .should.equal(true)
      })

      return it('should call the callback', ctx => {
        return ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('standard compile', () => {
      beforeEach(ctx => {
        ctx.directory = '/var/lib/overleaf/data/compiles/xyz'
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        return ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          null,
          ctx.callback
        )
      })

      it('should re-write the bind directory', ctx => {
        const volumes =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[1]
        return expect(volumes).to.deep.equal({
          '/some/host/dir/compiles/xyz': '/compile',
        })
      })

      return it('should call the callback', ctx => {
        return ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('synctex-output', () => {
      beforeEach(ctx => {
        ctx.directory = '/var/lib/overleaf/data/output/xyz/generated-files/id'
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          'synctex-output',
          null,
          ctx.callback
        )
      })

      it('should re-write the bind directory and set ro flag', ctx => {
        const volumes =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[1]
        expect(volumes).to.deep.equal({
          '/some/host/dir/output/xyz/generated-files/id': '/compile:ro',
        })
      })

      it('should call the callback', ctx => {
        ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('synctex', () => {
      beforeEach(ctx => {
        ctx.directory = '/var/lib/overleaf/data/compile/xyz'
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          'synctex',
          null,
          ctx.callback
        )
      })

      it('should re-write the bind directory', ctx => {
        const volumes =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[1]
        expect(volumes).to.deep.equal({
          '/some/host/dir/compiles/xyz': '/compile:ro',
        })
      })

      it('should call the callback', ctx => {
        ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('wordcount', () => {
      beforeEach(ctx => {
        ctx.directory = '/var/lib/overleaf/data/compile/xyz'
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          'wordcount',
          null,
          ctx.callback
        )
      })

      it('should re-write the bind directory', ctx => {
        const volumes =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[1]
        expect(volumes).to.deep.equal({
          '/some/host/dir/compiles/xyz': '/compile:ro',
        })
      })

      it('should call the callback', ctx => {
        ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('with a cwd', () => {
      beforeEach(ctx => {
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          'subdir',
          ctx.callback
        )
      })

      it('should pass the cwd through to _getContainerOptions', ctx => {
        ctx.DockerRunner._getContainerOptions
          .calledWith(
            ctx.command_with_dir,
            ctx.image,
            ctx.volumes,
            ctx.timeout,
            ctx.env,
            ctx.compileGroup,
            'subdir'
          )
          .should.equal(true)
      })
    })

    describe('when the run throws an error', () => {
      beforeEach(ctx => {
        let firstTime = true
        ctx.output = { stdout: 'mock-output' }
        ctx.DockerRunner._runAndWaitForContainer = (
          options,
          volumes,
          timeout,
          callback
        ) => {
          if (callback == null) {
            callback = function () {}
          }
          if (firstTime) {
            firstTime = false
            const error = new Error('(HTTP code 500) server error - ...')
            error.statusCode = 500
            callback(error)
          } else {
            callback(null, ctx.output)
          }
        }
        sinon.spy(ctx.DockerRunner, '_runAndWaitForContainer')
        ctx.DockerRunner.destroyContainer = sinon.stub().callsArg(3)
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          null,
          ctx.callback
        )
      })

      it('should do the run twice', ctx => {
        ctx.DockerRunner._runAndWaitForContainer.calledTwice.should.equal(true)
      })

      it('should destroy the container in between', ctx => {
        ctx.DockerRunner.destroyContainer
          .calledWith(ctx.containerName, null)
          .should.equal(true)
      })

      it('should call the callback', ctx => {
        ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('with no image', () => {
      beforeEach(ctx => {
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          null,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          null,
          ctx.callback
        )
      })

      it('should use the default image', ctx => {
        ctx.DockerRunner._getContainerOptions
          .calledWith(
            ctx.command_with_dir,
            ctx.defaultImage,
            ctx.volumes,
            ctx.timeout
          )
          .should.equal(true)
      })
    })

    describe('with image override', () => {
      beforeEach(ctx => {
        ctx.Settings.texliveImageNameOveride = 'overrideimage.com/something'
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          null,
          ctx.callback
        )
      })

      it('should use the override and keep the tag', ctx => {
        const image = ctx.DockerRunner._getContainerOptions.args[0][1]
        image.should.equal('overrideimage.com/something/image:2016.2')
      })
    })

    describe('with image restriction', () => {
      beforeEach(ctx => {
        ctx.Settings.clsi.docker.allowedImages = [
          'repo/image:tag1',
          'repo/image:tag2',
        ]
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
      })

      describe('with a valid image', () => {
        beforeEach(ctx => {
          ctx.DockerRunner.run(
            ctx.project_id,
            ctx.command,
            ctx.directory,
            'repo/image:tag1',
            ctx.timeout,
            ctx.env,
            ctx.compileGroup,
            null,
            ctx.callback
          )
        })

        it('should setup the container', ctx => {
          ctx.DockerRunner._getContainerOptions.called.should.equal(true)
        })
      })

      describe('with a invalid image', () => {
        beforeEach(ctx => {
          ctx.DockerRunner.run(
            ctx.project_id,
            ctx.command,
            ctx.directory,
            'something/different:evil',
            ctx.timeout,
            ctx.env,
            ctx.compileGroup,
            null,
            ctx.callback
          )
        })

        it('should call the callback with an error', ctx => {
          const err = new Error('image not allowed')
          ctx.callback.called.should.equal(true)
          ctx.callback.args[0][0].message.should.equal(err.message)
        })

        it('should not setup the container', ctx => {
          ctx.DockerRunner._getContainerOptions.called.should.equal(false)
        })
      })
    })
  })

  describe('run with _getOptions', () => {
    beforeEach(async ctx => {
      await new Promise((resolve, reject) => {
        // this.DockerRunner._getContainerOptions = sinon
        //   .stub()
        //   .returns((this.options = { mockoptions: 'foo' }))
        ctx.DockerRunner._fingerprintContainer = sinon
          .stub()
          .returns((ctx.fingerprint = 'fingerprint'))

        ctx.containerName = `project-${ctx.project_id}-${ctx.fingerprint}`

        ctx.command = ['mock', 'command', '--outdir=$COMPILE_DIR']
        ctx.command_with_dir = ['mock', 'command', '--outdir=/compile']
        ctx.timeout = 42000
        resolve()
      })
    })

    describe('when a compile group config is set', () => {
      beforeEach(ctx => {
        ctx.Settings.clsi.docker.compileGroupConfig = {
          'compile-group': {
            'HostConfig.newProperty': 'new-property',
          },
          'other-group': { otherProperty: 'other-property' },
        }
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          null,
          ctx.callback
        )
      })

      it('should set the docker options for the compile group', ctx => {
        const options =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[0]
        expect(options.HostConfig).to.deep.include({
          Binds: ['/some/host/dir/compiles/directory:/compile:rw'],
          LogConfig: { Type: 'none', Config: {} },
          CapDrop: ['ALL'],
          SecurityOpt: ['no-new-privileges'],
          newProperty: 'new-property',
        })
      })

      it('should call the callback', ctx => {
        ctx.callback.calledWith(null, ctx.output).should.equal(true)
      })
    })

    describe('the limits of a compile', () => {
      const limits = (ctx, compileGroup) => {
        const { HostConfig } = ctx.DockerRunner._getContainerOptions(
          ctx.command,
          ctx.image,
          {},
          ctx.timeout,
          {},
          compileGroup,
          null
        )
        return {
          memory: HostConfig.Memory,
          processes: HostConfig.PidsLimit,
          readOnly: HostConfig.ReadonlyRootfs,
          autoRemove: HostConfig.AutoRemove,
        }
      }

      beforeEach(ctx => {
        ctx.Settings.clsi.docker.compileGroupConfig = {
          standard: {
            'HostConfig.Memory': 1536,
            'HostConfig.PidsLimit': 256,
            'HostConfig.ReadonlyRootfs': true,
          },
          wordcount: { 'HostConfig.AutoRemove': true },
        }
      })

      // RequestParser leaves the group out unless ALLOWED_COMPILE_GROUPS is set
      for (const group of [undefined, '', 'standard', 'priority']) {
        it(`are the ones of the standard group for the group ${group}`, ctx => {
          expect(limits(ctx, group)).to.deep.equal({
            memory: 1536,
            processes: 256,
            readOnly: true,
            autoRemove: undefined,
          })
        })
      }

      it('are not given to a group with settings of its own', ctx => {
        expect(limits(ctx, 'wordcount')).to.deep.equal({
          memory: undefined,
          processes: undefined,
          readOnly: undefined,
          autoRemove: true,
        })
      })

      it('falls back to the standard group for inherited property names', ctx => {
        expect(limits(ctx, 'constructor')).to.deep.equal({
          memory: 1536,
          processes: 256,
          readOnly: true,
          autoRemove: undefined,
        })
      })

      it('are left out without the setting', ctx => {
        ctx.Settings.clsi.docker.compileGroupConfig = { wordcount: {} }
        expect(limits(ctx, undefined).memory).to.equal(undefined)
        delete ctx.Settings.clsi.docker.compileGroupConfig
        expect(limits(ctx, undefined).memory).to.equal(undefined)
      })
    })

    describe('the processor time a command may use', () => {
      it('is a whole number of seconds, also when little time is left', ctx => {
        const [cpu] = ctx.DockerRunner._getContainerOptions(
          ctx.command,
          ctx.image,
          {},
          59483,
          {},
          ctx.compileGroup,
          null
        ).HostConfig.Ulimits
        expect(cpu).to.deep.equal({ Name: 'cpu', Soft: 75, Hard: 80 })
      })
    })

    describe('the largest file a compile may write', () => {
      const ulimits = ctx =>
        ctx.DockerRunner._getContainerOptions(
          ctx.command,
          ctx.image,
          {},
          ctx.timeout,
          {},
          ctx.compileGroup,
          null
        ).HostConfig.Ulimits

      it('is set in bytes, next to the time limit', ctx => {
        ctx.Settings.maxCompileFileMB = 512
        const bytes = 512 * 1024 * 1024
        expect(ulimits(ctx).map(limit => limit.Name)).to.deep.equal([
          'cpu',
          'fsize',
        ])
        expect(ulimits(ctx)[1]).to.deep.equal({
          Name: 'fsize',
          Soft: bytes,
          Hard: bytes,
        })
      })

      it('is left out without the setting', ctx => {
        expect(ulimits(ctx).map(limit => limit.Name)).to.deep.equal(['cpu'])
      })
    })

    describe('WorkingDir with cwd', () => {
      beforeEach(ctx => {
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .callsArgWith(3, null, (ctx.output = { stdout: 'mock-output' }))
      })

      it('should default WorkingDir to /compile when cwd is null', ctx => {
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          null,
          ctx.callback
        )
        const options =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[0]
        expect(options.WorkingDir).to.equal('/compile')
      })

      it('should join cwd onto /compile when provided', ctx => {
        ctx.DockerRunner.run(
          ctx.project_id,
          ctx.command,
          ctx.directory,
          ctx.image,
          ctx.timeout,
          ctx.env,
          ctx.compileGroup,
          'subdir/nested',
          ctx.callback
        )
        const options =
          ctx.DockerRunner._runAndWaitForContainer.lastCall.args[0]
        expect(options.WorkingDir).to.equal('/compile/subdir/nested')
      })
    })
  })

  describe('_runAndWaitForContainer', () => {
    beforeEach(ctx => {
      ctx.options = {
        mockoptions: 'foo',
        name: (ctx.containerName = 'mock-name'),
      }
      ctx.DockerRunner.startContainer = (
        options,
        volumes,
        attachStreamHandler,
        callback
      ) => {
        attachStreamHandler(null, (ctx.output = { stdout: 'mock-output' }))
        callback(null, (ctx.containerId = 'container-id'))
      }
      sinon.spy(ctx.DockerRunner, 'startContainer')
      ctx.DockerRunner.waitForContainer = sinon
        .stub()
        .callsArgWith(3, null, (ctx.exitCode = 42))
      ctx.DockerRunner._runAndWaitForContainer(
        ctx.options,
        ctx.volumes,
        ctx.timeout,
        ctx.callback
      )
    })

    it('should create/start the container', ctx => {
      ctx.DockerRunner.startContainer
        .calledWith(ctx.options, ctx.volumes)
        .should.equal(true)
    })

    it('should wait for the container to finish', ctx => {
      ctx.DockerRunner.waitForContainer
        .calledWith(ctx.containerName, ctx.timeout)
        .should.equal(true)
    })

    it('should call the callback with the output', ctx => {
      ctx.callback.calledWith(null, ctx.output).should.equal(true)
    })
  })

  describe('_runAndWaitForContainer with a memory limit', () => {
    const limit = 1536 * 1024 * 1024
    const run = (ctx, exit) => {
      ctx.DockerRunner.startContainer = (options, volumes, onOutput, cb) => {
        onOutput(null, { stdout: 'mock-output' })
        cb(null, 'container-id')
      }
      ctx.DockerRunner.waitForContainer = sinon
        .stub()
        .callsArgWith(3, null, ...exit)
      return new Promise(resolve => {
        ctx.DockerRunner._runAndWaitForContainer(
          { name: 'mock-name', HostConfig: { Memory: limit } },
          ctx.volumes,
          ctx.timeout,
          (error, output) => resolve({ error, output })
        )
      })
    }

    beforeEach(ctx => {
      ctx.container.inspect = sinon
        .stub()
        .yields(null, { State: { OOMKilled: true } })
    })

    it('tells when a program was ended for its memory', async ctx => {
      const { error, output } = await run(ctx, [12])
      expect(error).to.equal(null)
      expect(output).to.deep.equal({
        stdout: 'mock-output',
        exitCode: 12,
        memoryLimitReached: limit,
      })
    })

    it('tells when the first program was ended for its memory', async ctx => {
      const { error } = await run(ctx, [137])
      expect(error).to.include({ terminated: true, memoryLimitReached: limit })
    })

    it('leaves a compile that the user stopped as it is', async ctx => {
      const { error } = await run(ctx, [137, { interrupted: true }])
      expect(error).to.include({ terminated: true, memoryLimitReached: 0 })
    })

    it('leaves an ordinary error and a success as they are', async ctx => {
      const { output: fine } = await run(ctx, [0])
      expect(fine).to.include({ exitCode: 0, memoryLimitReached: 0 })
      ctx.container.inspect.yields(null, { State: { OOMKilled: false } })
      const { output } = await run(ctx, [12])
      expect(output).to.include({ exitCode: 12, memoryLimitReached: 0 })
    })

    it('goes on when the container is gone', async ctx => {
      ctx.container.inspect.yields(new Error('no such container'))
      const { output } = await run(ctx, [12])
      expect(output).to.include({ exitCode: 12, memoryLimitReached: 0 })
    })

    it('keeps exitCode and memoryLimitReached when the container exits before the stream ends', async ctx => {
      let emitOutput
      ctx.DockerRunner.startContainer = (options, volumes, onOutput, cb) => {
        emitOutput = onOutput
        cb(null, 'container-id')
      }
      ctx.DockerRunner.waitForContainer = (id, timeout, options, cb) => {
        cb(null, 12)
        setImmediate(() => emitOutput(null, { stdout: 'mock-output' }))
      }
      const { error, output } = await new Promise(resolve => {
        ctx.DockerRunner._runAndWaitForContainer(
          { name: 'mock-name', HostConfig: { Memory: limit } },
          ctx.volumes,
          ctx.timeout,
          (error, output) => resolve({ error, output })
        )
      })
      expect(error).to.equal(null)
      expect(output).to.deep.equal({
        stdout: 'mock-output',
        exitCode: 12,
        memoryLimitReached: limit,
      })
    })
  })

  describe('startContainer', () => {
    beforeEach(ctx => {
      ctx.attachStreamHandler = sinon.stub()
      ctx.attachStreamHandler.cock = true
      ctx.options = { mockoptions: 'foo', name: 'mock-name' }
      ctx.container.inspect = sinon.stub().callsArgWith(0)
      ctx.DockerRunner.attachToContainer = (
        containerId,
        attachStreamHandler,
        cb
      ) => {
        attachStreamHandler()
        cb()
      }
      sinon.spy(ctx.DockerRunner, 'attachToContainer')
    })

    describe('when the container exists', () => {
      beforeEach(ctx => {
        ctx.container.inspect = sinon.stub().callsArgWith(0)
        ctx.container.start = sinon.stub().yields()

        ctx.DockerRunner.startContainer(
          ctx.options,
          ctx.volumes,
          () => {},
          ctx.callback
        )
      })

      it('should start the container with the given name', ctx => {
        ctx.getContainer.calledWith(ctx.options.name).should.equal(true)
        ctx.container.start.called.should.equal(true)
      })

      it('should not try to create the container', ctx => {
        ctx.createContainer.called.should.equal(false)
      })

      it('should attach to the container', ctx => {
        ctx.DockerRunner.attachToContainer.called.should.equal(true)
      })

      it('should call the callback', ctx => {
        ctx.callback.called.should.equal(true)
      })

      it('should attach before the container starts', ctx => {
        sinon.assert.callOrder(
          ctx.DockerRunner.attachToContainer,
          ctx.container.start
        )
      })
    })

    describe('when the container does not exist', () => {
      beforeEach(ctx => {
        ctx.container.start = sinon.stub().yields()
        ctx.container.inspect = sinon
          .stub()
          .callsArgWith(0, { statusCode: 404 })
        ctx.DockerRunner.startContainer(
          ctx.options,
          ctx.volumes,
          ctx.attachStreamHandler,
          ctx.callback
        )
      })

      it('should create the container', ctx => {
        ctx.createContainer.calledWith(ctx.options).should.equal(true)
      })

      it('should call the callback and stream handler', ctx => {
        ctx.attachStreamHandler.called.should.equal(true)
        ctx.callback.called.should.equal(true)
      })

      it('should attach to the container', ctx => {
        ctx.DockerRunner.attachToContainer.called.should.equal(true)
      })

      it('should attach before the container starts', ctx => {
        sinon.assert.callOrder(
          ctx.DockerRunner.attachToContainer,
          ctx.container.start
        )
      })
    })

    describe('when the container is already running', () => {
      beforeEach(ctx => {
        const error = new Error(
          `HTTP code is 304 which indicates error: server error - start: Cannot start container ${ctx.containerName}: The container MOCKID is already running.`
        )
        error.statusCode = 304
        ctx.container.start = sinon.stub().yields(error)
        ctx.container.inspect = sinon.stub().callsArgWith(0)
        ctx.DockerRunner.startContainer(
          ctx.options,
          ctx.volumes,
          ctx.attachStreamHandler,
          ctx.callback
        )
      })

      it('should not try to create the container', ctx => {
        ctx.createContainer.called.should.equal(false)
      })

      it('should call the callback  and stream handler without an error', ctx => {
        ctx.attachStreamHandler.called.should.equal(true)
        ctx.callback.called.should.equal(true)
      })
    })

    describe.todo(
      'when the container tries to be created, but already has been (race condition)',
      () => {}
    )
  })

  describe('waitForContainer', () => {
    beforeEach(ctx => {
      ctx.containerId = 'container-id'
      ctx.timeout = 5000
      ctx.container.wait = sinon
        .stub()
        .yields(null, { StatusCode: (ctx.statusCode = 42) })
      ctx.container.kill = sinon.stub().yields()
    })

    describe('when the container returns in time', () => {
      beforeEach(ctx => {
        ctx.DockerRunner.waitForContainer(
          ctx.containerId,
          ctx.timeout,
          {},
          ctx.callback
        )
      })

      it('should wait for the container', ctx => {
        ctx.getContainer.calledWith(ctx.containerId).should.equal(true)
        ctx.container.wait.called.should.equal(true)
      })

      it('should call the callback with the exit', ctx => {
        ctx.callback.calledWith(null, ctx.statusCode).should.equal(true)
      })
    })

    describe('when the container is removed before waiting', () => {
      const err = new Error('not found')
      err.statusCode = 404
      beforeEach(ctx => {
        ctx.container.wait = sinon.stub().yields(err)
      })

      describe('AutoRemove not set', () => {
        beforeEach(ctx => {
          ctx.DockerRunner.waitForContainer(
            ctx.containerId,
            ctx.timeout,
            { HostConfig: {} },
            ctx.callback
          )
        })
        it('should wait for the container', ctx => {
          ctx.getContainer.calledWith(ctx.containerId).should.equal(true)
          ctx.container.wait.called.should.equal(true)
        })
        it('should call the callback with the error', ctx => {
          ctx.callback.calledWith(err).should.equal(true)
        })
      })
      describe('AutoRemove=true', () => {
        beforeEach(ctx => {
          ctx.DockerRunner.waitForContainer(
            ctx.containerId,
            ctx.timeout,
            { HostConfig: { AutoRemove: true } },
            ctx.callback
          )
        })
        it('should wait for the container', ctx => {
          ctx.getContainer.calledWith(ctx.containerId).should.equal(true)
          ctx.container.wait.called.should.equal(true)
        })
        it('should call the callback with exit code 0', ctx => {
          ctx.callback.calledWith(null, 0).should.equal(true)
        })
      })
    })

    describe('when the container does not return before the timeout', () => {
      beforeEach(async ctx => {
        await new Promise((resolve, reject) => {
          ctx.container.wait = function (callback) {
            if (callback == null) {
              callback = function () {}
            }
            setTimeout(() => callback(null, { StatusCode: 42 }), 100)
          }
          ctx.timeout = 5
          ctx.DockerRunner.waitForContainer(
            ctx.containerId,
            ctx.timeout,
            {},
            (...args) => {
              ctx.callback(...Array.from(args || []))
              resolve()
            }
          )
        })
      })

      it('should call kill on the container', ctx => {
        ctx.getContainer.calledWith(ctx.containerId).should.equal(true)
        ctx.container.kill.called.should.equal(true)
      })

      it('should call the callback with an error', ctx => {
        ctx.callback.calledWith(sinon.match(Error)).should.equal(true)

        const errorObj = ctx.callback.args[0][0]
        expect(errorObj.message).to.include('container timed out')
        expect(errorObj.timedout).equal(true)
      })
    })
  })

  describe('destroyOldContainers', () => {
    beforeEach(async ctx => {
      await new Promise((resolve, reject) => {
        const oneHourInSeconds = 60 * 60
        const oneHourInMilliseconds = oneHourInSeconds * 1000
        const nowInSeconds = Date.now() / 1000
        ctx.recentlyAccessProjectId = '68494e7daa5c3680ee7182b1'
        ctx.LastProjectAccess.getLastProjectAccessTime
          .withArgs(ctx.recentlyAccessProjectId)
          .returns(Date.now() - 1)
        ctx.containers = [
          {
            Name: '/project-69b72c66b1a8c2f5846b24a8-container-name',
            Id: 'old-container-id',
            Created: nowInSeconds - oneHourInSeconds - 100,
          },
          {
            Name: '/project-69b72c66b1a8c2f5846b24a9-container-name',
            Id: 'new-container-id',
            Created: nowInSeconds - oneHourInSeconds + 100,
          },
          {
            Name: `/project-${ctx.recentlyAccessProjectId}-container-name`,
            Id: 'recent-access-container-id',
            Created: nowInSeconds - 2 * oneHourInSeconds,
          },
          {
            Name: '/totally-not-a-project-container',
            Id: 'some-random-id',
            Created: nowInSeconds - 2 * oneHourInSeconds,
          },
        ]
        ctx.DockerRunner.MAX_CONTAINER_AGE = oneHourInMilliseconds
        ctx.listContainers.callsArgWith(1, null, ctx.containers)
        ctx.DockerRunner.destroyContainer = sinon.stub().callsArg(3)
        ctx.DockerRunner.destroyOldContainers(error => {
          ctx.callback(error)
          resolve()
        })
      })
    })

    it('should list all containers', ctx => {
      ctx.listContainers.calledWith({ all: true }).should.equal(true)
    })

    it('should destroy old containers', ctx => {
      ctx.DockerRunner.destroyContainer.callCount.should.equal(1)
      ctx.DockerRunner.destroyContainer
        .calledWith(
          'project-69b72c66b1a8c2f5846b24a8-container-name',
          'old-container-id'
        )
        .should.equal(true)
    })

    it('should not destroy new containers', ctx => {
      ctx.DockerRunner.destroyContainer
        .calledWith(
          'project-69b72c66b1a8c2f5846b24a9-container-name',
          'new-container-id'
        )
        .should.equal(false)
    })

    it('should not destroy old containers that were recently used', ctx => {
      ctx.DockerRunner.destroyContainer
        .calledWith(
          'project-68494e7daa5c3680ee7182b1-container-name',
          'recent-access-container-id'
        )
        .should.equal(false)
    })

    it('should not destroy non-project containers', ctx => {
      ctx.DockerRunner.destroyContainer
        .calledWith('totally-not-a-project-container', 'some-random-id')
        .should.equal(false)
    })

    it('should callback the callback', ctx => {
      ctx.callback.called.should.equal(true)
    })
  })

  describe('_destroyContainer', () => {
    beforeEach(ctx => {
      ctx.containerId = 'some_id'
      ctx.fakeContainer = { remove: sinon.stub().callsArgWith(1, null) }
      ctx.Docker.prototype.getContainer = sinon
        .stub()
        .returns(ctx.fakeContainer)
    })

    it('should get the container', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner._destroyContainer(ctx.containerId, false, err => {
          if (err) return reject(err)
          ctx.Docker.prototype.getContainer.callCount.should.equal(1)
          ctx.Docker.prototype.getContainer
            .calledWith(ctx.containerId)
            .should.equal(true)
          resolve()
        })
      })
    })

    it('should try to force-destroy the container when shouldForce=true', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner._destroyContainer(ctx.containerId, true, err => {
          if (err) return reject(err)
          ctx.fakeContainer.remove.callCount.should.equal(1)
          ctx.fakeContainer.remove
            .calledWith({ force: true, v: true })
            .should.equal(true)
          resolve()
        })
      })
    })

    it('should not try to force-destroy the container when shouldForce=false', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner._destroyContainer(ctx.containerId, false, err => {
          if (err) return reject(err)
          ctx.fakeContainer.remove.callCount.should.equal(1)
          ctx.fakeContainer.remove
            .calledWith({ force: false, v: true })
            .should.equal(true)
          resolve()
        })
      })
    })

    it('should not produce an error', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner._destroyContainer(ctx.containerId, false, err => {
          expect(err).to.equal(null)
          resolve()
        })
      })
    })

    describe('when the container is already gone', () => {
      beforeEach(ctx => {
        ctx.fakeError = new Error('woops')
        ctx.fakeError.statusCode = 404
        ctx.fakeContainer = {
          remove: sinon.stub().callsArgWith(1, ctx.fakeError),
        }
        ctx.Docker.prototype.getContainer = sinon
          .stub()
          .returns(ctx.fakeContainer)
      })

      it('should not produce an error', async ctx => {
        await new Promise((resolve, reject) => {
          ctx.DockerRunner._destroyContainer(ctx.containerId, false, err => {
            expect(err).to.equal(null)
            resolve()
          })
        })
      })
    })

    describe('when container.destroy produces an error', () => {
      beforeEach(ctx => {
        ctx.fakeError = new Error('woops')
        ctx.fakeError.statusCode = 500
        ctx.fakeContainer = {
          remove: sinon.stub().callsArgWith(1, ctx.fakeError),
        }
        ctx.Docker.prototype.getContainer = sinon
          .stub()
          .returns(ctx.fakeContainer)
      })

      it('should produce an error', async ctx => {
        await new Promise((resolve, reject) => {
          ctx.DockerRunner._destroyContainer(ctx.containerId, false, err => {
            expect(err).to.not.equal(null)
            expect(err).to.equal(ctx.fakeError)
            resolve()
          })
        })
      })
    })
  })

  describe('kill', () => {
    beforeEach(ctx => {
      ctx.containerId = 'some_id'
      ctx.fakeContainer = { kill: sinon.stub().callsArgWith(0, null) }
      ctx.Docker.prototype.getContainer = sinon
        .stub()
        .returns(ctx.fakeContainer)
    })

    it('should get the container', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner.kill(ctx.containerId, err => {
          if (err) return reject(err)
          ctx.Docker.prototype.getContainer.callCount.should.equal(1)
          ctx.Docker.prototype.getContainer
            .calledWith(ctx.containerId)
            .should.equal(true)
          resolve()
        })
      })
    })

    it('should try to force-destroy the container', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner.kill(ctx.containerId, err => {
          if (err) return reject(err)
          ctx.fakeContainer.kill.callCount.should.equal(1)
          resolve()
        })
      })
    })

    it('should not produce an error', async ctx => {
      await new Promise((resolve, reject) => {
        ctx.DockerRunner.kill(ctx.containerId, err => {
          expect(err).to.equal(undefined)
          resolve()
        })
      })
    })

    describe('when the container is not actually running', () => {
      beforeEach(ctx => {
        ctx.fakeError = new Error('woops')
        ctx.fakeError.statusCode = 500
        ctx.fakeError.message =
          'Cannot kill container <whatever> is not running'
        ctx.fakeContainer = {
          kill: sinon.stub().callsArgWith(0, ctx.fakeError),
        }
        ctx.Docker.prototype.getContainer = sinon
          .stub()
          .returns(ctx.fakeContainer)
      })

      it('should not produce an error', async ctx => {
        await new Promise((resolve, reject) => {
          ctx.DockerRunner.kill(ctx.containerId, err => {
            expect(err).to.equal(undefined)
            resolve()
          })
        })
      })
    })

    describe('when Docker 29 says the container is not running', () => {
      beforeEach(ctx => {
        ctx.fakeError = new Error(
          '(HTTP code 409) unexpected - cannot kill container: some_id: container 0123abcd is not running '
        )
        ctx.fakeError.statusCode = 409
        ctx.fakeContainer = {
          kill: sinon.stub().callsArgWith(0, ctx.fakeError),
        }
        ctx.Docker.prototype.getContainer = sinon
          .stub()
          .returns(ctx.fakeContainer)
      })

      it('should not produce an error', async ctx => {
        await new Promise((resolve, reject) => {
          ctx.DockerRunner.kill(ctx.containerId, err => {
            expect(err).to.equal(undefined)
            resolve()
          })
        })
      })
    })

    describe('when container.kill produces a legitimate error', () => {
      beforeEach(ctx => {
        ctx.fakeError = new Error('woops')
        ctx.fakeError.statusCode = 500
        ctx.fakeError.message = 'Totally legitimate reason to throw an error'
        ctx.fakeContainer = {
          kill: sinon.stub().callsArgWith(0, ctx.fakeError),
        }
        ctx.Docker.prototype.getContainer = sinon
          .stub()
          .returns(ctx.fakeContainer)
      })

      it('should produce an error', async ctx => {
        await new Promise((resolve, reject) => {
          ctx.DockerRunner.kill(ctx.containerId, err => {
            expect(err).to.not.equal(undefined)
            expect(err).to.equal(ctx.fakeError)
            resolve()
          })
        })
      })
    })
  })

  describe('stopping a compile', () => {
    beforeEach(ctx => {
      ctx.containerId = 'container-id'
      ctx.Settings.clsi.gracefulStopTimeout = 1000
      ctx.exitCode = 0
      ctx.exec = {
        start: sinon.stub().callsFake((options, callback) => {
          const stream = new EventEmitter()
          stream.resume = () => setImmediate(() => stream.emit('end'))
          callback(null, stream)
        }),
        inspect: sinon
          .stub()
          .callsFake(callback => callback(null, { ExitCode: ctx.exitCode })),
      }
      ctx.container.exec = sinon.stub().yields(null, ctx.exec)
      ctx.container.pause = sinon.stub().yields()
      ctx.container.unpause = sinon.stub().yields()
      // the container exits once it is killed
      ctx.container.wait = callback => {
        ctx.containerExits = () => callback(null, { StatusCode: 137 })
      }
      ctx.container.kill = sinon.stub().callsFake(callback => {
        if (ctx.containerExits) {
          setImmediate(ctx.containerExits)
        }
        callback()
      })
      ctx.waitForContainer = timeout =>
        new Promise(resolve => {
          ctx.DockerRunner.waitForContainer(
            ctx.containerId,
            timeout,
            {},
            (...args) => resolve(args)
          )
        })
    })

    describe('when the time is up', () => {
      it('lets TeX finish the PDF before killing the container', async ctx => {
        const [error] = await ctx.waitForContainer(5)
        expect(ctx.container.exec).to.have.been.calledWithMatch({
          Cmd: ['sh', '-c', sinon.match(/kill -INT/)],
        })
        expect(ctx.container.exec.calledBefore(ctx.container.kill)).to.equal(
          true
        )
        expect(ctx.container.kill).to.have.been.calledOnce
        expect(error.timedout).to.equal(true)
        expect(error.stoppedCleanly).to.equal(true)
      })

      it('reports when the files may be incomplete', async ctx => {
        ctx.exitCode = 3
        const [error] = await ctx.waitForContainer(5)
        expect(error.timedout).to.equal(true)
        expect(error.stoppedCleanly).to.equal(false)
      })

      it('still kills the container when the stop script fails', async ctx => {
        ctx.container.exec = sinon.stub().yields(new Error('exec failed'))
        const [error] = await ctx.waitForContainer(5)
        expect(ctx.container.kill).to.have.been.calledOnce
        expect(error.timedout).to.equal(true)
        expect(error.stoppedCleanly).to.equal(false)
      })
    })

    describe('when the user stops the compile', () => {
      it('stops it gracefully', async ctx => {
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.kill(ctx.containerId)
        const [error, exitCode, info] = await waiting
        expect(error).not.to.exist
        expect(exitCode).to.equal(137)
        expect(info.stoppedCleanly).to.equal(true)
        expect(ctx.container.exec).to.have.been.calledOnce
      })

      it('kills a container it is not waiting for', async ctx => {
        await ctx.DockerRunner.promises.kill('another-container')
        expect(ctx.container.exec).not.to.have.been.called
        expect(ctx.container.kill).to.have.been.calledOnce
      })
    })

    // The daemon answers the wait request long after the container has exited.
    // Asked to run the stop script in it or to kill it, it says that the
    // container is not running (messages as from Docker 29.10).
    describe('when the docker daemon is slow to answer the wait request', () => {
      beforeEach(ctx => {
        ctx.Settings.clsi.docker.exitCheckInterval = 0
        ctx.waitDelay = 200
        // the container's state as the daemon reports it
        ctx.state = { Running: true, Paused: false, Status: 'running' }
        ctx.exits = exitCode => {
          ctx.state = {
            Running: false,
            Paused: false,
            Status: 'exited',
            ExitCode: exitCode,
          }
        }
        const notRunning = message => {
          const error = new Error(`(HTTP code 409) ${message} `)
          error.statusCode = 409
          return error
        }
        ctx.container.inspect = sinon
          .stub()
          .callsFake(callback => callback(null, { State: { ...ctx.state } }))
        ctx.container.exec = sinon.stub().callsFake((options, callback) => {
          if (ctx.state.Running) {
            callback(null, ctx.exec)
          } else {
            callback(
              notRunning(
                'container stopped/paused - container 0123abcd is not running'
              )
            )
          }
        })
        ctx.container.kill = sinon.stub().callsFake(callback => {
          if (ctx.state.Running) {
            ctx.exits(137)
            callback()
          } else {
            callback(
              notRunning(
                'unexpected - cannot kill container: container-id: container 0123abcd is not running'
              )
            )
          }
        })
        ctx.container.wait = callback => {
          setTimeout(
            () => callback(null, { StatusCode: ctx.state.ExitCode }),
            ctx.waitDelay
          )
        }
        ctx.calls = []
        ctx.waitForContainer = timeout =>
          new Promise(resolve => {
            ctx.DockerRunner.waitForContainer(
              ctx.containerId,
              timeout,
              {},
              (...args) => {
                ctx.calls.push(args)
                resolve(args)
              }
            )
          })
      })

      it('reports a compile that ended before its time ran out as finished', async ctx => {
        ctx.exits(0)
        const [error, exitCode] = await ctx.waitForContainer(5)
        expect(error).not.to.exist
        expect(exitCode).to.equal(0)
        expect(ctx.container.exec).not.to.have.been.called
        expect(ctx.container.kill).not.to.have.been.called

        // the late answer to the wait request changes nothing
        await new Promise(resolve => setTimeout(resolve, ctx.waitDelay + 50))
        expect(ctx.calls).to.have.length(1)
      })

      it('keeps the exit code of a failed compile', async ctx => {
        ctx.exits(12)
        const [error, exitCode] = await ctx.waitForContainer(5)
        expect(error).not.to.exist
        expect(exitCode).to.equal(12)
      })

      it('looks again when the stop script and the kill find it not running', async ctx => {
        // the daemon records the exit just after it is first asked
        ctx.container.inspect.onFirstCall().callsFake(callback => {
          const info = { State: { ...ctx.state } }
          ctx.exits(0)
          callback(null, info)
        })
        const [error, exitCode] = await ctx.waitForContainer(5)
        expect(error).not.to.exist
        expect(exitCode).to.equal(0)
        expect(ctx.container.exec).to.have.been.calledOnce
        expect(ctx.container.kill).to.have.been.calledOnce
        expect(ctx.container.inspect).to.have.been.calledTwice
        expect(ctx.calls).to.have.length(1)
      })

      it('still times out a compile that the stop reached', async ctx => {
        ctx.Settings.clsi.docker.exitCheckInterval = 10
        const [error] = await ctx.waitForContainer(5)
        expect(ctx.container.exec).to.have.been.calledOnce
        expect(ctx.container.kill).to.have.been.calledOnce
        expect(error.timedout).to.equal(true)
        expect(error.stoppedCleanly).to.equal(true)
      })

      it('reports the exit without waiting for the time to run out', async ctx => {
        ctx.Settings.clsi.docker.exitCheckInterval = 10
        ctx.container.wait = () => {} // never answered
        const waiting = ctx.waitForContainer(60_000)
        await new Promise(resolve => setTimeout(resolve, 30))
        ctx.exits(0)
        const result = await Promise.race([
          waiting,
          new Promise(resolve => setTimeout(resolve, 1000, 'still waiting')),
        ])
        expect(result).to.deep.equal([null, 0, { stoppedCleanly: false }])
        expect(ctx.container.exec).not.to.have.been.called
        expect(ctx.container.kill).not.to.have.been.called
      })

      it('does not stop a compile that ended before the user stopped it', async ctx => {
        const waiting = ctx.waitForContainer(60_000)
        ctx.exits(0)
        await ctx.DockerRunner.promises.kill(ctx.containerId)
        const [error, exitCode] = await waiting
        expect(error).not.to.exist
        expect(exitCode).to.equal(0)
        expect(ctx.container.exec).not.to.have.been.called
        expect(ctx.container.kill).not.to.have.been.called
      })
    })

    describe('suspend and resume', () => {
      it('does not count the time a compile is paused', async ctx => {
        const waiting = ctx.waitForContainer(40)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        expect(ctx.container.pause).to.have.been.calledOnce
        await new Promise(resolve => setTimeout(resolve, 80))
        expect(ctx.container.kill).not.to.have.been.called

        await ctx.DockerRunner.promises.resume(ctx.containerId)
        expect(ctx.container.unpause).to.have.been.calledOnce
        const [error] = await waiting
        expect(error.timedout).to.equal(true)
        expect(ctx.container.kill).to.have.been.calledOnce
      })

      it('resumes a paused compile before stopping it', async ctx => {
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        await ctx.DockerRunner.promises.kill(ctx.containerId)
        await waiting
        expect(ctx.container.unpause.calledBefore(ctx.container.exec)).to.equal(
          true
        )
      })

      it('stops a compile that stays paused for too long', async ctx => {
        ctx.Settings.clsi.docker.maxPausedTime = 20
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        const [error] = await waiting
        expect(error.timedout).to.equal(true)
        expect(ctx.container.unpause).to.have.been.calledOnce
      })

      it('fails for a container that is not running', async ctx => {
        let error
        try {
          await ctx.DockerRunner.promises.suspend('another-container')
        } catch (err) {
          error = err
        }
        expect(error?.name).to.equal('NotFoundError')
        expect(ctx.container.pause).not.to.have.been.called
      })

      it('keeps the pages when a compile is stopped while it is being paused', async ctx => {
        // Docker runs no command in a paused container (messages as from
        // Docker 29.10).
        let paused = false
        let finishPause
        ctx.container.pause = sinon.stub().callsFake(callback => {
          paused = true
          finishPause = callback
        })
        ctx.container.unpause = sinon.stub().callsFake(callback => {
          paused = false
          callback()
        })
        ctx.container.exec = sinon
          .stub()
          .callsFake((options, callback) =>
            paused
              ? callback(new Error('container container-id is paused'))
              : callback(null, ctx.exec)
          )
        const waiting = ctx.waitForContainer(60_000)
        const suspending = ctx.DockerRunner.promises.suspend(ctx.containerId)
        const killing = ctx.DockerRunner.promises.kill(ctx.containerId)
        await new Promise(resolve => setTimeout(resolve, 10))
        finishPause()
        await killing
        const [, exitCode, info] = await waiting
        expect(exitCode).to.equal(137)
        expect(info.stoppedCleanly).to.equal(true)
        await suspending
      })

      it('keeps the pages when a compile is stopped while it is being resumed', async ctx => {
        let paused = true
        let finishUnpause
        ctx.container.unpause = sinon.stub().callsFake(callback => {
          if (!paused) {
            callback(new Error('Container container-id is not paused'))
            return
          }
          paused = false
          finishUnpause = callback
        })
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        const resuming = ctx.DockerRunner.promises
          .resume(ctx.containerId)
          .catch(error => error)
        const killing = ctx.DockerRunner.promises.kill(ctx.containerId)
        await new Promise(resolve => setTimeout(resolve, 10))
        finishUnpause()
        await killing
        const [, exitCode, info] = await waiting
        expect(exitCode).to.equal(137)
        expect(info.stoppedCleanly).to.equal(true)
        expect((await resuming)?.name).to.equal('NotFoundError')
      })

      it('does not stop the next compile when one ends just as it is resumed', async ctx => {
        let finishUnpause
        ctx.container.unpause = callback => {
          finishUnpause = callback
        }
        const first = ctx.waitForContainer(30)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        const resuming = ctx.DockerRunner.promises
          .resume(ctx.containerId)
          .catch(error => error)
        ctx.containerExits()
        await first
        // the next compile of the project, in a container of the same name
        const second = ctx.waitForContainer(60_000)
        finishUnpause()
        await resuming
        await new Promise(resolve => setTimeout(resolve, 60))
        expect(ctx.container.kill).not.to.have.been.called
        ctx.containerExits()
        await second
      })

      it('killNow unpauses a paused compile before killing it', async ctx => {
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        await new Promise((resolve, reject) =>
          ctx.DockerRunner.killNow(ctx.containerId, err =>
            err ? reject(err) : resolve()
          )
        )
        await waiting
        expect(ctx.container.unpause).to.have.been.calledOnce
        expect(ctx.container.kill).to.have.been.calledOnce
        expect(ctx.container.unpause.calledBefore(ctx.container.kill)).to.equal(
          true
        )
        expect(ctx.container.exec).not.to.have.been.called
      })

      it('killNow still kills a paused compile if unpause fails', async ctx => {
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        ctx.container.unpause = sinon.stub().yields(new Error('already active'))
        await new Promise((resolve, reject) =>
          ctx.DockerRunner.killNow(ctx.containerId, err =>
            err ? reject(err) : resolve()
          )
        )
        await waiting
        expect(ctx.container.unpause).to.have.been.calledOnce
        expect(ctx.container.kill).to.have.been.calledOnce
      })

      it('killNow skips unpause when the container is not paused', async ctx => {
        const waiting = ctx.waitForContainer(60_000)
        await new Promise((resolve, reject) =>
          ctx.DockerRunner.killNow(ctx.containerId, err =>
            err ? reject(err) : resolve()
          )
        )
        await waiting
        expect(ctx.container.unpause).not.to.have.been.called
        expect(ctx.container.kill).to.have.been.calledOnce
      })

      it('does not arm a paused timer or stop the next compile when suspend finishes after exit', async ctx => {
        let finishPause
        ctx.Settings.clsi.docker.maxPausedTime = 20
        ctx.container.pause = sinon.stub().callsFake(callback => {
          finishPause = callback
        })
        const first = ctx.waitForContainer(60_000)
        const suspending = ctx.DockerRunner.promises
          .suspend(ctx.containerId)
          .catch(error => error)
        ctx.containerExits()
        await first
        // next compile reuses the same container name
        const second = ctx.waitForContainer(60_000)
        finishPause()
        expect((await suspending)?.name).to.equal('NotFoundError')
        await new Promise(resolve => setTimeout(resolve, 60))
        expect(ctx.container.kill).not.to.have.been.called
        ctx.containerExits()
        await second
      })

      it('serializes suspend while resume is in flight', async ctx => {
        let finishUnpause
        ctx.container.unpause = sinon.stub().yields()
        ctx.container.unpause.onFirstCall().callsFake(callback => {
          finishUnpause = callback
        })
        const waiting = ctx.waitForContainer(60_000)
        await ctx.DockerRunner.promises.suspend(ctx.containerId)
        const resuming = ctx.DockerRunner.promises.resume(ctx.containerId)
        const suspending = ctx.DockerRunner.promises.suspend(ctx.containerId)
        await new Promise(resolve => setTimeout(resolve, 10))
        expect(ctx.container.pause.callCount).to.equal(1)
        finishUnpause()
        await Promise.all([resuming, suspending])
        expect(ctx.container.pause.callCount).to.equal(2)
        await ctx.DockerRunner.promises.kill(ctx.containerId)
        await waiting
      })

      it('serializes resume while suspend is in flight', async ctx => {
        let finishPause
        ctx.container.pause = sinon.stub().callsFake(callback => {
          finishPause = callback
        })
        const waiting = ctx.waitForContainer(60_000)
        const suspending = ctx.DockerRunner.promises.suspend(ctx.containerId)
        const resuming = ctx.DockerRunner.promises.resume(ctx.containerId)
        await new Promise(resolve => setTimeout(resolve, 10))
        expect(ctx.container.unpause.callCount).to.equal(0)
        finishPause()
        await Promise.all([suspending, resuming])
        expect(ctx.container.unpause.callCount).to.equal(1)
        await ctx.DockerRunner.promises.kill(ctx.containerId)
        await waiting
      })

      it('killNow waits for an in-flight suspend and unpauses before killing', async ctx => {
        let finishPause
        ctx.container.pause = sinon.stub().callsFake(callback => {
          finishPause = callback
        })
        const waiting = ctx.waitForContainer(60_000)
        const suspending = ctx.DockerRunner.promises.suspend(ctx.containerId)
        const killing = new Promise((resolve, reject) =>
          ctx.DockerRunner.killNow(ctx.containerId, err =>
            err ? reject(err) : resolve()
          )
        )
        await new Promise(resolve => setTimeout(resolve, 10))
        expect(ctx.container.kill).not.to.have.been.called
        finishPause()
        await Promise.all([suspending, killing])
        await waiting
        expect(ctx.container.unpause).to.have.been.calledOnce
        expect(ctx.container.kill).to.have.been.calledOnce
        expect(ctx.container.unpause.calledBefore(ctx.container.kill)).to.equal(
          true
        )
      })

      it('does not extend remaining time when the clock jumps backward before suspend', async ctx => {
        const realNow = Date.now
        let now = realNow()
        const clock = sinon.stub(Date, 'now').callsFake(() => now)
        try {
          const waiting = ctx.waitForContainer(50)
          now -= 500
          await ctx.DockerRunner.promises.suspend(ctx.containerId)
          await ctx.DockerRunner.promises.resume(ctx.containerId)
          const [error] = await Promise.race([
            waiting,
            new Promise(resolve =>
              setTimeout(() => resolve([{ timedout: false }]), 150)
            ),
          ])
          expect(error.timedout).to.equal(true)
        } finally {
          clock.restore()
        }
      })
    })
  })

  describe('attachToContainer', () => {
    it('finishes the stream handler when the stream errors and closes without end', async ctx => {
      const stream = new EventEmitter()
      ctx.container.attach = sinon.stub().yields(null, stream)
      ctx.container.modem = { demuxStream: sinon.stub() }
      const handler = sinon.stub()
      await new Promise((resolve, reject) => {
        ctx.DockerRunner.attachToContainer('container-id', handler, err =>
          err ? reject(err) : resolve()
        )
      })
      stream.emit('error', new Error('socket hang up'))
      stream.emit('close')
      expect(handler).to.have.been.calledOnceWithExactly(null, {
        stdout: '',
        stderr: '',
      })
    })

    it('calls the stream handler only once when both end and close fire', async ctx => {
      const stream = new EventEmitter()
      ctx.container.attach = sinon.stub().yields(null, stream)
      ctx.container.modem = { demuxStream: sinon.stub() }
      const handler = sinon.stub()
      await new Promise((resolve, reject) => {
        ctx.DockerRunner.attachToContainer('container-id', handler, err =>
          err ? reject(err) : resolve()
        )
      })
      stream.emit('end')
      stream.emit('close')
      expect(handler).to.have.been.calledOnce
    })
  })

  describe('stopping while the container is still starting', () => {
    it('cancels without failing or starting the container', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishInspect
      ctx.container.inspect = sinon.stub().callsFake(callback => {
        finishInspect = callback
      })
      ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().yields()
      ctx.container.wait = sinon.stub()
      ctx.container.kill = sinon
        .stub()
        .yields(
          Object.assign(new Error('no such container'), { statusCode: 404 })
        )
      ctx.createContainer.yields(null, ctx.container)

      const runDone = Promise.withResolvers()
      const containerName = ctx.DockerRunner.run(
        'project-1',
        ['latexmk'],
        '/compiles/project-1',
        null,
        10_000,
        {},
        'standard',
        null,
        (err, output) => runDone.resolve({ err, output })
      )

      const killResult = await new Promise(resolve =>
        ctx.DockerRunner.kill(containerName, err => resolve(err))
      )
      finishInspect(Object.assign(new Error('not found'), { statusCode: 404 }))
      const { err } = await runDone.promise

      expect(killResult).to.not.exist
      expect(err).to.have.property('terminated', true)
      expect(err).to.have.property('stoppedCleanly', true)
      expect(ctx.createContainer).not.to.have.been.called
      expect(ctx.container.start).not.to.have.been.called
    })

    it('stops the container as soon as waitForContainer begins if kill arrived during start', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishStart
      ctx.container.inspect = sinon.stub().yields(null, {})
      ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().callsFake(callback => {
        finishStart = callback
      })
      ctx.container.wait = sinon.stub()
      const execStream = Object.assign(new EventEmitter(), {
        resume() {
          queueMicrotask(() => execStream.emit('end'))
        },
      })
      const exec = {
        start: sinon.stub().yields(null, execStream),
        inspect: sinon.stub().yields(null, { ExitCode: 0 }),
      }
      ctx.container.kill = sinon.stub().yields()
      ctx.container.exec = sinon.stub().yields(null, exec)

      const containerName = ctx.DockerRunner.run(
        'project-2',
        ['latexmk'],
        '/compiles/project-2',
        null,
        10_000,
        {},
        'standard',
        null,
        () => {}
      )
      await new Promise(resolve => setImmediate(resolve))
      const killResult = await new Promise(resolve =>
        ctx.DockerRunner.kill(containerName, err => resolve(err))
      )
      finishStart()
      await new Promise(resolve => setTimeout(resolve, 20))

      expect(killResult).to.not.exist
      expect(ctx.container.kill).to.have.been.calledOnce
    })

    it('does not retry after a 500 error if stopped while starting', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishStart
      ctx.container.inspect = sinon.stub().yields(null, {})
      ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().callsFake(callback => {
        finishStart = callback
      })
      const runDone = Promise.withResolvers()
      const containerName = ctx.DockerRunner.run(
        'project-3',
        ['latexmk'],
        '/compiles/project-3',
        null,
        10_000,
        {},
        'standard',
        null,
        err => runDone.resolve(err)
      )
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve =>
        ctx.DockerRunner.kill(containerName, () => resolve())
      )
      finishStart(Object.assign(new Error('boom'), { statusCode: 500 }))
      const err = await runDone.promise

      expect(err).to.have.property('terminated', true)
      expect(err).to.have.property('stoppedCleanly', true)
      expect(ctx.container.start).to.have.been.calledOnce
    })

    it('does not kill the next compile when a late stop finishes after exit', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      const starts = []
      const waits = []
      let finishExecInspect
      const streams = []
      ctx.container.inspect = sinon.stub().yields(null, {})
      ctx.container.attach = sinon.stub().callsFake((opts, callback) => {
        const stream = new EventEmitter()
        streams.push(stream)
        callback(null, stream)
      })
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().callsFake(callback => {
        starts.push(callback)
      })
      ctx.container.wait = sinon.stub().callsFake(callback => {
        waits.push(callback)
      })
      const execStream = Object.assign(new EventEmitter(), {
        resume() {
          queueMicrotask(() => execStream.emit('end'))
        },
      })
      const exec = {
        start: sinon.stub().yields(null, execStream),
        inspect: sinon.stub().callsFake(callback => {
          finishExecInspect = callback
        }),
      }
      ctx.container.kill = sinon.stub().yields()
      ctx.container.exec = sinon.stub().yields(null, exec)

      const firstDone = Promise.withResolvers()
      const containerName = ctx.DockerRunner.run(
        'project-4',
        ['latexmk'],
        '/compiles/project-4',
        null,
        10_000,
        {},
        'standard',
        null,
        err => firstDone.resolve(err)
      )
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve =>
        ctx.DockerRunner.kill(containerName, () => resolve())
      )
      starts[0]()
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(finishExecInspect).to.be.a('function')

      // The first compile exits cleanly while its stop script is still wrapping up.
      waits[0](null, { StatusCode: 0 })
      streams[0].emit('end')
      await firstDone.promise
      const secondDone = Promise.withResolvers()
      const secondName = ctx.DockerRunner.run(
        'project-4',
        ['latexmk'],
        '/compiles/project-4',
        null,
        10_000,
        {},
        'standard',
        null,
        err => secondDone.resolve(err)
      )
      expect(secondName).to.equal(containerName)
      await new Promise(resolve => setImmediate(resolve))
      starts[1]()
      await new Promise(resolve => setImmediate(resolve))
      expect(waits).to.have.lengthOf(2)

      // The stop script of the first compile now finishes.
      finishExecInspect(null, { ExitCode: 0 })
      await new Promise(resolve => setTimeout(resolve, 20))

      expect(ctx.container.kill).not.to.have.been.called
      waits[1](null, { StatusCode: 0 })
      streams[1].emit('end')
      await secondDone.promise
    })

    it('cancels starting without starting the container when killNow arrives during inspect', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishInspect
      ctx.container.inspect = sinon.stub().callsFake(callback => {
        finishInspect = callback
      })
      ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().yields()
      ctx.container.wait = sinon.stub().yields(new Error('started'))
      ctx.container.kill = sinon
        .stub()
        .yields(
          Object.assign(new Error('no such container'), { statusCode: 404 })
        )
      ctx.createContainer.yields(null, ctx.container)

      const runDone = Promise.withResolvers()
      const containerName = ctx.DockerRunner.run(
        'project-5',
        ['latexmk'],
        '/compiles/project-5',
        null,
        10_000,
        {},
        'standard',
        null,
        err => runDone.resolve(err)
      )

      const killErr = await new Promise(resolve =>
        ctx.DockerRunner.killNow(containerName, err => resolve(err))
      )
      finishInspect(Object.assign(new Error('not found'), { statusCode: 404 }))
      const err = await runDone.promise

      expect(killErr).to.not.exist
      expect(err).to.have.property('terminated', true)
      expect(ctx.createContainer).not.to.have.been.called
      expect(ctx.container.start).not.to.have.been.called
      expect(ctx.container.kill).not.to.have.been.called
    })

    it('kills the container immediately without graceful stop when killNow arrived during start', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishStart
      ctx.container.inspect = sinon.stub().yields(null, {})
      ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().callsFake(callback => {
        finishStart = callback
      })
      ctx.container.wait = sinon.stub()
      ctx.container.exec = sinon.stub()
      ctx.container.kill = sinon.stub().yields()

      const containerName = ctx.DockerRunner.run(
        'project-6',
        ['latexmk'],
        '/compiles/project-6',
        null,
        10_000,
        {},
        'standard',
        null,
        () => {}
      )
      await new Promise(resolve => setImmediate(resolve))
      const killErr = await new Promise(resolve =>
        ctx.DockerRunner.killNow(containerName, err => resolve(err))
      )
      expect(killErr).to.not.exist
      expect(ctx.container.kill).not.to.have.been.called
      finishStart()
      await new Promise(resolve => setTimeout(resolve, 20))

      expect(ctx.container.exec).not.to.have.been.called
      expect(ctx.container.kill).to.have.been.calledOnce
    })

    it('cancels a 500 retry when kill arrives during destroyContainer after waitForContainer failed', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishRemove
      ctx.container.inspect = sinon.stub().yields(null, {})
      ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub().yields()
      ctx.container.wait = sinon
        .stub()
        .yields(Object.assign(new Error('daemon error'), { statusCode: 500 }))
      ctx.container.remove = sinon.stub().callsFake((opts, callback) => {
        finishRemove = callback
      })
      ctx.container.kill = sinon
        .stub()
        .yields(
          Object.assign(new Error('no such container'), { statusCode: 404 })
        )

      const runDone = Promise.withResolvers()
      const containerName = ctx.DockerRunner.run(
        'project-7',
        ['latexmk'],
        '/compiles/project-7',
        null,
        10_000,
        {},
        'standard',
        null,
        err => runDone.resolve(err)
      )
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(finishRemove).to.be.a('function')

      const killErr = await new Promise(resolve =>
        ctx.DockerRunner.kill(containerName, err => resolve(err))
      )
      finishRemove()
      const err = await runDone.promise

      expect(killErr).to.not.exist
      expect(err).to.have.property('terminated', true)
      expect(err).to.have.property('stoppedCleanly', true)
      expect(ctx.container.start).to.have.been.calledOnce
    })

    it('stops a container that was running already when the stop arrives during attach', async ctx => {
      ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
      ctx.Settings.clsi.docker.image = 'texlive:2026.1'
      let finishAttach
      const stream = Object.assign(new EventEmitter(), {
        destroy: sinon.stub(),
      })
      ctx.container.inspect = sinon.stub().yields(null, {})
      ctx.container.attach = sinon.stub().callsFake((opts, callback) => {
        finishAttach = callback
      })
      ctx.container.modem = { demuxStream: sinon.stub() }
      ctx.container.start = sinon.stub()
      ctx.container.kill = sinon.stub().yields()

      const runDone = Promise.withResolvers()
      const containerName = ctx.DockerRunner.run(
        'project-8',
        ['latexmk'],
        '/compiles/project-8',
        null,
        10_000,
        {},
        'standard',
        null,
        err => runDone.resolve(err)
      )
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve =>
        ctx.DockerRunner.kill(containerName, () => resolve())
      )
      finishAttach(null, stream)
      const err = await runDone.promise

      expect(err).to.have.property('terminated', true)
      expect(ctx.container.start).not.to.have.been.called
      expect(ctx.container.kill).to.have.been.calledOnce
      expect(stream.destroy).to.have.been.calledOnce
    })

    for (const how of ['kill', 'killNow']) {
      it(`does not start again after a 500 error of a compile that ${how} stopped`, async ctx => {
        ctx.Settings.path.sandboxedCompilesHostDirCompiles = '/host/compiles'
        ctx.Settings.clsi.docker.image = 'texlive:2026.1'
        let finishWait
        const execStream = Object.assign(new EventEmitter(), {
          resume() {
            queueMicrotask(() => execStream.emit('end'))
          },
        })
        ctx.container.inspect = sinon.stub().yields(null, {})
        ctx.container.attach = sinon.stub().yields(null, new EventEmitter())
        ctx.container.modem = { demuxStream: sinon.stub() }
        ctx.container.start = sinon.stub().yields()
        ctx.container.wait = sinon.stub().callsFake(callback => {
          finishWait = callback
        })
        ctx.container.exec = sinon.stub().yields(null, {
          start: sinon.stub().yields(null, execStream),
          inspect: sinon.stub().yields(null, { ExitCode: 0 }),
        })
        ctx.container.kill = sinon.stub().yields()
        ctx.container.remove = sinon.stub().yields()

        const runDone = Promise.withResolvers()
        const containerName = ctx.DockerRunner.run(
          'project-9',
          ['latexmk'],
          '/compiles/project-9',
          null,
          10_000,
          {},
          'standard',
          null,
          err => runDone.resolve(err)
        )
        await new Promise(resolve => setTimeout(resolve, 20))
        await new Promise(resolve =>
          ctx.DockerRunner[how](containerName, () => resolve())
        )
        finishWait(
          Object.assign(new Error('daemon error'), { statusCode: 500 })
        )
        const err = await runDone.promise

        expect(err).to.have.property('terminated', true)
        expect(ctx.container.start).to.have.been.calledOnce
      })
    }
  })

  describe('killPausedContainers', () => {
    it('stops paused compile containers', async ctx => {
      ctx.listContainers.callsArgWith(1, null, [
        { Id: 'paused-compile', Names: ['/project-abc-123'] },
        { Id: 'something-else', Names: ['/other'] },
      ])
      ctx.container.unpause = sinon.stub().yields()
      ctx.container.kill = sinon.stub().yields()
      await new Promise(resolve =>
        ctx.DockerRunner.killPausedContainers(resolve)
      )
      expect(ctx.listContainers).to.have.been.calledWith({
        filters: { status: ['paused'] },
      })
      expect(ctx.getContainer).to.have.been.calledWith('paused-compile')
      expect(ctx.getContainer).not.to.have.been.calledWith('something-else')
      expect(ctx.container.kill).to.have.been.calledOnce
    })
  })

  describe('in a container that stays up', () => {
    beforeEach(ctx => {
      ctx.Settings.clsi.docker.warmContainers = 5
      ctx.Settings.path.outputDir = Path.join(os.tmpdir(), 'warm-output')
      ctx.Settings.clsi.docker.compileGroupConfig = {
        standard: { 'HostConfig.Memory': 1000 },
      }
      const calls = (ctx.calls = [])
      const state = (ctx.state = {
        running: false,
        oomKilled: false,
        usesMuchMemory: false,
        exitCode: 0,
        gone: false,
        startError: null,
        killError: null,
      })
      const notFound = () =>
        Object.assign(new Error('gone'), { statusCode: 404 })
      const called = name => calls.push(name)
      ctx.stream = new EventEmitter()
      const exec = {
        start(options, cb) {
          cb(null, ctx.stream)
          setTimeout(() => ctx.stream.emit('end'), 5)
        },
        inspect: cb =>
          state.gone
            ? cb(notFound())
            : cb(null, { Running: false, ExitCode: state.exitCode }),
      }
      Object.assign(ctx.container, {
        modem: { demuxStream() {} },
        inspect: cb =>
          state.gone
            ? cb(notFound())
            : cb(null, {
                State: {
                  Running: state.running,
                  Status: state.running ? 'running' : 'exited',
                  OOMKilled: state.oomKilled,
                },
              }),
        start(cb) {
          called('start')
          if (state.startError) return cb(state.startError)
          state.running = true
          state.oomKilled = false
          cb()
        },
        exec(options, cb) {
          called('exec')
          state.oomKilled = state.usesMuchMemory
          cb(null, exec)
        },
        kill(cb) {
          called('kill')
          if (state.killError) return cb(state.killError)
          state.running = false
          cb()
        },
        wait: cb => cb(null, { StatusCode: 137 }),
      })
      ctx.compile = (exitCode = 0) =>
        new Promise(resolve => {
          state.exitCode = exitCode
          ctx.DockerRunner.run(
            '0123456789abcdef01234567',
            ['latexmk'],
            import.meta.dirname,
            'image',
            60000,
            {},
            'standard',
            null,
            (error, output) => {
              called('done')
              resolve({ error, ...output })
            }
          )
        })
    })

    it('starts the container once for two compiles', async ctx => {
      expect(await ctx.compile(12)).toMatchObject({ exitCode: 12 })
      expect(await ctx.compile(0)).toMatchObject({ exitCode: 0 })
      expect(ctx.calls).toEqual(['start', 'exec', 'done', 'exec', 'done'])
    })

    it('ends the container before it answers when a signal ended the shell', async ctx => {
      await ctx.compile(143)
      expect(ctx.calls).toEqual(['start', 'exec', 'kill', 'done'])
    })

    it('ends the container when the memory ran out, without blaming a compile that succeeded', async ctx => {
      ctx.state.usesMuchMemory = true
      expect(await ctx.compile(0)).toMatchObject({
        exitCode: 0,
        memoryLimitReached: 0,
      })
      expect(ctx.calls).toEqual(['start', 'exec', 'kill', 'done'])
    })

    it('answers once when the container was removed', async ctx => {
      const result = ctx.compile(0)
      ctx.state.gone = true
      expect((await result).error).toMatchObject({ terminated: true })
      expect(ctx.calls.filter(call => call === 'done')).toHaveLength(1)
    })

    it('does not take a container that could not be ended for one with the new folder', async ctx => {
      ctx.state.running = true // from before a restart, with an unknown folder
      ctx.state.killError = new Error('Docker is busy')
      ctx.state.startError = Object.assign(new Error(), { statusCode: 304 })
      await ctx.compile()
      ctx.state.killError = ctx.state.startError = null
      ctx.calls.length = 0
      await ctx.compile()
      expect(ctx.calls).toEqual(['kill', 'start', 'exec', 'done'])
    })

    describe('that sees the outputs', () => {
      beforeEach(async ctx => {
        ctx.outputs = await fsPromises.mkdtemp(Path.join(os.tmpdir(), 'warm-'))
        ctx.Settings.path.outputDir = ctx.outputs
        ctx.folder = Path.join(ctx.outputs, Path.basename(import.meta.dirname))
        ctx.jump = file =>
          new Promise(resolve => {
            ctx.DockerRunner.run(
              Path.basename(import.meta.dirname),
              ['synctex', '-i', file, '-o', '1:2:/compile/output.pdf'],
              Path.join(ctx.folder, 'generated-files', 'b1'),
              'image',
              60000,
              {},
              'synctex-output',
              null,
              (error, output) => resolve({ error, ...output })
            )
          })
        ctx.commands = []
        const exec = ctx.container.exec
        ctx.container.exec = (options, cb) => {
          ctx.commands.push(options.Cmd)
          exec(options, cb)
        }
        return () => fsPromises.rm(ctx.outputs, { recursive: true })
      })

      it('answers a jump with the saved output, whatever the source is called', async ctx => {
        await ctx.compile()
        ctx.calls.length = 0
        expect(await ctx.jump('3:1:/compile/output.pdf_tex')).toMatchObject({
          exitCode: 0,
        })
        expect(ctx.calls).toEqual(['exec'])
        expect(ctx.commands.at(-1)).toEqual([
          'synctex',
          '-i',
          '3:1:/compile/output.pdf_tex',
          '-o',
          '1:2:/outputs/generated-files/b1/output.pdf',
        ])
      })

      it('uses a container of its own, once, when the command is ended', async ctx => {
        await ctx.compile()
        ctx.state.exitCode = 137
        const run = sinon.spy(ctx.DockerRunner, 'run')
        ctx.DockerRunner._runAndWaitForContainer = sinon
          .stub()
          .yields(null, { stdout: 'own' })
        expect(await ctx.jump('3:1:/compile/main.tex')).toMatchObject({
          stdout: 'own',
        })
        expect(run.callCount).toBe(2)
        expect(ctx.DockerRunner._runAndWaitForContainer.callCount).toBe(1)
      })

      it('starts again when a folder was cleaned up while the container started', async ctx => {
        const start = ctx.container.start
        let first = true
        ctx.container.start = async cb => {
          if (first) {
            first = false
            await fsPromises.rmdir(ctx.folder)
            await fsPromises.mkdir(`${ctx.folder}-x`) // another number
            await fsPromises.mkdir(ctx.folder)
          }
          start(cb)
        }
        await ctx.compile()
        expect(ctx.calls).toEqual(['start', 'kill', 'start', 'exec', 'done'])
      })
    })
  })
})
