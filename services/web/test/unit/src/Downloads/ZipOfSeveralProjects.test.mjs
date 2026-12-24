import { PassThrough, Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH =
  '../../../../app/src/Features/Downloads/ProjectZipStreamManager.mjs'

// The names listed at the end of a ZIP file
function namesInZip(zip) {
  const names = []
  let at = zip.indexOf('PK\x01\x02', 0, 'latin1')
  while (at !== -1) {
    const length = zip.readUInt16LE(at + 28)
    names.push(zip.subarray(at + 46, at + 46 + length).toString('utf8'))
    at = zip.indexOf('PK\x01\x02', at + 46 + length, 'latin1')
  }
  return names
}

describe('A ZIP of several projects', function () {
  beforeEach(async function (ctx) {
    ctx.projects = {}
    ctx.HistoryManager = {
      flushProject: vi.fn((projectId, callback) => callback()),
      getLatestZipWithHistoryId: vi.fn((historyId, callback) =>
        callback(null, Readable.from([Buffer.from(`zip of ${historyId}`)]))
      ),
    }
    vi.doMock('@overleaf/logger', () => ({
      default: { error: vi.fn(), err: vi.fn(), debug: vi.fn() },
    }))
    vi.doMock(
      '../../../../app/src/Features/History/HistoryManager.mjs',
      () => ({
        default: ctx.HistoryManager,
      })
    )
    ctx.getProjectError = {}
    vi.doMock('../../../../app/src/Features/Project/ProjectGetter.mjs', () => ({
      default: {
        getProject: (id, projection, callback) =>
          callback(ctx.getProjectError[id] || null, ctx.projects[id]),
      },
    }))
    vi.doMock(
      '../../../../app/src/Features/Project/ProjectEntityHandler.mjs',
      () => ({
        default: {
          getAllDocs: (id, callback) => callback(null, {}),
          getAllFiles: (id, callback) => callback(null, {}),
        },
      })
    )
    ctx.manager = (await import(MODULE_PATH)).default
    ctx.add = (id, name) => {
      ctx.projects[id] = { name, overleaf: { history: { id } } }
    }
    ctx.download = async () => {
      const archive = await new Promise((resolve, reject) =>
        ctx.manager.createZipStreamForMultipleProjects(
          Object.keys(ctx.projects),
          true,
          (error, stream) => (error ? reject(error) : resolve(stream))
        )
      )
      return namesInZip(await buffer(archive))
    }
  })

  it('has both of two projects with the same name', async function (ctx) {
    ctx.add('a', 'Report')
    ctx.add('b', 'report')
    ctx.add('c', 'Report')
    expect(await ctx.download()).to.deep.equal([
      'Report.zip',
      'report (1).zip',
      'Report (2).zip',
    ])
  })

  it('uses names that Windows can unpack', async function (ctx) {
    ctx.add('a', 'Lab 3: results?')
    ctx.add('b', 'Draft...')
    ctx.add('c', 'थीसिस')
    expect(await ctx.download()).to.deep.equal([
      'Lab 3_ results_.zip',
      'Draft.zip',
      'थीसिस.zip',
    ])
  })

  it('has a project that has no history', async function (ctx) {
    ctx.add('a', 'First')
    ctx.projects.b = { name: 'Second' }
    ctx.add('c', 'Third')
    expect(await ctx.download()).to.deep.equal([
      'First.zip',
      'Second.zip',
      'Third.zip',
    ])
  })

  it('goes on when one project cannot be read, and says so', async function (ctx) {
    ctx.add('a', 'First')
    ctx.add('b', 'Second')
    ctx.add('c', 'Third')
    ctx.HistoryManager.flushProject.mockImplementation((id, callback) =>
      callback(id === 'b' ? new Error('history is down') : null)
    )
    expect(await ctx.download()).to.deep.equal([
      'First.zip',
      'Second - not downloaded.txt',
      'Third.zip',
    ])
  })

  it('goes on when one project breaks off half way', async function (ctx) {
    ctx.add('a', 'First')
    ctx.add('b', 'Second')
    ctx.add('c', 'Third')
    ctx.HistoryManager.getLatestZipWithHistoryId.mockImplementation(
      (id, callback) => {
        async function* parts() {
          yield Buffer.from('half')
          if (id === 'b') throw new Error('connection lost')
        }
        callback(null, Readable.from(parts()))
      }
    )
    const names = await ctx.download()
    expect(names).to.include('First.zip')
    expect(names).to.include('Second - not downloaded.txt')
    expect(names).to.include('Third.zip')
  })

  it('goes on when looking up one project fails, and says so', async function (ctx) {
    ctx.add('a', 'First')
    ctx.add('b', 'Second')
    ctx.add('c', 'Third')
    ctx.getProjectError.b = new Error('mongo timeout')
    expect(await ctx.download()).to.deep.equal([
      'First.zip',
      'project - not downloaded.txt',
      'Third.zip',
    ])
  })

  it('handles a project that has no name', async function (ctx) {
    ctx.add('a', 'First')
    ctx.projects.b = { overleaf: { history: { id: 'b' } } }
    ctx.add('c', 'Third')
    expect(await ctx.download()).to.deep.equal([
      'First.zip',
      'project.zip',
      'Third.zip',
    ])
  })

  it('does not fail when a project stream emits both error and end', async function (ctx) {
    ctx.add('a', 'First')
    ctx.add('b', 'Second')
    ctx.add('c', 'Third')
    ctx.HistoryManager.getLatestZipWithHistoryId.mockImplementation(
      (id, callback) => {
        if (id !== 'b') {
          return callback(null, Readable.from([Buffer.from(`zip of ${id}`)]))
        }
        const stream = new PassThrough()
        callback(null, stream)
        queueMicrotask(() => {
          stream.emit('error', new Error('connection lost'))
          stream.emit('end')
        })
      }
    )
    const names = await ctx.download()
    expect(names).to.include('First.zip')
    expect(names.filter(n => n === 'Second - not downloaded.txt')).to.have.length(1)
    expect(names).to.include('Third.zip')
  })
})
