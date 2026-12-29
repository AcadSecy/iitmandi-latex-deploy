import { expect } from 'chai'
import sinon from 'sinon'
import { fetchRange } from '@/features/pdf-preview/util/pdf-caching'
import type { ProcessedPDFFile } from '@ol-types/compile'

function makeChunkBuffer(size: number, fill: number) {
  return new Uint8Array(size).fill(fill).buffer
}

function makeMetrics() {
  return {
    failedCount: 0,
    failedOnce: false,
    tooMuchBandwidthCount: 0,
    tooManyRequestsCount: 0,
    cachedCount: 0,
    cachedBytes: 0,
    fetchedCount: 0,
    fetchedBytes: 0,
    latencyComputeMax: 0,
    latencyComputeTotal: 0,
    requestedCount: 0,
    requestedBytes: 0,
    oldUrlHitCount: 0,
    oldUrlMissCount: 0,
    enablePdfCaching: true,
    prefetchingEnabled: true,
    prefetchLargeEnabled: true,
    cachedUrlLookupEnabled: true,
  }
}

describe('pdf-caching fetchRange', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('keeps prefetched chunks sorted and deduplicated when reading out of order', async function () {
    const encoder = new TextEncoder()
    const prefix = encoder.encode('1 0 ')
    const lowBodySize = 196
    const highBodySize = 196
    // Two 200-byte chunks sitting past the end of their respective 100-byte reads
    const lowRange = {
      objectId: prefix,
      start: 50,
      end: 250,
      size: 200,
      hash: 'low-hash',
    }
    const highRange = {
      objectId: prefix,
      start: 1050,
      end: 1250,
      size: 200,
      hash: 'high-hash',
    }

    const file: ProcessedPDFFile = {
      size: 2000,
      build: 'b1',
      contentId: 'c1',
      editorId: 'e1',
      createdAt: new Date(),
      ranges: [lowRange, highRange],
      prefetched: [],
      preprocessed: true,
    } as unknown as ProcessedPDFFile

    const fetchStub = sinon
      .stub(globalThis, 'fetch')
      .callsFake(async (url: any) => {
        const urlStr = String(url)
        if (urlStr.includes('high-hash')) {
          const body = makeChunkBuffer(highBodySize, 0xaa)
          return new Response(body, {
            status: 200,
            headers: { 'Content-Length': String(highBodySize) },
          })
        }
        if (urlStr.includes('low-hash')) {
          const body = makeChunkBuffer(lowBodySize, 0xbb)
          return new Response(body, {
            status: 200,
            headers: { 'Content-Length': String(lowBodySize) },
          })
        }
        // dynamic range bytes
        return new Response(makeChunkBuffer(50, 0x11), {
          status: 206,
          headers: { 'Content-Length': '50' },
        })
      })

    const common = {
      url: 'https://example.test/project/p1/build/b1/output/output.pdf',
      file,
      queryForChunks: 'clsiserverid=c1',
      metrics: makeMetrics() as any,
      usageScore: new Map<string, number>(),
      cachedUrls: new Map<string, { url: string; init: RequestInit }>(),
      verifyChunks: false,
      prefetchingEnabled: false,
      prefetchLargeEnabled: false,
      cachedUrlLookupEnabled: false,
      abortSignal: new AbortController().signal,
      canTryFromCache: () => false,
      fallbackToCacheURL: '',
    }

    // Jump to the high offset first (e.g. page 300), prefetching highRange
    await fetchRange({ ...common, start: 1000, end: 1100 })
    // Then jump back to the low offset (e.g. page 50), prefetching lowRange
    await fetchRange({ ...common, start: 0, end: 100 })

    expect(file.prefetched.map(c => c.start)).to.deep.equal([50, 1050])

    fetchStub.resetHistory()
    // Re-read inside the tail of lowRange: should reuse prefetched bytes
    await fetchRange({ ...common, start: 100, end: 200 })

    const lowFetches = fetchStub
      .getCalls()
      .filter(call => String(call.args[0]).includes('low-hash'))
    expect(lowFetches).to.have.length(0)
    expect(file.prefetched).to.have.length(2)
  })
})
