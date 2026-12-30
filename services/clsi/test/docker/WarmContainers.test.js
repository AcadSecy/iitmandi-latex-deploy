// Compiles in containers that stay up, with real Docker. Run by the "Compile
// service" CI job, like GracefulStop.test.js; skipped elsewhere.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import Path from 'node:path'
import Docker from 'dockerode'

const enabled = process.env.DOCKER_RUNNER === 'true'
const TIMEOUT = 60_000

describe.skipIf(!enabled)('containers that stay up between compiles', () => {
  const docker = new Docker()
  const projects = []
  let Settings, DockerRunner, WarmContainers

  beforeAll(async () => {
    Settings = (await import('@overleaf/settings')).default
    DockerRunner = (await import('../../app/js/DockerRunner.mjs')).default
    WarmContainers = await import('../../app/js/WarmContainers.js')
    Settings.clsi.docker.warmContainers = 20
    // in CI the tests run on the host itself
    Settings.path.sandboxedCompilesHostDirOutput ??= Settings.path.outputDir
  })

  afterAll(async () => {
    DockerRunner.stopContainerMonitor()
    await Promise.all(
      projects.map(({ name }) =>
        docker.getContainer(name).remove({ force: true, v: true })
      )
    )
  }, TIMEOUT)

  async function newProject(memory) {
    const id = `${'0'.repeat(20)}77${String(projects.length).padStart(2, '0')}`
    const directory = Path.join(Settings.path.compilesDir, id)
    await fs.rm(directory, { recursive: true, force: true })
    await fs.mkdir(directory, { recursive: true })
    await fs.chmod(directory, 0o777)
    const project = { id, directory, name: null }
    if (memory) {
      Settings.clsi.docker.compileGroupConfig.small = {
        'HostConfig.Memory': memory,
        'HostConfig.MemorySwap': memory,
      }
      project.group = 'small'
    }
    projects.push(project)
    return project
  }

  function start(project, script, timeout = 20_000) {
    let name
    const result = new Promise(resolve => {
      name = DockerRunner.run(
        project.id,
        ['sh', '-c', script],
        project.directory,
        Settings.clsi.docker.image,
        timeout,
        {},
        project.group ?? 'standard',
        null,
        (error, output) => resolve({ error, ...output })
      )
    })
    project.name ??= name
    return { name, result }
  }

  const run = (project, script, timeout) =>
    start(project, script, timeout).result

  const startedAt = async ({ name }) =>
    (await docker.getContainer(name).inspect()).State.StartedAt

  it(
    'runs the next compile in the same container, as if it were new',
    async () => {
      const project = await newProject()
      const first = await run(
        project,
        'echo one; echo two >&2; touch /tmp/left /dev/shm/left /compile/kept; (setsid sleep 1000 2>/dev/null &) ; exit 12'
      )
      expect(first).toMatchObject({
        error: null,
        stdout: 'one\n',
        stderr: 'two\n',
        exitCode: 12,
      })
      const started = await startedAt(project)
      const second = await run(
        project,
        'ls /tmp/left /dev/shm/left 2>/dev/null; ls /compile; cat /proc/[0-9]*/comm | grep -c sleep; pwd'
      )
      expect(second.stdout.split('\n')).toEqual(['kept', '1', '/compile', ''])
      // the one sleep belongs to the container's first process
      expect(await startedAt(project)).toBe(started)
    },
    TIMEOUT
  )

  it(
    'gives a compile the same limits as a container of its own',
    async () => {
      const project = await newProject()
      const look =
        'grep -E "^(Cap|NoNewPrivs|Seccomp:|Uid|Gid|Groups)" /proc/self/status; ulimit -a; env | grep -vE "^(PWD|OLDPWD|SHLVL|HOSTNAME|_)=" | sort; cat /proc/net/dev | wc -l; umask'
      const warm = await run(project, look)
      Settings.clsi.docker.warmContainers = 0
      const cold = await run(await newProject(), look)
      Settings.clsi.docker.warmContainers = 20
      expect(warm.stdout).toContain('NoNewPrivs:\t1')
      expect(warm.stdout).toBe(cold.stdout)
    },
    TIMEOUT
  )

  it(
    'sees the new folder after "Recompile from scratch"',
    async () => {
      const project = await newProject()
      await run(project, 'echo old > /compile/file')
      await fs.rm(project.directory, { recursive: true })
      await fs.mkdir(project.directory)
      await fs.writeFile(Path.join(project.directory, 'file'), 'new\n')
      expect((await run(project, 'cat file')).stdout).toBe('new\n')
    },
    TIMEOUT
  )

  it(
    'can be stopped, and compiles again afterwards',
    async () => {
      const project = await newProject()
      await run(project, 'true')
      const { name, result } = start(project, 'sleep 100')
      await new Promise(resolve => setTimeout(resolve, 500))
      await DockerRunner.promises.kill(name)
      expect((await result).error).toMatchObject({ terminated: true })
      expect((await run(project, 'echo again')).stdout).toBe('again\n')
    },
    TIMEOUT
  )

  it(
    'ends at its time limit, and compiles again afterwards',
    async () => {
      const project = await newProject()
      const { error } = await run(project, 'sleep 100', 1000)
      expect(error).toMatchObject({ timedout: true })
      expect((await run(project, 'echo again')).stdout).toBe('again\n')
    },
    TIMEOUT
  )

  it(
    'can be paused and resumed',
    async () => {
      const project = await newProject()
      await run(project, 'true', 3000) // the time limit is one of the container
      // short sleeps: a long one would run out while it is paused
      const { name, result } = start(
        project,
        'for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do sleep 0.1; done; echo done',
        3000
      )
      await new Promise(resolve => setTimeout(resolve, 600))
      await DockerRunner.promises.suspend(name)
      await new Promise(resolve => setTimeout(resolve, 3500))
      await DockerRunner.promises.resume(name)
      expect(await result).toMatchObject({ error: null, stdout: 'done\n' })
    },
    TIMEOUT
  )

  it(
    'says when the memory ran out, and does not blame the next compile',
    async () => {
      const project = await newProject(64 * 1024 * 1024)
      const eat = 'perl -e \'my $x = "x" x (300 * 1024 * 1024); print 1\''
      // the compile itself ends, or only a program that it started
      for (const script of [eat, `${eat}; exit 12`, `${eat}; true`, eat]) {
        const full = await run(project, script)
        const { memoryLimitReached } = full.error ?? full
        expect(memoryLimitReached, script).toBe(
          script.endsWith('true') ? 0 : 64 * 1024 * 1024
        )
        expect(full.stderr ?? '').not.toContain('out of memory]')
      }
      expect(await run(project, 'exit 12')).toMatchObject({
        exitCode: 12,
        memoryLimitReached: 0,
      })
    },
    TIMEOUT
  )

  it.each(['KILL', 'TERM', 'HUP'])(
    'does not keep what a compile started when it ended its own shell with %s',
    async signal => {
      const project = await newProject()
      await run(
        project,
        `(setsid sleep 1000 2>/dev/null &); kill -${signal} $PPID; sleep 5`
      )
      const { stdout } = await run(
        project,
        'cat /proc/[0-9]*/comm | grep -c sleep'
      )
      expect(stdout).toBe('1\n') // of the container's first process
    },
    TIMEOUT
  )

  it(
    'answers when the container is removed during a compile',
    async () => {
      const project = await newProject()
      const { name, result } = start(project, 'sleep 100')
      await new Promise(resolve => setTimeout(resolve, 2000))
      await docker.getContainer(name).remove({ force: true, v: true })
      expect((await result).error).toMatchObject({ terminated: true })
      expect((await run(project, 'echo again')).stdout).toBe('again\n')
    },
    TIMEOUT
  )

  it(
    'gives a second command at the same time its own container',
    async () => {
      const project = await newProject()
      const slow = start(project, 'sleep 1; echo slow')
      const quick = start(project, 'echo quick')
      projects.push({ name: quick.name })
      expect(quick.name).not.toBe(slow.name)
      expect((await quick.result).stdout).toBe('quick\n')
      expect((await slow.result).stdout).toBe('slow\n')
    },
    TIMEOUT
  )

  it(
    'answers a jump between text and PDF in the container of the compile',
    async () => {
      const project = await newProject()
      await fs.writeFile(
        Path.join(project.directory, 'main.tex'),
        '\\documentclass{article}\n\\begin{document}\nWords\n\\end{document}\n'
      )
      const { exitCode } = await run(
        project,
        'latexmk -pdf -synctex=1 -jobname=output main.tex > /dev/null'
      )
      expect(exitCode).toBe(0)
      const build = Path.join(
        Settings.path.outputDir,
        project.id,
        'generated-files',
        'build-1'
      )
      await fs.mkdir(build, { recursive: true })
      for (const file of ['output.pdf', 'output.synctex.gz']) {
        await fs.copyFile(
          Path.join(project.directory, file),
          Path.join(build, file)
        )
      }
      await fs.rm(Path.join(project.directory, 'output.synctex.gz'))
      const jump = () =>
        DockerRunner.promises.run(
          project.id,
          [
            'synctex',
            'view',
            '-i',
            '3:1:/compile/main.tex',
            '-o',
            '/compile/output.pdf',
          ],
          build,
          Settings.clsi.docker.image,
          TIMEOUT,
          {},
          'synctex-output',
          null
        )
      const started = Date.now()
      const warm = await jump()
      const took = Date.now() - started
      expect(warm.stdout).toContain('Page:1')
      expect(warm.stdout).toContain('/outputs/generated-files/build-1/output')
      const containers = await docker.listContainers({
        all: true,
        filters: { name: [`project-${project.id}-`] },
      })
      expect(containers).toHaveLength(1)

      // without that container, or when it cannot answer, one of its own does
      await DockerRunner.promises.kill(project.name)
      await docker.getContainer(project.name).wait()
      const cold = await jump()
      expect(cold.stdout).toBe(
        warm.stdout.replaceAll(/\/outputs\S*\/output/g, '/compile/output')
      )
      expect(took).toBeLessThan(2000)
    },
    TIMEOUT
  )

  it(
    'ends containers that nobody has used for a while',
    async () => {
      const project = await newProject()
      await run(project, 'true')
      await DockerRunner.stopIdleContainers()
      const isUp = async () =>
        (await docker.getContainer(project.name).inspect()).State.Running
      expect(await isUp()).toBe(true)
      WarmContainers.markUsed(project.name, Date.now() - 3600_000)
      await DockerRunner.stopIdleContainers()
      await docker.getContainer(project.name).wait()
      expect(await isUp()).toBe(false)
      expect((await run(project, 'echo again')).stdout).toBe('again\n')
    },
    TIMEOUT
  )
})
