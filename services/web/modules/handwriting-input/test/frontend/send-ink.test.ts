import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { FetchError } from '@/infrastructure/fetch-json'
import { readUploadBytes } from '@/shared/utils/upload-transport'
import { sendInk } from '../../frontend/js/send-ink'
import type { Ink } from '../../frontend/js/recognition'

const RECOGNIZE = '/project/project-1/handwriting/recognize'

describe('sending handwriting', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  async function sent() {
    const [{ options }] = fetchMock.callHistory.calls(RECOGNIZE)
    const form = options.body as unknown as FormData
    expect(form).to.be.an.instanceOf(FormData)
    expect([...form.keys()]).to.deep.equal(['ink'])
    // The browser has to set it, with the boundary of the form
    expect(options.headers).not.to.have.property('content-type')
    const bytes = await readUploadBytes(form.get('ink') as File)
    return JSON.parse(Buffer.from(bytes).toString())
  }

  it('sends many points as a file, which the proxy takes', async function () {
    fetchMock.post(RECOGNIZE, { latex: 'x', confidence: 0.9 })
    const strokes: Ink = Array.from({ length: 20 }, (_, i) =>
      Array.from({ length: 100 }, (_, j) => ({ x: j + 0.5, y: i }))
    )
    expect(await sendInk('project-1', strokes)).to.deep.equal({
      latex: 'x',
      confidence: 0.9,
    })
    expect(await sent()).to.deep.equal({ strokes })
  })

  it('sends a photo as a file', async function () {
    fetchMock.post(RECOGNIZE, { latex: 'x', confidence: 0.9 })
    const picture = { width: 900, height: 1000, pixels: 'A'.repeat(1_200_000) }
    await sendInk('project-1', [picture])
    expect(await sent()).to.deep.equal({ picture })
  })

  it('keeps the status of a refusal, so that the panel can say why', async function () {
    fetchMock.post(RECOGNIZE, { status: 504, body: { error: 'timeout' } })
    let error: unknown
    try {
      await sendInk('project-1', [[{ x: 1, y: 1 }]])
    } catch (err) {
      error = err
    }
    expect(error).to.be.an.instanceOf(FetchError)
    expect((error as FetchError).response?.status).to.equal(504)
  })
})
