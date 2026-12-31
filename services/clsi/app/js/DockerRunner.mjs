import { promisify } from 'node:util'
import { setTimeout as setTimeoutPromise } from 'node:timers/promises'
import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import Docker from 'dockerode'
import crypto from 'node:crypto'
import async from 'async'
import LockManager from './DockerLockManager.js'
import Path from 'node:path'
import _ from 'lodash'
import { getLastProjectAccessTime } from './LastProjectAccess.js'
import GracefulStop from './GracefulStop.js'
import * as WarmContainers from './WarmContainers.js'
import * as ReadyContainers from './ReadyContainers.js'
import Errors from './Errors.js'

const dockerode = new Docker()

const ONE_HOUR_IN_MS = 60 * 60 * 1000
const OUTPUTS_TIMEOUT_MS = 10 * 1000
logger.debug('using docker runner')

let containerMonitorTimeout
let containerMonitorInterval
let pausedContainerSweepTimeout
let warmContainerInterval
let readyContainerTimeout
let readyLoopToken = 0

// Containers that are being waited for, by name: their time budget, whether
// they are paused, and how they were stopped.
const runningContainers = new Map()
const startingContainers = new Map()

function stoppedWhileStarting() {
  return Object.assign(new Error('terminated'), {
    terminated: true,
    stoppedCleanly: true,
  })
}

const { gracePeriodMs } = GracefulStop

// A paused compile that is never resumed (for example because web restarted)
// is stopped after this long.
function maxPausedMs() {
  return Settings.clsi?.docker?.maxPausedTime ?? 10 * 60 * 1000
}

// A slow Docker daemon can answer the wait request for a container long after
// the container has exited, so the state of a container we are waiting for is
// also checked this often. 0 turns the check off.
function exitCheckIntervalMs() {
  return Settings.clsi?.docker?.exitCheckInterval ?? 5000
}

// Docker answers that the container "is not running" (HTTP 409) when asked to
// run a command in, or kill, a container that has exited. Docker 29 says
// "cannot kill container: <name>: container <id> is not running"; older
// versions said "Cannot kill container <id> is not running".
function isNotRunningError(error) {
  return /is not running/.test(error?.message ?? '')
}

// The kernel stops a process that writes more than this to one file
function fileSizeLimit() {
  const bytes = (Settings.maxCompileFileMB || 0) * 1024 * 1024
  return bytes > 0 ? [{ Name: 'fsize', Soft: bytes, Hard: bytes }] : []
}

function isInUse(name) {
  return startingContainers.has(name) || runningContainers.has(name)
}

function resolveCompileImage(image, compileGroup) {
  image ??= Settings.clsi.docker.image
  if (
    Settings.clsi.docker.allowedImages &&
    !Settings.clsi.docker.allowedImages.includes(image)
  )
    return null
  return Settings.texliveImageNameOveride != null &&
    compileGroup != 'conversions'
    ? `${Settings.texliveImageNameOveride}/${Path.basename(image)}`
    : image
}

function standardReadyOptions(compileName) {
  if (
    !Settings.path?.sandboxedCompilesHostDirCompiles ||
    !Settings.clsi?.docker?.image
  )
    return null
  const image = resolveCompileImage(null, 'standard')
  if (!image) return null
  const volumes = {
    [Path.join(Settings.path.sandboxedCompilesHostDirCompiles, compileName)]:
      '/compile',
  }
  const env = {
    ...(Settings.texliveOpenoutAny && {
      openout_any: Settings.texliveOpenoutAny,
    }),
    ...(Settings.texliveMaxPrintLine && {
      max_print_line: Settings.texliveMaxPrintLine,
    }),
  }
  const timeout =
    (Settings.defaultFeatures?.compileTimeout > 0
      ? Settings.defaultFeatures.compileTimeout
      : parseInt(process.env.COMPILE_TIMEOUT || '180', 10) || 180) * 1000
  const options = DockerRunner._getContainerOptions(
    [],
    image,
    volumes,
    timeout,
    env,
    'standard',
    null
  )
  return WarmContainers.canStayWarm(options, volumes)
    ? WarmContainers.containerOptions(options, compileName)
    : null
}

// Calls a callback-style dockerode method and returns a promise.
function dockerCall(object, method, ...args) {
  return new Promise((resolve, reject) => {
    object[method](...args, (error, result) =>
      error ? reject(error) : resolve(result)
    )
  })
}

const DockerRunner = {
  run(
    projectId,
    command,
    directory,
    image,
    timeout,
    environment,
    compileGroup,
    cwd,
    callback,
    useWarmContainer = true
  ) {
    const requestedImage = image
    command = command.map(arg =>
      arg.toString().replace('$COMPILE_DIR', '/compile')
    )
    image = resolveCompileImage(image, compileGroup)
    if (!image) {
      return callback(new Error('image not allowed'))
    }

    const localDirectory = directory
    if (compileGroup === 'synctex-output') {
      const warm =
        useWarmContainer &&
        WarmContainers.forOutputs(projectId, image, localDirectory)
      if (warm) {
        DockerRunner._runOnOutputs(warm, command).then(
          output => callback(null, output),
          err => {
            logger.debug({ err, projectId }, 'using a container of its own')
            DockerRunner.run(
              projectId,
              command,
              localDirectory,
              requestedImage,
              timeout,
              environment,
              compileGroup,
              cwd,
              callback,
              false
            )
          }
        )
        return warm.name
      }
      // In: directory = '/overleaf/services/clsi/output/projectId-userId/generated-files/buildId'
      //             directory.split('/').slice(-3) === 'projectId-userId/generated-files/buildId'
      //  sandboxedCompilesHostDirOutput = '/host/output'
      // Out:                  directory = '/host/output/projectId-userId/generated-files/buildId'
      directory = Path.join(
        Settings.path.sandboxedCompilesHostDirOutput,
        ...directory.split('/').slice(-3)
      )
    } else {
      // In:   directory = '/overleaf/services/clsi/compiles/projectId-userId'
      //                       Path.basename(directory) === 'projectId-userId'
      //  sandboxedCompilesHostDirCompiles = '/host/compiles'
      // Out:                    directory = '/host/compiles/projectId-userId'
      directory = Path.join(
        Settings.path.sandboxedCompilesHostDirCompiles,
        Path.basename(directory)
      )
    }

    const volumes = { [directory]: '/compile' }
    if (
      compileGroup === 'synctex' ||
      compileGroup === 'synctex-output' ||
      compileGroup === 'wordcount'
    ) {
      volumes[directory] += ':ro'
    }

    let options = DockerRunner._getContainerOptions(
      command,
      image,
      volumes,
      timeout,
      environment,
      compileGroup,
      cwd
    )
    let name = `project-${projectId}-${DockerRunner._fingerprintContainer(options)}`
    let warmRun = null
    if (WarmContainers.canStayWarm(options, volumes)) {
      const warmOptions = WarmContainers.containerOptions(
        options,
        Path.basename(localDirectory)
      )
      // A container that was made in advance must not be started again (see
      // useAdoptedContainer). An earlier release does not know that, so it has
      // to look for another name.
      const suffix = ReadyContainers.targetCount() > 0 ? '-r' : ''
      const warmName = `project-${projectId}-${DockerRunner._fingerprintContainer(warmOptions)}${suffix}`
      // The end of one command ends all others in the container
      if (!isInUse(warmName)) {
        warmRun = {
          command,
          workingDir: options.WorkingDir,
          folders: {
            compileName: Path.basename(localDirectory),
            directory: localDirectory,
            image: options.Image,
          },
          exec: null,
        }
        options = warmOptions
        name = warmName
        WarmContainers.markUsed(name)
      }
    }
    options.name = name

    const starting = { stopped: false }
    startingContainers.set(name, starting)
    const finishRun = (error, output) => {
      if (startingContainers.get(name) === starting) {
        startingContainers.delete(name)
      }
      if (warmRun) {
        WarmContainers.markUsed(name)
      }
      callback(error, output)
    }

    // logOptions = _.clone(options)
    // logOptions?.HostConfig?.SecurityOpt = "secomp used, removed in logging"
    logger.debug({ projectId }, 'running docker container')
    DockerRunner._runAndWaitForContainer(
      options,
      volumes,
      timeout,
      (error, output) => {
        if (error && error.statusCode === 500) {
          if (starting.stopped) {
            return finishRun(stoppedWhileStarting())
          }
          logger.debug(
            { err: error, projectId },
            'error running container so destroying and retrying'
          )
          startingContainers.set(name, starting)
          DockerRunner.destroyContainer(name, null, true, error => {
            if (error != null) {
              return finishRun(error)
            }
            if (starting.stopped) {
              return finishRun(stoppedWhileStarting())
            }
            DockerRunner._runAndWaitForContainer(
              options,
              volumes,
              timeout,
              finishRun,
              warmRun
            )
          })
        } else {
          finishRun(error, output)
        }
      },
      warmRun
    )

    // pass back the container name to allow it to be killed
    return name
  },

  // Stops a compile, keeping the pages that are already typeset when the
  // container is one we are waiting for (see GracefulStop.js).
  kill(containerId, callback) {
    const entry = runningContainers.get(containerId)
    if (entry) {
      if (entry.starting) entry.starting.stopped = true
      DockerRunner._stop(containerId).then(() => callback(), callback)
      return
    }
    const starting = startingContainers.get(containerId)
    if (starting) {
      starting.stopped = true
      return callback(null)
    }
    DockerRunner._kill(containerId, error =>
      error != null ? callback(error) : callback()
    )
  },

  killNow(containerId, callback) {
    const entry = runningContainers.get(containerId)
    if (!entry) {
      const starting = startingContainers.get(containerId)
      if (starting) {
        starting.stopped = true
        starting.killNow = true
        return callback(null)
      }
    } else if (entry.starting) {
      entry.starting.stopped = true
    }
    if (entry?.pausingOrResuming) {
      entry.pausingOrResuming.then(() =>
        DockerRunner.killNow(containerId, callback)
      )
      return
    }
    const kill = () =>
      DockerRunner._kill(containerId, error => callback(error ?? null))
    if (!entry?.paused) {
      return kill()
    }
    dockerCall(dockerode.getContainer(containerId), 'unpause').then(
      () => {
        entry.paused = false
        kill()
      },
      err => {
        logger.warn(
          { err, containerId },
          'failed to unpause container before killing'
        )
        kill()
      }
    )
  },

  // Calls back with whether the container was running when it was killed.
  _kill(containerId, callback) {
    logger.debug({ containerId }, 'sending kill signal to container')
    const container = dockerode.getContainer(containerId)
    container.kill(error => {
      if (isNotRunningError(error)) {
        logger.warn(
          { err: error, containerId },
          'container not running, continuing'
        )
        return callback(null, false)
      }
      if (error != null) {
        logger.error({ err: error, containerId }, 'error killing container')
        callback(error)
      } else {
        callback(null, true)
      }
    })
  },

  // With `warmRun` the command runs in a container that stays up afterwards
  // (WarmContainers.js), otherwise it is the container's own command.
  _runAndWaitForContainer(
    options,
    volumes,
    timeout,
    _callback,
    warmRun = null
  ) {
    const callback = _.once(_callback)
    const { name } = options

    let streamEnded = false
    let containerReturned = false
    let output = {}

    function callbackIfFinished() {
      if (streamEnded && containerReturned) {
        callback(null, output)
      }
    }

    function attachStreamHandler(error, _output) {
      if (error != null) {
        return callback(error)
      }
      output = containerReturned ? { ..._output, ...output } : _output
      streamEnded = true
      callbackIfFinished()
    }

    DockerRunner.startContainer(
      options,
      volumes,
      attachStreamHandler,
      (error, containerId) => {
        if (error != null) {
          return callback(error)
        }

        DockerRunner.waitForContainer(
          name,
          timeout,
          options,
          async (
            error,
            exitCode,
            { stoppedCleanly = false, interrupted = false } = {}
          ) => {
            if (warmRun && (error != null || interrupted)) {
              // The next compile must not find it on its way out, nor what a
              // compile left behind that ended by itself while it was stopped
              await DockerRunner._endWarmContainer(name)
            }
            if (error != null) {
              return callback(error)
            }
            let memoryLimitReached = 0
            if (options.HostConfig?.Memory && !interrupted) {
              if (warmRun && WarmContainers.takeOutOfMemoryNote(output)) {
                memoryLimitReached = options.HostConfig.Memory
              } else if (exitCode !== 0 || warmRun) {
                memoryLimitReached = await DockerRunner._memoryLimitReached(
                  name,
                  options
                )
              }
              if (warmRun && memoryLimitReached) {
                // Docker remembers this until the next start of the container
                await DockerRunner._endWarmContainer(name)
              }
              if (exitCode === 0) {
                memoryLimitReached = 0
              }
            }
            if (warmRun && exitCode > 128 && !interrupted) {
              // A signal ended its shell, so nobody ended the processes that
              // the compile may have left behind
              await DockerRunner._endWarmContainer(name)
            }
            if (exitCode === 137) {
              // exit status from kill -9
              const err = new Error('terminated')
              err.terminated = true
              err.stoppedCleanly = stoppedCleanly
              err.memoryLimitReached = memoryLimitReached
              return callback(err)
            }
            if (exitCode === 1) {
              // exit status from chktex
              const err = new Error('exited')
              err.code = exitCode
              err.memoryLimitReached = memoryLimitReached
              return callback(err)
            }
            output.exitCode = exitCode
            output.memoryLimitReached = memoryLimitReached
            containerReturned = true
            logger.debug(
              // The seccomp policy is very large. Avoid logging it. _.omit deep clones.
              { exitCode, options: _.omit(options, 'HostConfig.SecurityOpt') },
              'docker container has exited'
            )
            callbackIfFinished()
          },
          warmRun
        )
      },
      warmRun
    )
  },

  _getContainerOptions(
    command,
    image,
    volumes,
    timeout,
    environment,
    compileGroup,
    cwd
  ) {
    // Docker refuses a limit that is not a whole number of seconds
    const timeoutInSeconds = Math.ceil(timeout / 1000)
    const gracePeriodSeconds = Math.ceil(gracePeriodMs() / 1000)

    for (const hostVol in volumes) {
      const dockerVol = volumes[hostVol]
      if (volumes[hostVol].slice(-3).indexOf(':r') === -1) {
        volumes[hostVol] = `${dockerVol}:rw`
      }
    }

    // merge settings and environment parameter
    const env = {}
    for (const src of [Settings.clsi.docker.env, environment || {}]) {
      for (const key in src) {
        const value = src[key]
        env[key] = value
      }
    }
    // set the path based on the image year
    const match = image.match(/:([0-9]+)\.[0-9]+|:TL([0-9]+)/)
    // the rolling build does not follow our <year>.<version>.<patch> convention
    const year = match ? match[1] || match[2] : 'rolling'

    env.PATH = `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/texlive/${year}/bin/x86_64-linux/`
    const options = {
      Cmd: command,
      Image: image,
      WorkingDir: cwd ? Path.posix.join('/compile', cwd) : '/compile',
      NetworkDisabled: true,
      Memory: 1024 * 1024 * 1024 * 1024, // 1 Gb
      User: Settings.clsi.docker.user,
      Env: Object.entries(env).map(([key, value]) => `${key}=${value}`),
      HostConfig: {
        Binds: Object.entries(volumes).map(
          ([hostVol, dockerVol]) => `${hostVol}:${dockerVol}`
        ),
        LogConfig: { Type: 'none', Config: {} },
        // CPU seconds per process. The margin covers the grace period in
        // which a stopped engine finishes its PDF (SIGXCPU would kill it).
        Ulimits: [
          {
            Name: 'cpu',
            Soft: timeoutInSeconds + gracePeriodSeconds + 5,
            Hard: timeoutInSeconds + gracePeriodSeconds + 10,
          },
          ...fileSizeLimit(),
        ],
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
      },
    }

    if (Settings.clsi.docker.seccomp_profile != null) {
      options.HostConfig.SecurityOpt.push(
        `seccomp=${Settings.clsi.docker.seccomp_profile}`
      )
    }

    if (Settings.clsi.docker.apparmor_profile != null) {
      options.HostConfig.SecurityOpt.push(
        `apparmor=${Settings.clsi.docker.apparmor_profile}`
      )
    }

    if (Settings.clsi.docker.runtime) {
      options.HostConfig.Runtime = Settings.clsi.docker.runtime
    }

    if (Settings.clsi.docker.Readonly) {
      options.HostConfig.ReadonlyRootfs = true
      options.HostConfig.Tmpfs = { '/tmp': 'rw,noexec,nosuid,size=65536k' }
      options.Volumes['/home/tex'] = {}
    }

    // Allow per-compile group overriding of individual settings. A compile
    // comes without a group unless ALLOWED_COMPILE_GROUPS is set, and its group
    // may have no settings: it then gets the ones of the standard group.
    const groupConfigs = Settings.clsi.docker.compileGroupConfig ?? {}
    const override =
      (compileGroup != null && Object.hasOwn(groupConfigs, compileGroup)
        ? groupConfigs[compileGroup]
        : undefined) ??
      groupConfigs.standard ??
      {}
    for (const key in override) {
      _.set(options, key, override[key])
    }

    return options
  },

  _fingerprintContainer(containerOptions) {
    // Yay, Hashing!
    const json = JSON.stringify(containerOptions)
    return crypto.createHash('md5').update(json).digest('hex')
  },

  startContainer(
    options,
    volumes,
    attachStreamHandler,
    callback,
    warmRun = null
  ) {
    LockManager.runWithLock(
      options.name,
      releaseLock =>
        DockerRunner._startContainer(
          options,
          volumes,
          attachStreamHandler,
          releaseLock,
          warmRun
        ),
      callback
    )
  },

  // Check that volumes exist and are directories
  _startContainer(
    options,
    volumes,
    attachStreamHandler,
    callback,
    warmRun = null
  ) {
    callback = _.once(callback)
    const { name } = options

    logger.debug({ containerName: name }, 'starting container')
    const container = dockerode.getContainer(name)

    const starting = startingContainers.get(name)
    const stopIfRequested = () => {
      if (!starting?.stopped) {
        return false
      }
      callback(stoppedWhileStarting())
      return true
    }

    function createAndStartContainer() {
      if (stopIfRequested()) {
        return
      }
      dockerode.createContainer(options, (error, container) => {
        if (error != null) {
          return callback(error)
        }
        startExistingContainer()
      })
    }

    function runInWarmContainer() {
      DockerRunner._execInContainer(
        options.name,
        warmRun,
        attachStreamHandler
      ).then(
        // a stop from before now is handled by waitForContainer
        () => callback(),
        error => {
          // it ended after it was inspected
          if (isNotRunningError(error) && !startedNow) {
            return isAdopted
              ? replaceAdoptedContainer().catch(callback)
              : startExistingContainer()
          }
          callback(error)
        }
      )
    }

    let startedNow = false
    let isAdopted = false
    async function startWarmContainer(isSecondTry = false) {
      const markStarted = await WarmContainers.prepareStart(
        name,
        warmRun.folders
      )
      startedNow = true
      try {
        await dockerCall(container, 'start')
      } catch (error) {
        // still up, because it could not be killed: with the old folders
        if (error.statusCode === 304) {
          return
        }
        throw error
      }
      markStarted()
      if (!isSecondTry && !(await WarmContainers.hasCurrentFolders(name))) {
        // Old outputs were cleaned up in this moment, and Docker has made the
        // missing folder itself, for root
        await DockerRunner._endWarmContainer(name)
        await WarmContainers.removeEmptyOutputs(name)
        await startWarmContainer(true)
      }
    }

    // A container that is up keeps the folders it was started with, even when
    // they have been deleted and made again since ("Recompile from
    // scratch").
    async function reuseWarmContainer(state) {
      if (
        state.Paused || // left behind by a compile that was never resumed
        !(await WarmContainers.hasCurrentFolders(name))
      ) {
        if (state.Paused) {
          await dockerCall(container, 'unpause')
        }
        await DockerRunner._endWarmContainer(name)
        await startWarmContainer()
      }
    }

    function startExistingContainer() {
      if (stopIfRequested()) {
        return
      }
      if (warmRun) {
        startWarmContainer().then(() => {
          if (!stopIfRequested()) {
            runInWarmContainer()
          }
        }, callback)
        return
      }
      DockerRunner.attachToContainer(
        options.name,
        attachStreamHandler,
        (error, stream) => {
          if (error != null) {
            return callback(error)
          }
          if (starting?.stopped) {
            stream.destroy()
            // it may be running already, see below
            DockerRunner._kill(name, () => callback(stoppedWhileStarting()))
            return
          }
          container.start(error => {
            if (error != null && error.statusCode !== 304) {
              callback(error)
            } else {
              // already running
              callback()
            }
          })
        }
      )
    }

    // A container that was made in advance knows its folders by the names that
    // they had then. It can be used while it is up, but Docker would start it
    // again with those names, so it is replaced instead.
    async function useAdoptedContainer({ State, Config }) {
      if (
        State?.Running &&
        !State.Paused &&
        (await WarmContainers.hasCurrentFolders(name))
      ) {
        if (stopIfRequested()) {
          return
        }
        isAdopted = true
        warmRun.execEnv = ReadyContainers.execEnv(Config.Env, options.Env)
        runInWarmContainer()
      } else {
        await replaceAdoptedContainer()
      }
    }

    async function replaceAdoptedContainer() {
      isAdopted = false
      delete warmRun.execEnv
      try {
        await dockerCall(container, 'remove', { force: true, v: true })
      } catch (error) {
        if (error.statusCode !== 404) {
          throw error
        }
      }
      tryReadyOrCreate()
    }

    function tryReadyOrCreate() {
      if (stopIfRequested()) return
      const ready = ReadyContainers.take(options)
      if (!ready) return createAndStartContainer()
      ReadyContainers.adopt(
        dockerode,
        ready,
        options,
        warmRun.folders,
        () => Boolean(starting?.stopped),
        dockerCall
      ).then(
        res => {
          if (res.stopped) return callback(stoppedWhileStarting())
          if (res.execEnv?.length) warmRun.execEnv = res.execEnv
          startedNow = true
          if (!stopIfRequested()) runInWarmContainer()
        },
        err => {
          logger.warn(
            { err, containerName: name, readyName: ready.name },
            'failed to take ready container'
          )
          if (!stopIfRequested()) createAndStartContainer()
        }
      )
    }

    container.inspect((error, stats) => {
      if (error != null && error.statusCode === 404) {
        if (warmRun) {
          tryReadyOrCreate()
        } else {
          createAndStartContainer()
        }
      } else if (error != null) {
        logger.err(
          { containerName: name, error },
          'unable to inspect container to start'
        )
        callback(error)
      } else if (
        warmRun &&
        stats?.Config?.Labels?.[ReadyContainers.LABEL] != null
      ) {
        useAdoptedContainer(stats).catch(callback)
      } else if (warmRun && stats?.State?.Running) {
        reuseWarmContainer(stats.State).then(() => {
          if (!stopIfRequested()) {
            runInWarmContainer()
          }
        }, callback)
      } else {
        startExistingContainer()
      }
    })
  },

  // Starts the command of a compile in a container that is up
  async _execInContainer(containerId, warmRun, attachStreamHandler) {
    const container = dockerode.getContainer(containerId)
    const exec = await dockerCall(container, 'exec', {
      Cmd: WarmContainers.compileCommand(warmRun.command),
      WorkingDir: warmRun.workingDir,
      ...(warmRun.execEnv?.length && { Env: warmRun.execEnv }),
      AttachStdout: true,
      AttachStderr: true,
    })
    const stream = await dockerCall(exec, 'start', {})
    warmRun.exec = exec
    warmRun.ended = new Promise(resolve => {
      DockerRunner._collectOutput(
        container,
        containerId,
        stream,
        (error, output) => {
          resolve()
          attachStreamHandler(error, output)
        }
      )
    })
  },

  // Runs a short command that reads a saved output, as synctex does for a jump
  // between the text and the PDF, in the project's container if that is up. It
  // may end early, together with a compile there; the caller then uses a
  // container of its own.
  async _runOnOutputs({ name, directory }, command) {
    if (!(await WarmContainers.hasCurrentFolders(name))) {
      throw new Error('container has other folders')
    }
    WarmContainers.markUsed(name)
    const container = dockerode.getContainer(name)
    const exec = await dockerCall(container, 'exec', {
      Cmd: command.map(arg =>
        arg.replace(/(^|:)\/compile\/output\.pdf$/, `$1${directory}/output.pdf`)
      ),
      AttachStdout: true,
      AttachStderr: true,
    })
    const stream = await dockerCall(exec, 'start', {})
    const output = await Promise.race([
      new Promise(resolve => {
        DockerRunner._collectOutput(container, name, stream, (error, output) =>
          resolve(output)
        )
      }),
      setTimeoutPromise(OUTPUTS_TIMEOUT_MS, null, { ref: false }),
    ])
    for (let tries = 0; output && tries < 20; tries++) {
      const { Running, ExitCode } = await dockerCall(exec, 'inspect')
      if (!Running && ExitCode === 0) {
        return { ...output, exitCode: 0 }
      }
      if (!Running) {
        if (
          ExitCode === 137 &&
          !isInUse(name) &&
          (await DockerRunner._memoryLimitReached(name, {
            HostConfig: { Memory: true },
          }))
        ) {
          // or the next compile would be blamed for it
          await DockerRunner._endWarmContainer(name)
        }
        throw new Error(`command ended with exit code ${ExitCode}`)
      }
      await setTimeoutPromise(10)
    }
    stream.destroy()
    throw new Error('command took too long')
  },

  async _endWarmContainer(name) {
    try {
      await dockerCall(DockerRunner, '_kill', name)
      await DockerRunner._waitUntilStopped(name)
    } catch (err) {
      logger.warn({ err, containerName: name }, 'failed to end warm container')
    }
  },

  // A killed container counts as running for a moment
  async _waitUntilStopped(name) {
    const container = dockerode.getContainer(name)
    await Promise.race([
      dockerCall(container, 'wait').catch(err => {
        logger.debug({ err, containerName: name }, 'container is gone')
      }),
      setTimeoutPromise(5000, undefined, { ref: false }),
    ])
  },

  attachToContainer(containerId, attachStreamHandler, attachStartCallback) {
    const container = dockerode.getContainer(containerId)
    container.attach({ stdout: 1, stderr: 1, stream: 1 }, (error, stream) => {
      if (error != null) {
        logger.error(
          { err: error, containerId },
          'error attaching to container'
        )
        return attachStartCallback(error)
      } else {
        attachStartCallback(null, stream)
      }

      logger.debug({ containerId }, 'attached to container')
      DockerRunner._collectOutput(
        container,
        containerId,
        stream,
        attachStreamHandler
      )
    })
  },

  _collectOutput(container, containerId, stream, attachStreamHandler) {
    const MAX_OUTPUT = 1024 * 1024 * 2 // limit output to 2MB
    function createStringOutputStream(name) {
      return {
        data: '',
        overflowed: false,
        write(data) {
          if (this.overflowed) {
            return
          }
          if (this.data.length < MAX_OUTPUT) {
            this.data += data
          } else {
            logger.info(
              {
                containerId,
                length: this.data.length,
                maxLen: MAX_OUTPUT,
              },
              `${name} exceeds max size`
            )
            this.data += `(...truncated at ${MAX_OUTPUT} chars...)`
            this.overflowed = true
          }
        },
        // kill container if too much output
        // docker.containers.kill(containerId, () ->)
      }
    }

    const stdout = createStringOutputStream('stdout')
    const stderr = createStringOutputStream('stderr')

    container.modem.demuxStream(stream, stdout, stderr)

    const finishStream = _.once(() =>
      attachStreamHandler(null, { stdout: stdout.data, stderr: stderr.data })
    )

    stream.on('error', err => {
      logger.error({ err, containerId }, 'error reading from container stream')
      finishStream()
    })

    stream.on('end', finishStream)
    stream.on('close', finishStream)
  },

  // Waits for the container to exit. `timeout` is the time the command may
  // run; time spent paused (see `suspend`) does not count.
  waitForContainer(containerId, timeout, options, _callback, warmRun = null) {
    const callback = _.once(_callback)

    const container = dockerode.getContainer(containerId)

    const entry = {
      timedOut: false,
      paused: false,
      stopping: null,
      stoppedCleanly: false,
      // whether a stop reached the running container (see _stop)
      interrupted: false,
      finished: false,
      // the command in a container that stays up, see WarmContainers.js
      exec: warmRun?.exec ?? null,
      remainingMs: timeout,
      runningSince: Date.now(),
      // the pause or resume that Docker has not answered yet
      pausingOrResuming: null,
      starting: null,
      timeoutId: null,
      pausedTimeoutId: null,
      exitCheckTimeoutId: null,
    }
    entry.startTimer = () => {
      entry.runningSince = Date.now()
      entry.timeoutId = setTimeout(() => {
        entry.timedOut = true
        logger.debug({ containerId }, 'timeout reached, stopping container')
        DockerRunner._stop(containerId)
      }, entry.remainingMs)
    }
    entry.clearTimers = () => {
      clearTimeout(entry.timeoutId)
      clearTimeout(entry.pausedTimeoutId)
    }
    runningContainers.set(containerId, entry)
    entry.startTimer()
    const starting = startingContainers.get(containerId)
    if (starting) {
      // a stop from now on also has to prevent the second try, see run
      entry.starting = starting
      startingContainers.delete(containerId)
      if (starting.killNow) {
        entry.interrupted = true
        DockerRunner._kill(containerId, () => {})
      } else if (starting.stopped) {
        DockerRunner._stop(containerId)
      }
    }

    const finish = (...args) => {
      entry.finished = true
      entry.clearTimers()
      clearTimeout(entry.exitCheckTimeoutId)
      if (runningContainers.get(containerId) === entry) {
        runningContainers.delete(containerId)
      }
      callback(...args)
    }

    // Reports the exit of the container, as learnt from the wait request, its
    // state or the stop, whichever comes first. A compile counts as timed out
    // only if the stop reached the running container: one that exited on its
    // own keeps its exit code, even if the daemon was too slow to say so
    // before the time ran out.
    entry.exited = exitCode => {
      if (entry.finished) {
        return
      }
      if (entry.timedOut && entry.interrupted) {
        logger.debug({ containerId }, 'docker container timed out')
        const error = new Error('container timed out')
        error.timedout = true
        error.stoppedCleanly = entry.stoppedCleanly
        return finish(error)
      }
      logger.debug({ containerId, exitCode }, 'docker container returned')
      finish(null, exitCode, {
        stoppedCleanly: entry.stoppedCleanly,
        ...(entry.interrupted && { interrupted: true }),
      })
    }

    const scheduleExitCheck = () => {
      const intervalMs = exitCheckIntervalMs()
      if (!(intervalMs > 0)) {
        return
      }
      entry.exitCheckTimeoutId = setTimeout(async () => {
        await DockerRunner._reportIfExited(containerId, container, entry)
        if (!entry.finished) {
          scheduleExitCheck()
        }
      }, intervalMs)
    }
    scheduleExitCheck()

    logger.debug({ containerId }, 'waiting for docker container')
    if (warmRun) {
      warmRun.ended.then(async () => {
        // Docker closes the output just before it notes the exit code
        for (
          let delay = 10;
          !entry.finished;
          delay = Math.min(delay * 2, 1000)
        ) {
          if (
            await DockerRunner._reportIfExited(containerId, container, entry, {
              expected: true,
            })
          ) {
            return
          }
          await setTimeoutPromise(delay)
        }
      })
      return
    }
    container.wait((error, res) => {
      if (entry.finished) {
        logger.debug(
          { containerId, err: error },
          'wait request answered after the exit was reported'
        )
        return
      }
      if (error?.statusCode === 404 && options.HostConfig.AutoRemove) {
        logger.debug(
          { containerId },
          'auto-destroy container destroyed before starting to wait'
        )
        return finish(null, 0)
      }
      if (error != null) {
        logger.warn({ err: error, containerId }, 'error waiting for container')
        return finish(error)
      }
      entry.exited(res.StatusCode)
    })
  },

  // Resolves with the memory limit in bytes if the kernel ended a program in
  // the container, which has exited, for going over it. Otherwise with 0.
  async _memoryLimitReached(containerId, options) {
    try {
      const container = dockerode.getContainer(containerId)
      const info = await dockerCall(container, 'inspect')
      return info?.State?.OOMKilled ? options.HostConfig.Memory : 0
    } catch (err) {
      logger.debug({ err, containerId }, 'could not inspect container')
      return 0
    }
  },

  // Resolves with the exit code of a container that has exited, or with null
  // while it runs or when the daemon cannot say.
  async _exitCodeIfExited(containerId, container, exec = null) {
    let info
    try {
      if (exec) {
        const { Running, ExitCode } = await dockerCall(exec, 'inspect')
        if (!Running && ExitCode != null) {
          return ExitCode
        }
      }
    } catch (err) {
      // Docker forgets the command when the container it ran in has ended
      logger.debug({ err, containerId }, 'could not inspect command')
    }
    try {
      info = await dockerCall(container, 'inspect')
    } catch (err) {
      logger.debug({ err, containerId }, 'could not inspect container')
      // the container was removed, and the command with it
      return exec && err.statusCode === 404 ? 137 : null
    }
    const state = info?.State
    if (state?.Running === false && state.Status === 'exited') {
      // the container was killed, and the command with it
      return exec ? 137 : state.ExitCode
    }
    return null
  },

  // Reports the exit of a container we are waiting for if it has exited, for
  // when the daemon has not answered the wait request yet. Resolves with
  // whether it had exited.
  async _reportIfExited(
    containerId,
    container,
    entry,
    { expected = false } = {}
  ) {
    const exitCode = await DockerRunner._exitCodeIfExited(
      containerId,
      container,
      ...(entry.exec ? [entry.exec] : [])
    )
    if (exitCode == null) {
      return false
    }
    if (!entry.finished) {
      if (!expected) {
        logger.warn(
          { containerId, exitCode },
          'container has exited, but the docker daemon has not answered the wait request'
        )
      }
      entry.exited(exitCode)
    }
    return true
  },

  // Stops a container we are waiting for: the TeX engines finish the PDF with
  // the pages typeset so far (GracefulStop.js), then the container is killed.
  // Records in the entry whether the files in the compile directory are
  // complete, and whether the stop reached the running container: a slow
  // daemon can leave the container we are waiting for exited long before it
  // answers the wait request. Repeated calls share the first stop.
  _stop(containerId) {
    const entry = runningContainers.get(containerId)
    if (!entry) {
      return dockerCall(DockerRunner, '_kill', containerId)
    }
    if (!entry.stopping) {
      entry.stopping = (async () => {
        entry.clearTimers()
        const container = dockerode.getContainer(containerId)
        if (await DockerRunner._reportIfExited(containerId, container, entry)) {
          return
        }
        // The compile counts as stopped from here on, unless Docker says
        // that the container was no longer running for both the stop script
        // and the kill.
        entry.interrupted = true
        let scriptReachedIt = true
        try {
          await entry.pausingOrResuming
          if (entry.finished) {
            return
          }
          if (entry.paused) {
            // a paused container can neither run a command nor be killed
            await dockerCall(container, 'unpause')
            entry.paused = false
            if (entry.finished) {
              return
            }
          }
          const stoppedCleanly = await DockerRunner._interruptCompile(
            container,
            ...(entry.exec ? [true] : [])
          )
          if (stoppedCleanly === null) {
            // it ended by itself: keep its own exit code
            entry.interrupted = false
            await setTimeoutPromise(200)
            if (
              await DockerRunner._reportIfExited(
                containerId,
                container,
                entry,
                {
                  expected: true,
                }
              )
            ) {
              return
            }
            entry.interrupted = true
          }
          entry.stoppedCleanly = stoppedCleanly === true
        } catch (err) {
          logger.warn({ err, containerId }, 'graceful stop failed')
          entry.stoppedCleanly = false
          scriptReachedIt = !isNotRunningError(err)
        }
        if (entry.finished) {
          return
        }
        const killReachedIt = await dockerCall(
          DockerRunner,
          '_kill',
          containerId
        ).catch(err => {
          logger.warn({ err, containerId }, 'failed to kill container')
          // it may have
          return true
        })
        if (!scriptReachedIt && !killReachedIt) {
          // it exited on its own: report its own exit code without waiting
          // any longer for the daemon to answer the wait request
          entry.interrupted = false
          await DockerRunner._reportIfExited(containerId, container, entry)
        }
      })()
    }
    return entry.stopping
  },

  // Runs the stop script in the container. Resolves with whether everything
  // in it finished cleanly, or with null if a compile in a container that stays
  // up had ended by itself, or did so meanwhile and ended the script too.
  async _interruptCompile(container, isWarm = false) {
    const graceMs = gracePeriodMs()
    const exec = await dockerCall(container, 'exec', {
      Cmd: isWarm
        ? WarmContainers.stopCommand(GracefulStop.STOP_SCRIPT)
        : ['sh', '-c', GracefulStop.STOP_SCRIPT],
      Env: [`STOP_ROUNDS=${GracefulStop.stopRounds(graceMs)}`],
      AttachStdout: true,
      AttachStderr: true,
    })
    const stream = await dockerCall(exec, 'start', {})
    let timeoutId
    const ended = await Promise.race([
      new Promise(resolve => {
        stream.on('end', () => resolve(true))
        stream.on('error', () => resolve(true))
        stream.resume()
      }),
      // the xdv/dvi conversion after the grace period gets as long again
      new Promise(resolve => {
        timeoutId = setTimeout(() => resolve(false), graceMs * 2 + 5000)
      }),
    ])
    clearTimeout(timeoutId)
    if (!ended) {
      return false
    }
    const { ExitCode } = await dockerCall(exec, 'inspect')
    if (isWarm && [GracefulStop.NOTHING_TO_STOP, 137].includes(ExitCode)) {
      return null
    }
    return ExitCode === GracefulStop.STOPPED_CLEANLY
  },

  // Pauses a running compile. Its processes are frozen and its time budget
  // stops counting until it is resumed.
  suspend(containerId, callback) {
    DockerRunner._changePausedState(containerId, true, callback)
  },

  resume(containerId, callback) {
    DockerRunner._changePausedState(containerId, false, callback)
  },

  // Serializes pause and resume requests on a container so concurrent calls
  // cannot act on stale state or arm timers after the compile has finished.
  _changePausedState(containerId, shouldPause, callback) {
    const entry = runningContainers.get(containerId)
    if (!entry || entry.stopping || entry.finished) {
      return callback(new Errors.NotFoundError('no running compile'))
    }
    const previous = entry.pausingOrResuming
    if (!previous && entry.paused === shouldPause) {
      return callback()
    }
    const { promise, resolve: answered } = Promise.withResolvers()
    entry.pausingOrResuming = promise
    const finish = error => {
      if (entry.pausingOrResuming === promise) {
        entry.pausingOrResuming = null
      }
      answered()
      callback(error)
    }
    const run = () => {
      if (entry.stopping || entry.finished) {
        return finish(new Errors.NotFoundError('no running compile'))
      }
      if (entry.paused === shouldPause) {
        return finish()
      }
      const container = dockerode.getContainer(containerId)
      if (shouldPause) {
        container.pause(error => {
          if (error) {
            return finish(error)
          }
          if (entry.finished) {
            return finish(new Errors.NotFoundError('no running compile'))
          }
          clearTimeout(entry.timeoutId)
          entry.remainingMs = Math.max(
            0,
            entry.remainingMs - Math.max(0, Date.now() - entry.runningSince)
          )
          entry.paused = true
          if (!entry.stopping) {
            entry.pausedTimeoutId = setTimeout(() => {
              logger.warn(
                { containerId },
                'compile paused for too long, stopping'
              )
              entry.timedOut = true
              DockerRunner._stop(containerId)
            }, maxPausedMs())
          }
          logger.debug(
            { containerId, remainingMs: entry.remainingMs },
            'paused compile'
          )
          finish()
        })
      } else {
        container.unpause(error => {
          if (error) {
            return finish(error)
          }
          clearTimeout(entry.pausedTimeoutId)
          entry.paused = false
          if (entry.stopping || entry.finished) {
            // A timer started now would outlive this compile and stop the next
            // one, which runs in a container of the same name.
            return finish(new Errors.NotFoundError('no running compile'))
          }
          entry.startTimer()
          logger.debug({ containerId }, 'resumed compile')
          finish()
        })
      }
    }
    if (previous) {
      previous.then(run)
    } else {
      run()
    }
  },

  // After a restart nobody will resume compiles that were paused, so stop them.
  killPausedContainers(callback) {
    dockerode.listContainers(
      { filters: { status: ['paused'] } },
      (error, containers) => {
        if (error) {
          return callback(error)
        }
        const jobs = (containers || [])
          .filter(container =>
            (container.Names || []).some(name => name.startsWith('/project-'))
          )
          .map(({ Id }) => cb => {
            const container = dockerode.getContainer(Id)
            container.unpause(() => container.kill(() => cb()))
          })
        async.series(jobs, callback)
      }
    )
  },

  destroyContainer(containerName, containerId, shouldForce, callback) {
    // We want the containerName for the lock and, ideally, the
    // containerId to delete.  There is a bug in the docker.io module
    // where if you delete by name and there is an error, it throws an
    // async exception, but if you delete by id it just does a normal
    // error callback. We fall back to deleting by name if no id is
    // supplied.
    LockManager.runWithLock(
      containerName,
      releaseLock =>
        DockerRunner._destroyContainer(
          containerId || containerName,
          shouldForce,
          releaseLock
        ),
      callback
    )
  },

  _destroyContainer(containerId, shouldForce, callback) {
    logger.debug({ containerId }, 'destroying docker container')
    const container = dockerode.getContainer(containerId)
    container.remove({ force: shouldForce === true, v: true }, error => {
      if (error != null && error.statusCode === 404) {
        logger.warn(
          { err: error, containerId },
          'container not found, continuing'
        )
        error = null
      }
      if (error != null) {
        logger.error({ err: error, containerId }, 'error destroying container')
      } else {
        logger.debug({ containerId }, 'destroyed container')
      }
      callback(error)
    })
  },

  // handle expiry of docker containers

  MAX_CONTAINER_AGE: Settings.clsi.docker.maxContainerAge || ONE_HOUR_IN_MS,

  examineOldContainer(container, callback) {
    const name = container.Name || (container.Names && container.Names[0])
    const created = container.Created * 1000 // creation time is returned in seconds
    const now = Date.now()
    const age = now - created
    const maxAge = DockerRunner.MAX_CONTAINER_AGE
    const ttl = maxAge - age
    logger.debug(
      { containerName: name, created, now, age, maxAge, ttl },
      'checking whether to destroy container'
    )
    return { name, id: container.Id, ttl }
  },

  destroyOldContainers(callback) {
    dockerode.listContainers({ all: true }, (error, containers) => {
      if (error != null) {
        return callback(error)
      }
      const jobs = []
      for (const container of containers) {
        const { name, id, ttl } = DockerRunner.examineOldContainer(container)
        if (name.slice(0, 9) === '/project-' && ttl <= 0) {
          // extract projectId: /project-<projectId>-...
          const match = name.match(/^\/project-([a-f0-9]{24})-/)
          const projectId = match && match[1]

          if (projectId != null) {
            const lastAccess = getLastProjectAccessTime(projectId)
            // if last access time is missing, lastAccess === 0, container will be destroyed
            // provided that MAX_CONTAINER_AGE is less that 56 years, but anyway, let's check it
            if (
              lastAccess &&
              lastAccess > Date.now() - DockerRunner.MAX_CONTAINER_AGE
            ) {
              continue
            }
          }

          // strip the / prefix
          // the LockManager uses the plain container name
          const plainName = name.slice(1)
          jobs.push(cb =>
            DockerRunner.destroyContainer(plainName, id, false, () => cb())
          )
        }
      }
      // Ignore errors because some containers get stuck but
      // will be destroyed next time
      async.series(jobs, callback)
    })
  },

  async recoverReadyContainers() {
    const warm = await dockerCall(dockerode, 'listContainers', {
      filters: {
        status: ['running'],
        label: [`${WarmContainers.LABEL}=${WarmContainers.labelValue()}`],
      },
    })
    await ReadyContainers.recover(
      dockerode,
      standardReadyOptions,
      dockerCall,
      (warm || []).length
    )
  },

  fillReadyContainer(isStopped = () => false) {
    return ReadyContainers.fillOne(
      dockerode,
      standardReadyOptions,
      () => startingContainers.size > 0,
      isStopped,
      dockerCall
    )
  },

  // Ends containers that stayed up for the next compile and are not needed any
  // more. destroyOldContainers removes them later.
  async stopIdleContainers() {
    const listWarm = async () =>
      (
        await dockerCall(dockerode, 'listContainers', {
          filters: {
            status: ['running'],
            label: [`${WarmContainers.LABEL}=${WarmContainers.labelValue()}`],
          },
        })
      ).map(({ Names }) => Names[0].slice(1))
    let names = await listWarm()
    if (ReadyContainers.shouldList()) {
      await ReadyContainers.reconcile(
        dockerode,
        names.length,
        WarmContainers.maxContainers(),
        dockerCall
      )
      // that may have taken a while
      names = [
        ...(await listWarm()),
        ...(await ReadyContainers.adoptedNames(dockerode, dockerCall)),
      ]
    }
    for (const name of WarmContainers.selectIdle(names, isInUse)) {
      await new Promise(resolve => {
        LockManager.runWithLock(
          name,
          releaseLock =>
            isInUse(name)
              ? releaseLock()
              : DockerRunner._kill(name, () => releaseLock()),
          () => resolve()
        )
      })
    }
  },

  startContainerMonitor() {
    logger.debug(
      { maxAge: DockerRunner.MAX_CONTAINER_AGE },
      'starting container expiry'
    )

    // guarantee only one monitor is running
    DockerRunner.stopContainerMonitor()

    pausedContainerSweepTimeout = setTimeout(() => {
      DockerRunner.killPausedContainers(err => {
        if (err) {
          logger.error({ err }, 'failed to stop paused containers')
        }
      })
    }, 10 * 1000)

    // Also when no containers are to stay up: some may be left from before
    warmContainerInterval = setInterval(() => {
      DockerRunner.stopIdleContainers().catch(err => {
        logger.warn({ err }, 'failed to stop idle containers')
      })
    }, 60 * 1000)
    warmContainerInterval.unref()

    const token = ++readyLoopToken
    const isStopped = () => token !== readyLoopToken
    let recovered = false
    const runReady = async () => {
      if (isStopped()) return
      let wait = 10 * 1000
      try {
        if (!recovered) {
          await DockerRunner.recoverReadyContainers()
          recovered = true
        }
        if (ReadyContainers.targetCount() === 0) {
          wait = 60 * 1000
        } else {
          wait = (await DockerRunner.fillReadyContainer(isStopped)) ? 50 : 1000
        }
      } catch (err) {
        logger.warn({ err }, 'ready container step failed')
      }
      if (!isStopped())
        (readyContainerTimeout = setTimeout(runReady, wait)).unref()
    }
    readyContainerTimeout = setTimeout(runReady, 10 * 1000)
    readyContainerTimeout.unref()

    // randomise the start time
    const randomDelay = Math.floor(Math.random() * 5 * 60 * 1000)
    containerMonitorTimeout = setTimeout(() => {
      containerMonitorInterval = setInterval(
        () =>
          DockerRunner.destroyOldContainers(err => {
            if (err) {
              logger.error({ err }, 'failed to destroy old containers')
            }
          }),
        ONE_HOUR_IN_MS
      )
    }, randomDelay)
  },

  stopContainerMonitor() {
    if (pausedContainerSweepTimeout) {
      clearTimeout(pausedContainerSweepTimeout)
      pausedContainerSweepTimeout = undefined
    }
    if (warmContainerInterval) {
      clearInterval(warmContainerInterval)
      warmContainerInterval = undefined
    }
    readyLoopToken++
    if (readyContainerTimeout) {
      clearTimeout(readyContainerTimeout)
      readyContainerTimeout = undefined
    }
    if (containerMonitorTimeout) {
      clearTimeout(containerMonitorTimeout)
      containerMonitorTimeout = undefined
    }
    if (containerMonitorInterval) {
      clearInterval(containerMonitorInterval)
      containerMonitorInterval = undefined
    }
  },

  canRunSyncTeXInOutputDir() {
    return Boolean(Settings.path.sandboxedCompilesHostDirOutput)
  },
}

DockerRunner.startContainerMonitor()

DockerRunner.promises = {
  run: promisify(DockerRunner.run),
  kill: promisify(DockerRunner.kill),
  suspend: promisify(DockerRunner.suspend),
  resume: promisify(DockerRunner.resume),
}
export default DockerRunner
