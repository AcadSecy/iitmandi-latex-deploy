// Pre-started ready containers with real Docker. Run alongside
// WarmContainers.test.js in the CI "Compile service" job; skipped elsewhere.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import Path from 'node:path'
import Docker from 'dockerode'

const enabled = process.env.DOCKER_RUNNER === 'true'
const TIMEOUT = 60_000

describe.skipIf(!enabled)('ready containers made in advance', () => {
  const docker = new Docker()
  const projects = []
  let Settings, DockerRunner, ReadyContainers, WarmContainers

  beforeAll(async () => {
    Settings = (await import('@overleaf/settings')).default
    DockerRunner = (await import('../../app/js/DockerRunner.mjs')).default
    ReadyContainers = await import('../../app/js/ReadyContainers.js')
    WarmContainers = await import('../../app/js/WarmContainers.js')
    Settings.clsi.docker.warmContainers = 20
    Settings.clsi.docker.readyContainers = 4
    Settings.path.sandboxedCompilesHostDirOutput ??= Settings.path.outputDir
  })

  afterAll(async () => {
    DockerRunner.stopContainerMonitor()
    await Promise.all(
      projects.map(({ name }) =>
        docker
          .getContainer(name)
          .remove({ force: true, v: true })
          .catch(() => {})
      )
    )
    const leftover = await docker.listContainers({
      all: true,
      filters: {
        label: [`${ReadyContainers.LABEL}=${WarmContainers.labelValue()}`],
      },
    })
    await Promise.all(
      leftover.map(c =>
        docker
          .getContainer(c.Id)
          .remove({ force: true, v: true })
          .catch(() => {})
      )
    )
  }, TIMEOUT)

  async function newProject(files = {}) {
    const id = `${'0'.repeat(20)}88${String(projects.length).padStart(2, '0')}`
    const directory = Path.join(Settings.path.compilesDir, id)
    await fs.rm(directory, { recursive: true, force: true })
    await fs.mkdir(directory, { recursive: true })
    await fs.chmod(directory, 0o777)
    for (const [k, v] of Object.entries(files)) {
      await fs.writeFile(Path.join(directory, k), v)
    }
    const project = { id, directory, name: null }
    projects.push(project)
    return project
  }

  function standardEnv(projectId) {
    return {
      OVERLEAF_PROJECT_ID: projectId,
      ...(Settings.texliveOpenoutAny && {
        openout_any: Settings.texliveOpenoutAny,
      }),
      ...(Settings.texliveMaxPrintLine && {
        max_print_line: Settings.texliveMaxPrintLine,
      }),
    }
  }

  function defaultTimeout() {
    return (Settings.defaultFeatures?.compileTimeout || 180) * 1000
  }

  function start(project, script, timeout = defaultTimeout()) {
    let name
    const result = new Promise(resolve => {
      name = DockerRunner.run(
        project.id,
        ['sh', '-c', script],
        project.directory,
        Settings.clsi.docker.image,
        timeout,
        standardEnv(project.id),
        'standard',
        null,
        (error, output) => resolve({ error, ...output })
      )
    })
    project.name ??= name
    return { name, result }
  }

  const run = (project, script, timeout) =>
    start(project, script, timeout).result

  it(
    'compiles a project in a ready container, sees only its own files and env, and reuses it',
    async () => {
      expect(await DockerRunner.fillReadyContainer()).toBe(true)
      const list = await docker.listContainers({
        filters: {
          label: [`${ReadyContainers.LABEL}=${WarmContainers.labelValue()}`],
        },
      })
      const ready = list.find(c =>
        ReadyContainers.isReadyName(c.Names[0].slice(1))
      )
      expect(ready).toBeTruthy()
      const project = await newProject({ 'main.tex': 'mine\n' })
      const first = await run(
        project,
        'ls -A /compile; cat /compile/main.tex; echo "ID=$OVERLEAF_PROJECT_ID"'
      )
      expect(first.error).toBeNull()
      expect(first.stdout).toBe(`main.tex\nmine\nID=${project.id}\n`)
      const info = await docker.getContainer(project.name).inspect()
      expect(info.Id).toBe(ready.Id)
      expect(await WarmContainers.hasCurrentFolders(project.name)).toBe(true)

      const second = await run(project, 'echo "ID=$OVERLEAF_PROJECT_ID"')
      expect(second.stdout).toBe(`ID=${project.id}\n`)
      expect(
        (await docker.getContainer(project.name).inspect()).State.StartedAt
      ).toBe(info.State.StartedAt)
    },
    TIMEOUT
  )

  it(
    'gives two concurrent projects two distinct ready containers',
    async () => {
      await DockerRunner.fillReadyContainer()
      await DockerRunner.fillReadyContainer()
      const a = await newProject({ 'main.tex': 'alpha\n' })
      const b = await newProject({ 'main.tex': 'beta\n' })
      const [ra, rb] = await Promise.all([
        run(a, 'cat /compile/main.tex; ls -A /compile'),
        run(b, 'cat /compile/main.tex; ls -A /compile'),
      ])
      expect(ra.stdout).toBe('alpha\nmain.tex\n')
      expect(rb.stdout).toBe('beta\nmain.tex\n')
      const [ia, ib] = await Promise.all([
        docker.getContainer(a.name).inspect(),
        docker.getContainer(b.name).inspect(),
      ])
      expect(ia.Id).not.toBe(ib.Id)
    },
    TIMEOUT
  )

  it(
    'handles Recompile from scratch and Stop cleanly',
    async () => {
      await DockerRunner.fillReadyContainer()
      const project = await newProject({ file: 'old\n' })
      await run(project, 'cat /compile/file')
      await fs.rm(project.directory, { recursive: true })
      await fs.mkdir(project.directory)
      await fs.chmod(project.directory, 0o777)
      await fs.writeFile(Path.join(project.directory, 'file'), 'new\n')
      expect((await run(project, 'cat /compile/file')).stdout).toBe('new\n')

      const { name, result } = start(project, 'sleep 100')
      await new Promise(resolve => setTimeout(resolve, 500))
      await DockerRunner.promises.kill(name)
      expect((await result).error).toMatchObject({ terminated: true })
      // the container has ended, and must not come back with the old folders
      expect(
        (await run(project, 'cat /compile/file; ls /compile')).stdout
      ).toBe('new\nfile\n')
      await docker.getContainer(project.name).kill()
      expect((await run(project, 'cat /compile/file')).stdout).toBe('new\n')
    },
    TIMEOUT
  )

  it(
    'makes the same Docker calls when COMPILE_READY_CONTAINERS is 0',
    async () => {
      Settings.clsi.docker.readyContainers = 0
      expect(await DockerRunner.fillReadyContainer()).toBe(false)
      const project = await newProject({ 'main.tex': 'cold\n' })
      const res = await run(project, 'cat /compile/main.tex')
      expect(res.stdout).toBe('cold\n')
      const info = await docker.getContainer(project.name).inspect()
      expect(info.Config.Labels[WarmContainers.LABEL]).toBe(
        WarmContainers.labelValue()
      )
      expect(info.Config.Labels[ReadyContainers.LABEL]).toBeUndefined()
      Settings.clsi.docker.readyContainers = 4
    },
    TIMEOUT
  )

  it(
    'takes over unused ready containers after a restart',
    async () => {
      await DockerRunner.fillReadyContainer()
      const before = await docker.listContainers({
        filters: {
          label: [`${ReadyContainers.LABEL}=${WarmContainers.labelValue()}`],
        },
      })
      const readyId = before.find(c =>
        ReadyContainers.isReadyName(c.Names[0].slice(1))
      )?.Id
      expect(readyId).toBeTruthy()
      DockerRunner.stopContainerMonitor()
      vi.resetModules()
      const RestartedSettings = (await import('@overleaf/settings')).default
      RestartedSettings.clsi.docker.warmContainers = 20
      RestartedSettings.clsi.docker.readyContainers = 4
      RestartedSettings.path.sandboxedCompilesHostDirOutput ??=
        RestartedSettings.path.outputDir
      const RestartedRunner = (await import('../../app/js/DockerRunner.mjs'))
        .default
      try {
        await RestartedRunner.recoverReadyContainers()
        const project = await newProject({ 'main.tex': 'after-restart\n' })
        let name
        const res = await new Promise(resolve => {
          name = RestartedRunner.run(
            project.id,
            ['sh', '-c', 'cat /compile/main.tex'],
            project.directory,
            Settings.clsi.docker.image,
            defaultTimeout(),
            standardEnv(project.id),
            'standard',
            null,
            (error, output) => resolve({ error, ...output })
          )
        })
        project.name = name
        expect(res.stdout).toBe('after-restart\n')
        expect((await docker.getContainer(name).inspect()).Id).toBe(readyId)
      } finally {
        RestartedRunner.stopContainerMonitor()
      }
    },
    TIMEOUT
  )
})
