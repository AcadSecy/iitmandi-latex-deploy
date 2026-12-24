// Runs the PDF to LaTeX worker (services/web/modules/conversion-pilot/worker)
// in a container of its own, one per file.
//
// Every signed-in user can upload a PDF, and PDF tools have had memory-safety
// bugs, so the file is read only in here. The container
// - has no network, and its seccomp profile has no socket calls at all;
// - mounts nothing from the host: no Docker socket, no project, no secret. The
//   file goes in through standard input and the result comes out through
//   standard output;
// - runs as an unprivileged user with every capability dropped, on a read-only
//   root with one small in-memory work directory;
// - has limits on memory, CPU, processes, time and output;
// - is removed when it exits, at the timeout, and when the caller goes away.
//
// There is no other way to run the worker: without Docker or the image, the
// conversion is refused.
import crypto from 'node:crypto'
import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import Docker from 'dockerode'

const MIB = 1024 * 1024
const LABEL = 'org.iitmandi.pdf-to-latex'
const NAME_PREFIX = 'pdf-to-latex-'
// nobody:nogroup; owns nothing in the image
const USER = '65534:65534'
// The worker stops by itself this long before its container is killed, so
// that it can still say why
const WORKER_MARGIN_SECONDS = 5
// Longer than any job may run (see PdfToLatexController.js)
const STALE_SECONDS = 45 * 60
const STDERR_KEPT = 4000

const dockerode = new Docker()
const running = new Set()

export class SandboxUnavailableError extends Error {
  /** @param {'not-configured' | 'busy' | 'docker'} reason */
  constructor(reason, cause) {
    super(`PDF to LaTeX sandbox unavailable: ${reason}`, { cause })
    this.name = 'SandboxUnavailableError'
    this.reason = reason
  }
}

/**
 * @param {string} name
 * @param {number} inputBytes
 * @param {{ timeoutSeconds: number, memoryMb: number, cpus: number, maxPages: number, maxPixels: number, maxOutputMb: number }} limits
 */
export function containerOptions(name, inputBytes, limits) {
  const memory = limits.memoryMb * MIB
  const securityOpt = ['no-new-privileges']
  if (Settings.clsi.docker.seccomp_profile) {
    securityOpt.push(`seccomp=${Settings.clsi.docker.seccomp_profile}`)
  }
  if (Settings.clsi.docker.apparmor_profile) {
    securityOpt.push(`apparmor=${Settings.clsi.docker.apparmor_profile}`)
  }
  const options = {
    name,
    Image: Settings.pdfToLatex.image,
    Labels: { [LABEL]: 'job' },
    // Replaces the image's own entrypoint, which starts the whole site
    Entrypoint: ['/usr/bin/python3', '-I', '-B', Settings.pdfToLatex.worker],
    Cmd: [
      '--input-bytes',
      String(inputBytes),
      '--max-pages',
      String(limits.maxPages),
      '--max-pixels',
      String(limits.maxPixels),
      '--seconds',
      String(limits.timeoutSeconds - WORKER_MARGIN_SECONDS),
      '--threads',
      String(limits.cpus),
    ],
    User: USER,
    WorkingDir: '/work',
    Env: [
      'PATH=/usr/local/bin:/usr/bin:/bin',
      'LANG=C.UTF-8',
      'HOME=/work',
      'TMPDIR=/work',
      'NODE_OPTIONS=',
      // The image has it in a directory that only the app may write to
      'TEXMFVAR=/work/texmf-var',
      `OMP_THREAD_LIMIT=${limits.cpus}`,
    ],
    Healthcheck: { Test: ['NONE'] },
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    OpenStdin: true,
    StdinOnce: true,
    Tty: false,
    NetworkDisabled: true,
    HostConfig: {
      AutoRemove: true,
      NetworkMode: 'none',
      IpcMode: 'none',
      Binds: [],
      ReadonlyRootfs: true,
      // Counts towards the memory limit
      Tmpfs: {
        '/work': `rw,noexec,nosuid,nodev,mode=1777,size=${Math.floor(memory / 2)}`,
      },
      CapDrop: ['ALL'],
      Privileged: false,
      SecurityOpt: securityOpt,
      Memory: memory,
      MemorySwap: memory, // no swap on top
      NanoCpus: limits.cpus * 1e9,
      CpuShares: 256, // a quarter of a compile's, when the host is busy
      PidsLimit: 64,
      OomScoreAdj: 500, // if the host itself runs out, this goes first
      Ulimits: [
        { Name: 'core', Soft: 0, Hard: 0 },
        { Name: 'nofile', Soft: 256, Hard: 256 },
        { Name: 'fsize', Soft: 256 * MIB, Hard: 256 * MIB },
        {
          Name: 'cpu', // seconds for each process
          Soft: limits.timeoutSeconds * limits.cpus + 5,
          Hard: limits.timeoutSeconds * limits.cpus + 10,
        },
      ],
      LogConfig: { Type: 'none', Config: {} },
      RestartPolicy: { Name: 'no' },
    },
  }
  if (Settings.clsi.docker.runtime) {
    options.HostConfig.Runtime = Settings.clsi.docker.runtime
  }
  return options
}

/**
 * Splits Docker's attach stream into standard output and standard error:
 * frames of an 8-byte header (stream number, three zeros, length) and data.
 */
export function createDemuxer(onStdout, onStderr) {
  let header = Buffer.alloc(0)
  let type = 0
  let left = 0
  return chunk => {
    let offset = 0
    while (offset < chunk.length) {
      if (left === 0) {
        const wanted = chunk.subarray(offset, offset + 8 - header.length)
        header = Buffer.concat([header, wanted])
        offset += wanted.length
        if (header.length < 8) return
        type = header[0]
        left = header.readUInt32BE(4)
        header = Buffer.alloc(0)
        continue
      }
      const part = chunk.subarray(offset, offset + left)
      offset += part.length
      left -= part.length
      if (type === 1) onStdout(part)
      else if (type === 2) onStderr(part)
    }
  }
}

async function remove(container) {
  try {
    // Kills it first if it runs
    await container.remove({ force: true, v: true })
  } catch (err) {
    // 404: already gone. 409: Docker is removing it (AutoRemove).
    if (err.statusCode !== 404 && err.statusCode !== 409) {
      logger.error(
        { err, containerId: container.id },
        'could not remove a PDF to LaTeX container'
      )
    }
  }
}

/**
 * Starts the container for one file. The returned handle feeds it the file and
 * reports the result; `stop` ends it at any time. Whatever happens, `finished`
 * resolves, after the container is gone.
 *
 * @param {object} options
 * @param {import('node:stream').Readable} options.input exactly inputBytes long
 * @param {number} options.inputBytes
 * @param {object} options.limits see containerOptions
 * @param {(chunk: Buffer) => void} options.onOutput
 * @return {Promise<{ stop: (reason: string) => void, finished: Promise<{ outcome: string, exitCode?: number, stderr: string }> }>}
 */
export async function start({ input, inputBytes, limits, onOutput }) {
  if (
    !Settings.pdfToLatex?.enabled ||
    !Settings.clsi?.dockerRunner ||
    !Settings.pdfToLatex?.image
  ) {
    throw new SandboxUnavailableError('not-configured')
  }
  if (running.size >= Settings.pdfToLatex.maxContainers) {
    throw new SandboxUnavailableError('busy')
  }
  const name = NAME_PREFIX + crypto.randomUUID()
  running.add(name) // before the first await, so that the limit holds

  let container, stream
  try {
    container = await dockerode.createContainer(
      containerOptions(name, inputBytes, limits)
    )
    stream = await container.attach({
      stream: true,
      stdin: true,
      stdout: true,
      stderr: true,
      hijack: true,
    })
  } catch (err) {
    if (container) await remove(container)
    running.delete(name)
    throw new SandboxUnavailableError('docker', err)
  }

  let stopReason = null
  let outputBytes = 0
  let stderr = ''
  let timer = null
  const stop = reason => {
    if (stopReason) return
    stopReason = reason
    input.unpipe?.(stream)
    remove(container).finally(() => stream.destroy())
  }

  const demux = createDemuxer(
    chunk => {
      if (stopReason) return
      outputBytes += chunk.length
      if (outputBytes > limits.maxOutputMb * MIB) {
        stop('output-too-large')
      } else {
        onOutput(chunk)
      }
    },
    chunk => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_KEPT)
    }
  )
  const streamClosed = new Promise(resolve => {
    stream.on('data', demux)
    // EPIPE: the worker refused the file before reading all of it
    stream.on('error', () => resolve())
    stream.on('end', resolve)
    stream.on('close', resolve)
  })
  input.on('error', () => stop('cancelled'))

  // Asked before the start: a container with AutoRemove may be gone soon after
  const exited = container
    .wait({ condition: 'next-exit' })
    .then(result => result.StatusCode)
    .catch(err => {
      logger.warn({ err, name }, 'error waiting for a PDF to LaTeX container')
      return null
    })
  try {
    await container.start()
  } catch (err) {
    await remove(container)
    stream.destroy()
    running.delete(name)
    throw new SandboxUnavailableError('docker', err)
  }
  timer = setTimeout(() => stop('timeout'), limits.timeoutSeconds * 1000)
  input.pipe(stream)

  const finished = (async () => {
    try {
      const exitCode = await exited
      await streamClosed
      if (stopReason) return { outcome: stopReason, stderr }
      if (exitCode === null) return { outcome: 'failed', stderr }
      // Killed, but not by us: the memory limit
      if (exitCode === 137) return { outcome: 'memory', stderr }
      return { outcome: 'exited', exitCode, stderr }
    } finally {
      clearTimeout(timer)
      await remove(container)
      stream.destroy()
      running.delete(name)
    }
  })()
  return { stop, finished }
}

/**
 * Removes containers that a crashed or killed CLSI left behind. Only those
 * older than any job can be, as another CLSI may share this Docker daemon.
 */
export async function removeStaleContainers() {
  if (
    !Settings.pdfToLatex?.enabled ||
    !Settings.clsi?.dockerRunner ||
    !Settings.pdfToLatex?.image
  ) {
    return
  }
  try {
    const containers = await dockerode.listContainers({
      all: true,
      filters: { label: [`${LABEL}=job`] },
    })
    for (const { Id: id, Created: created } of containers) {
      if (Date.now() / 1000 - created > STALE_SECONDS) {
        await remove(dockerode.getContainer(id))
      }
    }
  } catch (err) {
    logger.warn({ err }, 'could not look for old PDF to LaTeX containers')
  }
}

export default { start, removeStaleContainers, SandboxUnavailableError }
