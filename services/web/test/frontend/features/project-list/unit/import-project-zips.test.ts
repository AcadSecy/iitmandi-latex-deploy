import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import {
  importProjectZips,
  type ImportResult,
} from '@/features/project-list/util/import-project-zips'
import type { ProjectZip } from '@/features/project-list/util/project-zips'
import getMeta from '@/utils/meta'
import { buildZip, projectZip } from '../helpers/multi-project-zip'

const UPLOAD_URL = '/project/new/upload'
const MB = 1024 * 1024

async function makeArchive(entries: { name: string; content: Buffer }[]) {
  const bytes = await buildZip(entries)
  const blob = new Blob([bytes], { type: 'application/zip' })
  // Parse the zip central directory offset using project-zips's reader
  const { readProjectZips } =
    await import('@/features/project-list/util/project-zips')
  const zips = (await readProjectZips(blob))!
  return { blob, zips }
}

describe('importProjectZips', function () {
  let originalMax: number

  beforeEach(function () {
    originalMax = getMeta('ol-ExposedSettings').maxUploadSize
    getMeta('ol-ExposedSettings').maxUploadSize = MB
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token')
  })

  afterEach(function () {
    getMeta('ol-ExposedSettings').maxUploadSize = originalMax
    window.metaAttributesCache.delete('ol-csrfToken')
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  it('fails remaining zips with not-logged-in without uploading them after a 401/403', async function () {
    let calls = 0
    fetchMock.post(UPLOAD_URL, () => {
      calls++
      return { status: 401, body: 'nope' }
    })
    const { blob, zips } = await makeArchive([
      { name: 'One.zip', content: await projectZip('1') },
      { name: 'Two.zip', content: await projectZip('2') },
    ])
    const events: [number, ImportResult][] = []
    await importProjectZips(
      blob,
      zips,
      (i, r) => events.push([i, r]),
      new AbortController().signal
    )
    expect(calls).to.equal(1)
    expect(events.filter(([, r]) => r.status === 'failed')).to.deep.equal([
      [0, { status: 'failed', failure: 'not-logged-in' }],
      [1, { status: 'failed', failure: 'not-logged-in' }],
    ])
  })

  it('stops after 15 rate-limit waits and reports rate-limit-hit', async function () {
    let calls = 0
    fetchMock.post(UPLOAD_URL, () => {
      calls++
      return { status: 429, body: 'busy' }
    })
    const { setTimeout: realSetTimeout } = globalThis
    let waits = 0
    sinon.stub(globalThis, 'setTimeout').callsFake(((
      cb: () => void,
      ms?: number,
      ...args: unknown[]
    ) => {
      if (ms === 60_000) {
        waits++
        queueMicrotask(cb)
        return 0
      }
      return realSetTimeout(cb, ms, ...args)
    }) as typeof setTimeout)

    const { blob, zips } = await makeArchive([
      { name: 'One.zip', content: await projectZip('1') },
    ])
    const events: ImportResult[] = []
    await importProjectZips(
      blob,
      zips,
      (_, r) => events.push(r),
      new AbortController().signal
    )
    expect(waits).to.equal(15)
    expect(calls).to.equal(16)
    expect(events[events.length - 1]).to.deep.equal({
      status: 'failed',
      failure: 'rate-limit-hit',
    })
  })

  it('reports invalid-zip when extraction fails and upload-failed when the response lacks project_id', async function () {
    fetchMock.post(UPLOAD_URL, { status: 200, body: { success: true } })
    const { blob, zips } = await makeArchive([
      { name: 'Good.zip', content: await projectZip('1') },
    ])
    const badZip: ProjectZip = {
      name: 'Bad',
      size: 10,
      compressedSize: 10,
      method: 99,
      headerOffset: 0,
    }
    const events: [number, ImportResult][] = []
    await importProjectZips(
      blob,
      [badZip, zips[0]],
      (i, r) => events.push([i, r]),
      new AbortController().signal
    )
    expect(events.filter(([, r]) => r.status === 'failed')).to.deep.equal([
      [0, { status: 'failed', failure: 'invalid-zip' }],
      [1, { status: 'failed', failure: 'upload-failed', message: undefined }],
    ])
  })

  it('returns immediately if aborted right after a 429 response arrives', async function () {
    const controller = new AbortController()
    fetchMock.post(UPLOAD_URL, () => ({ status: 429, body: 'busy' }))
    const { setTimeout: realSetTimeout } = globalThis
    let scheduledWait = false
    sinon.stub(globalThis, 'setTimeout').callsFake(((
      cb: () => void,
      ms?: number,
      ...args: unknown[]
    ) => {
      if (ms === 60_000) {
        scheduledWait = true
        return 0
      }
      return realSetTimeout(cb, ms, ...args)
    }) as typeof setTimeout)

    const { blob, zips } = await makeArchive([
      { name: 'One.zip', content: await projectZip('1') },
    ])
    const events: ImportResult[] = []
    const run = importProjectZips(
      blob,
      zips,
      (_, r) => {
        events.push(r)
        if (r.status === 'rate-limited') {
          controller.abort('user-cancelled')
        }
      },
      controller.signal
    )
    const outcome = await Promise.race([
      run.then(() => 'finished'),
      new Promise<string>(resolve => realSetTimeout(() => resolve('hung'), 50)),
    ])
    expect(outcome).to.equal('finished')
    expect(scheduledWait).to.equal(false)
    expect(events.map(e => e.status)).to.deep.equal([
      'importing',
      'rate-limited',
    ])
  })

  it('handles empty list, Hindi names, HTML 403 without logging out, and removes abort listeners', async function () {
    const emptyEvents: ImportResult[] = []
    await importProjectZips(
      new Blob([]),
      [],
      (_, r) => emptyEvents.push(r),
      new AbortController().signal
    )
    expect(emptyEvents).to.deep.equal([])

    let calls = 0
    fetchMock.post(UPLOAD_URL, () => {
      calls++
      if (calls === 1) {
        return {
          status: 403,
          headers: { 'Content-Type': 'text/html' },
          body: '<html>blocked</html>',
        }
      }
      if (calls === 2) {
        return { status: 429, body: 'busy' }
      }
      return { status: 200, body: { success: true, project_id: 'hi-id' } }
    })

    const { setTimeout: realSetTimeout } = globalThis
    sinon.stub(globalThis, 'setTimeout').callsFake(((
      cb: () => void,
      ms?: number,
      ...args: unknown[]
    ) => {
      if (ms === 60_000) {
        queueMicrotask(cb)
        return 0
      }
      return realSetTimeout(cb, ms, ...args)
    }) as typeof setTimeout)

    fetchMock.post('/project/hi-id/compile', {
      status: 'success',
      outputFiles: [],
    })
    const controller = new AbortController()
    const addSpy = sinon.spy(controller.signal, 'addEventListener')
    const removeSpy = sinon.spy(controller.signal, 'removeEventListener')
    const { blob, zips } = await makeArchive([
      { name: 'प्रथम.zip', content: await projectZip('1') },
      { name: 'द्वितीय.zip', content: await projectZip('2') },
    ])
    const events: [number, ImportResult][] = []
    await importProjectZips(
      blob,
      zips,
      (i, r) => events.push([i, r]),
      controller.signal
    )
    expect(events.filter(([, r]) => r.status === 'failed')).to.deep.equal([
      [0, { status: 'failed', failure: 'upload-blocked-by-network' }],
    ])
    expect(events[events.length - 1]).to.deep.equal([
      1,
      {
        status: 'created',
        projectId: 'hi-id',
        mainFile: undefined,
        compiler: undefined,
        check: { compile: 'success', compiler: undefined, missingFonts: [] },
      },
    ])
    expect(removeSpy.callCount).to.equal(1)
    expect(addSpy.callCount).to.be.greaterThan(0)
  })
})
