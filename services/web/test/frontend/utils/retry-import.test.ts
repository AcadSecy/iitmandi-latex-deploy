import { expect } from 'chai'
import sinon from 'sinon'
import {
  CHUNK_RETRY_DELAY_MS,
  MAX_CHUNK_RETRIES,
  ONLINE_WAIT_TIMEOUT_MS,
  retryImport,
} from '@/utils/retry-import'

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

async function advance(clock: sinon.SinonFakeTimers, ms: number) {
  await flush()
  clock.tick(ms)
  await flush()
}

function makeChunkError(
  name: 'ChunkLoadError' | 'TypeError' | 'Error',
  message: string,
  extra: Record<string, unknown> = {}
) {
  const err = new Error(message) as Error & Record<string, unknown>
  err.name = name
  Object.assign(err, extra)
  return err
}

function setOnLine(value: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => value,
  })
}

describe('retryImport', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    setOnLine(true)
    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(function () {
    clock.restore()
    sinon.restore()
    setOnLine(true)
  })

  it('retries after a CSS_CHUNK_LOAD_FAILED error that fails twice, then loads', async function () {
    let attempts = 0
    const cssError = makeChunkError(
      'Error',
      'Loading CSS chunk 2754 failed.\n(https://www.test-overleaf.com/stylesheets/2754.css)',
      {
        code: 'CSS_CHUNK_LOAD_FAILED',
        type: 'error',
        request: 'https://www.test-overleaf.com/stylesheets/2754.css',
      }
    )
    const fetchStub = sinon.stub(globalThis, 'fetch').resolves({
      status: 503,
    } as Response)

    const promise = retryImport(async () => {
      attempts++
      if (attempts <= 2) throw cssError
      return 'loaded'
    })

    await flush()
    expect(attempts).to.equal(1)

    await advance(clock, CHUNK_RETRY_DELAY_MS - 1)
    expect(attempts).to.equal(1)

    await advance(clock, 1)
    expect(attempts).to.equal(2)

    // Probe saw 503, not 404, so retry continues after 2s
    await advance(clock, CHUNK_RETRY_DELAY_MS * 2 - 1)
    expect(attempts).to.equal(2)

    await advance(clock, 1)
    expect(await promise).to.equal('loaded')
    expect(attempts).to.equal(3)
    expect(fetchStub.calledOnce).to.equal(true)
  })

  it('retries after ChunkLoadError and native dynamic import TypeError', async function () {
    let attempts = 0
    const errors = [
      makeChunkError('ChunkLoadError', 'Loading chunk 12 failed.'),
      makeChunkError(
        'TypeError',
        'Failed to fetch dynamically imported module: https://www.test-overleaf.com/js/chunk.js'
      ),
    ]

    const promise = retryImport(async () => {
      const err = errors[attempts]
      attempts++
      if (err) throw err
      return 'ok'
    })

    await flush()
    expect(attempts).to.equal(1)
    await advance(clock, 1000)
    expect(attempts).to.equal(2)
    await advance(clock, 2000)
    expect(await promise).to.equal('ok')
    expect(attempts).to.equal(3)
  })

  it('waits until the browser fires online before scheduling the retry', async function () {
    setOnLine(false)
    let attempts = 0
    const promise = retryImport(async () => {
      attempts++
      if (attempts === 1) {
        throw makeChunkError('ChunkLoadError', 'Loading chunk 7 failed.')
      }
      return 'back-online'
    })

    await flush()
    expect(attempts).to.equal(1)

    // Still offline: must not retry even after backoff passes
    await advance(clock, 10_000)
    expect(attempts).to.equal(1)

    setOnLine(true)
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(attempts).to.equal(1)

    await advance(clock, CHUNK_RETRY_DELAY_MS)
    expect(await promise).to.equal('back-online')
    expect(attempts).to.equal(2)
  })

  it('retries anyway after the offline wait timeout when navigator.onLine stays false', async function () {
    setOnLine(false)
    const removeSpy = sinon.spy(window, 'removeEventListener')
    let attempts = 0
    const promise = retryImport(async () => {
      attempts++
      if (attempts === 1) {
        throw makeChunkError('ChunkLoadError', 'Loading chunk 8 failed.')
      }
      return 'recovered'
    })

    await flush()
    expect(attempts).to.equal(1)

    await advance(clock, ONLINE_WAIT_TIMEOUT_MS - 1)
    expect(attempts).to.equal(1)

    await advance(clock, 1)
    expect(attempts).to.equal(1)
    expect(removeSpy.calledWith('online')).to.equal(true)

    await advance(clock, CHUNK_RETRY_DELAY_MS)
    expect(await promise).to.equal('recovered')
    expect(attempts).to.equal(2)
  })

  it('retries six times with 1, 2, 4, 8, 8, 8s backoff then rejects', async function () {
    let attempts = 0
    const finalError = makeChunkError(
      'ChunkLoadError',
      'Loading chunk 99 failed.'
    )
    const promise = retryImport(async () => {
      attempts++
      throw finalError
    }).catch(err => err)

    const delays = [1000, 2000, 4000, 8000, 8000, 8000]
    expect(delays).to.have.length(MAX_CHUNK_RETRIES)

    await flush()
    expect(attempts).to.equal(1)

    for (let i = 0; i < delays.length; i++) {
      await advance(clock, delays[i] - 1)
      expect(attempts).to.equal(i + 1)
      await advance(clock, 1)
      expect(attempts).to.equal(i + 2)
    }

    expect(await promise).to.equal(finalError)
    expect(attempts).to.equal(MAX_CHUNK_RETRIES + 1)
  })

  it('stops after the second try when a HEAD probe returns 404 or 410', async function () {
    for (const status of [404, 410]) {
      const fetchStub = sinon.stub(globalThis, 'fetch').resolves({
        status,
      } as Response)
      try {
        const err = makeChunkError(
          status === 404 ? 'Error' : 'ChunkLoadError',
          status === 404
            ? 'Loading CSS chunk 2754 failed.'
            : 'Loading chunk 2754 failed.',
          {
            ...(status === 404 ? { code: 'CSS_CHUNK_LOAD_FAILED' } : {}),
            request: 'https://www.test-overleaf.com/js/missing.js',
          }
        )

        let attempts = 0
        const promise = retryImport(async () => {
          attempts++
          throw err
        }).catch(caught => caught)

        await flush()
        expect(attempts).to.equal(1)
        expect(fetchStub.called).to.equal(false)

        await advance(clock, CHUNK_RETRY_DELAY_MS)
        expect(await promise).to.equal(err)
        expect(attempts).to.equal(2)
        expect(fetchStub.calledOnce).to.equal(true)
        expect(fetchStub.firstCall.args[0]).to.equal(err.request)
        expect(fetchStub.firstCall.args[1]).to.include({
          method: 'HEAD',
          credentials: 'same-origin',
          cache: 'no-store',
        })
      } finally {
        fetchStub.restore()
      }
    }
  })

  it('keeps retrying when the probe fails, hangs, or is cross-origin', async function () {
    const cases: Array<{
      name: string
      request: string
      stub: () => sinon.SinonStub
      waitProbe?: boolean
    }> = [
      {
        name: 'network error',
        request: 'https://www.test-overleaf.com/js/a.js',
        stub: () =>
          sinon.stub(globalThis, 'fetch').rejects(new TypeError('offline')),
      },
      {
        name: 'cross-origin',
        request: 'https://other.example/js/a.js',
        stub: () => sinon.stub(globalThis, 'fetch'),
      },
      {
        name: 'hanging probe',
        request: 'https://www.test-overleaf.com/js/a.js',
        waitProbe: true,
        stub: () =>
          sinon.stub(globalThis, 'fetch').callsFake(
            (_url, init) =>
              new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () =>
                  reject(new Error('aborted'))
                )
              })
          ),
      },
    ]

    for (const c of cases) {
      const fetchStub = c.stub()
      try {
        let attempts = 0
        const promise = retryImport(async () => {
          attempts++
          if (attempts <= 2) {
            throw makeChunkError('ChunkLoadError', 'Loading chunk failed.', {
              request: c.request,
            })
          }
          return 'ok'
        })

        await flush()
        await advance(clock, CHUNK_RETRY_DELAY_MS)
        expect(attempts, c.name).to.equal(2)

        if (c.waitProbe) {
          await advance(clock, 3000)
        }
        if (c.name === 'cross-origin') {
          expect(fetchStub.called, c.name).to.equal(false)
        }

        await advance(clock, CHUNK_RETRY_DELAY_MS * 2)
        expect(await promise, c.name).to.equal('ok')
        expect(attempts, c.name).to.equal(3)
      } finally {
        fetchStub.restore()
      }
    }
  })

  it('rethrows non-chunk errors immediately without retrying', async function () {
    let attempts = 0
    const err = new SyntaxError('Unexpected token')

    let caught: unknown
    try {
      await retryImport(async () => {
        attempts++
        throw err
      })
    } catch (e) {
      caught = e
    }

    expect(caught).to.equal(err)
    expect(attempts).to.equal(1)
  })
})
