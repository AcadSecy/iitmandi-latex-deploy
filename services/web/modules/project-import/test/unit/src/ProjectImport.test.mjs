import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/ProjectImport.mjs'

const USER = '507f191e810c19729de860e1'
const OTHER_USER = '507f191e810c19729de860e2'

describe('ProjectImport', function () {
  beforeEach(async function (ctx) {
    ctx.directory = await fs.mkdtemp(Path.join(os.tmpdir(), 'project-import-'))
    ctx.files = { 'main.tex': 'one', 'chapters/intro.tex': 'two' }

    // Holds the projects, and applies the filters that the module uses
    ctx.projects = []
    ctx.Project = {
      findOne: vi.fn(filter => ({
        exec: async () =>
          ctx.projects.find(
            project =>
              project.owner_ref === filter.owner_ref &&
              project.importedFilesHash === filter.importedFilesHash &&
              !project.trashed.includes(filter.trashed.$ne) &&
              !filter._id.$nin.includes(project._id)
          ) ?? null,
      })),
      updateOne: vi.fn(({ _id }, { $set }) => ({
        exec: async () => {
          Object.assign(
            ctx.projects.find(project => project._id === _id),
            $set
          )
        },
      })),
    }
    ctx.createProjectFromZipArchive = vi.fn(
      async (userId, name, zipPath, { findExistingProject }) => {
        const contentsPath = await fs.mkdtemp(Path.join(ctx.directory, 'zip-'))
        for (const [path, content] of Object.entries(ctx.files)) {
          const file = Path.join(contentsPath, path)
          await fs.mkdir(Path.dirname(file), { recursive: true })
          await fs.writeFile(file, content)
        }
        const existing = await findExistingProject(contentsPath)
        if (existing) return existing
        const project = {
          _id: `project-${ctx.projects.length + 1}`,
          owner_ref: userId,
          trashed: [],
          compiler: 'pdflatex',
        }
        ctx.projects.push(project)
        return project
      }
    )
    ctx.ensureRootDocumentIsValid = vi
      .fn()
      .mockResolvedValue({ rootResourcePath: '/main.tex' })

    vi.doMock('../../../../../app/src/models/Project.mjs', () => ({
      Project: ctx.Project,
    }))
    vi.doMock(
      '../../../../../app/src/Features/Uploads/ProjectUploadManager.mjs',
      () => ({
        default: {
          promises: {
            createProjectFromZipArchive: ctx.createProjectFromZipArchive,
          },
        },
      })
    )
    vi.doMock(
      '../../../../../app/src/Features/Project/ProjectRootDocManager.mjs',
      () => ({
        default: {
          promises: {
            ensureRootDocumentIsValid: ctx.ensureRootDocumentIsValid,
          },
        },
      })
    )

    const { default: ProjectImport } = await import(MODULE_PATH)
    ctx.importProject = (
      userId = USER,
      importedProjectIds = '',
      options,
      name = 'Thesis'
    ) =>
      ProjectImport.importProject(
        userId,
        name,
        '/uploads/thesis',
        importedProjectIds,
        options
      )
    ctx.first = await ctx.importProject()
  })

  afterEach(async function (ctx) {
    await fs.rm(ctx.directory, { recursive: true, force: true })
  })

  it('creates a project and gives its compiler and main file', function (ctx) {
    expect(ctx.first.project._id).to.equal('project-1')
    expect(ctx.first.details).to.deep.equal({
      compiler: 'pdflatex',
      mainFile: 'main.tex',
    })
  })

  it('finds the project that the same files became', async function (ctx) {
    const { project, details } = await ctx.importProject()
    expect(project._id).to.equal('project-1')
    expect(details).to.deep.equal({ unchanged: true })
    expect(ctx.projects).to.have.length(1)
  })

  it('keeps projects with different names and the same files', async function (ctx) {
    const { project, details } = await ctx.importProject(USER, '', {}, 'Paper')
    expect(project._id).to.equal('project-2')
    expect(details.unchanged).to.equal(undefined)
  })

  it('imports an explicit copy even when the files match', async function (ctx) {
    const { project, details } = await ctx.importProject(USER, '', {
      importAsCopy: true,
    })
    expect(project._id).to.equal('project-2')
    expect(details.unchanged).to.equal(undefined)
    expect(project.importedFilesHash).to.equal(
      ctx.first.project.importedFilesHash
    )
  })

  it('creates a project when a file is edited, renamed or removed', async function (ctx) {
    for (const files of [
      { 'main.tex': 'edited', 'chapters/intro.tex': 'two' },
      { 'main.tex': 'one', 'chapters/start.tex': 'two' },
      { 'main.tex': 'one' },
    ]) {
      ctx.files = files
      const { details } = await ctx.importProject()
      expect(details.unchanged).to.equal(undefined)
    }
    expect(ctx.projects).to.have.length(4)
  })

  it('creates a project when the first one is deleted', async function (ctx) {
    ctx.projects.length = 0
    const { details } = await ctx.importProject()
    expect(details.unchanged).to.equal(undefined)
    expect(ctx.projects).to.have.length(1)
  })

  it('creates a project when the user has trashed the first one', async function (ctx) {
    ctx.projects[0].trashed.push(USER)
    const { project } = await ctx.importProject()
    expect(project._id).to.equal('project-2')
  })

  it('ignores the project of another user', async function (ctx) {
    const { project, details } = await ctx.importProject(OTHER_USER)
    expect(project._id).to.equal('project-2')
    expect(details.unchanged).to.equal(undefined)
  })

  it('keeps two projects with the same files in one download', async function (ctx) {
    const twin = await ctx.importProject(USER, 'project-1')
    expect(twin.project._id).to.equal('project-2')

    const again = await ctx.importProject(USER, 'project-1')
    expect(again.project._id).to.equal('project-2')
    expect(again.details).to.deep.equal({ unchanged: true })
  })

  it('creates a project when the lookup fails', async function (ctx) {
    ctx.Project.findOne.mockReturnValue({
      exec: vi.fn().mockRejectedValue(new Error('no database')),
    })
    const { project } = await ctx.importProject()
    expect(project._id).to.equal('project-2')
  })

  it('reports the project when its files cannot be recorded', async function (ctx) {
    ctx.files = { 'main.tex': 'other' }
    ctx.Project.updateOne.mockReturnValue({
      exec: vi.fn().mockRejectedValue(new Error('no database')),
    })
    const { project } = await ctx.importProject()
    expect(project._id).to.equal('project-2')
  })

  it('leaves out a main file that cannot be read', async function (ctx) {
    ctx.files = { 'main.tex': 'other' }
    ctx.ensureRootDocumentIsValid.mockRejectedValue(new Error('no docs'))
    const { details } = await ctx.importProject()
    expect(details.mainFile).to.equal(undefined)
  })
})
