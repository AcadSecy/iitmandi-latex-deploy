import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import DocumentCompiler from '../../../../../frontend/js/features/pdf-preview/util/compiler'

const COMPILE = /\/project\/project-1\/compile\?/
const STOP = /\/project\/project-1\/compile\/stop/

// Node's AbortSignal.any() refuses the signals of jsdom
function anySignal(signals: AbortSignal[]) {
  const controller = new AbortController()
  for (const signal of signals) {
    signal.addEventListener('abort', () => controller.abort())
  }
  return controller.signal
}

// setImmediate is not faked
const settled = () => new Promise(resolve => setImmediate(resolve))

const compileCalls = () => fetchMock.callHistory.calls(COMPILE).length

describe('DocumentCompiler', function () {
  let compiler: DocumentCompiler
  let compiling: boolean
  let setData: sinon.SinonStub
  let setError: sinon.SinonStub
  let cleanupCompileResult: sinon.SinonStub
  let awaitBufferedOps: sinon.SinonStub

  beforeEach(function () {
    sinon.stub(AbortSignal, 'any').callsFake(anySignal)
    compiling = false
    setData = sinon.stub()
    setError = sinon.stub()
    cleanupCompileResult = sinon.stub()
    awaitBufferedOps = sinon.stub().resolves()
    compiler = new DocumentCompiler({
      projectId: 'project-1',
      setChangedAt: sinon.stub(),
      setCompiling: value => {
        compiling = value as boolean
      },
      setData,
      setFirstRenderDone: sinon.stub(),
      setDeliveryLatencies: sinon.stub(),
      setError,
      cleanupCompileResult,
      signal: new AbortController().signal,
      openDocs: { awaitBufferedOps } as any,
      getRootDocInfo: () => ({ rootDocId: 'doc-1', rootResourcePath: 'a.tex' }),
    })
  })

  afterEach(function () {
    sinon.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  describe('stopCompile', function () {
    let clock: sinon.SinonFakeTimers
    let answer: (response: object) => void

    beforeEach(function () {
      clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      fetchMock.post(
        COMPILE,
        new Promise<object>(resolve => {
          answer = resolve
        })
      )
      fetchMock.post(/\/compile\/queue\/promote/, 200)
    })

    it('waits for the answer to the stopped compile before another can start', async function () {
      fetchMock.post(STOP, 200)
      const finished = compiler.compile()
      await settled()

      await compiler.stopCompile()
      expect(compiling).to.equal(true)
      await compiler.compile()
      expect(compileCalls()).to.equal(1)

      answer({ status: 'terminated', outputFiles: [] })
      await finished
      expect(compiling).to.equal(false)
      expect(setData).to.have.been.calledOnce
    })

    it('sends the same compile ID on both URLs and keeps the old request body', async function () {
      fetchMock.post(STOP, 200)
      const finished = compiler.compile()
      await settled()
      await compiler.stopCompile()

      const [compile] = fetchMock.callHistory.calls(COMPILE)
      const [stop] = fetchMock.callHistory.calls(STOP)
      const compileId = new URL(compile.url, location.href).searchParams.get(
        'compileId'
      )
      expect(compileId).to.match(/^[0-9a-f-]{36}$/)
      expect(
        new URL(stop.url, location.href).searchParams.get('compileId')
      ).to.equal(compileId)
      expect(JSON.parse(compile.options.body as string)).not.to.have.property(
        'compileId'
      )

      answer({ status: 'terminated', outputFiles: [] })
      await finished
    })

    it('aborts the compile request immediately if the stop cannot find it', async function () {
      fetchMock.post(STOP, 404)
      const finished = compiler.compile()
      await settled()

      await compiler.stopCompile()
      await settled()

      expect(compiling).to.equal(false)
      expect(setError).to.have.been.calledOnceWith('terminated')
      expect(clock.countTimers()).to.equal(0)
      await finished
    })

    for (const [name, response] of [
      ['the stopped compile never answers', 200],
      ['the stop fails and the compile never answers', 500],
    ] as const) {
      it(`frees the button when ${name}`, async function () {
        fetchMock.post(STOP, response)
        const finished = compiler.compile()
        await settled()

        await compiler.stopCompile()
        expect(compiling).to.equal(true)
        clock.tick(30_000)
        await finished
        expect(compiling).to.equal(false)
        expect(setError).to.have.been.calledWith('terminated')

        compiler.compile()
        await settled()
        expect(compileCalls()).to.equal(2)
      })
    }

    it('clears the stop timer when the compile finishes and does not double-schedule', async function () {
      fetchMock.post(STOP, 200)
      const finished = compiler.compile()
      await settled()

      await compiler.stopCompile()
      await compiler.stopCompile()
      expect(clock.countTimers()).to.equal(1)
      expect(fetchMock.callHistory.calls(STOP)).to.have.length(1)

      answer({ status: 'terminated', outputFiles: [] })
      await finished
      expect(clock.countTimers()).to.equal(0)
    })

    it('ignores the failed stop response after another compile starts', async function () {
      fetchMock.removeRoutes()
      fetchMock.post(
        COMPILE,
        () =>
          new Promise<object>(resolve => {
            answer = resolve
          })
      )
      fetchMock.post(/\/compile\/queue\/promote/, 200)
      let answerStop!: (status: number) => void
      fetchMock.post(
        STOP,
        new Promise<number>(resolve => {
          answerStop = resolve
        })
      )
      const first = compiler.compile()
      await settled()
      const stop = compiler.stopCompile()
      answer({ status: 'terminated', outputFiles: [] })
      await first

      const second = compiler.compile()
      await settled()
      setError.resetHistory()
      answerStop(500)
      await stop

      expect(compileCalls()).to.equal(2)
      expect(compiling).to.equal(true)
      expect(setError).not.to.have.been.called
      answer({ status: 'terminated', outputFiles: [] })
      await second
    })

    it('frees the button when the connection of the compile is lost', async function () {
      fetchMock.removeRoutes()
      fetchMock.post(STOP, 200)
      fetchMock.post(COMPILE, { throws: new TypeError('Failed to fetch') })
      await compiler.compile()
      expect(compiling).to.equal(false)
      expect(setError).to.have.been.calledWith('error')
    })

    it('does not start a compile that was stopped while an edit was being saved', async function () {
      fetchMock.post(STOP, 200)
      // as OpenDocuments does: ends when the edit is saved, or on abort
      awaitBufferedOps.callsFake(
        (signal: AbortSignal) =>
          new Promise<void>(resolve =>
            signal.addEventListener('abort', () => resolve())
          )
      )
      const finished = compiler.compile()
      await compiler.stopCompile()
      await finished
      expect(compiling).to.equal(false)
      expect(compileCalls()).to.equal(0)
      expect(fetchMock.callHistory.calls(STOP)).to.have.length(0)
    })
  })

  describe('when the site is restarting', function () {
    for (const status of [502, 503, 504]) {
      it(`keeps the previous compile result on HTTP ${status}`, async function () {
        fetchMock.post(COMPILE, { status })
        await compiler.compile()
        expect(compiling).to.equal(false)
        expect(cleanupCompileResult).not.to.have.been.called
        expect(setError).to.have.been.calledOnceWith('clsi-unavailable')
      })
    }

    it('still clears the previous compile result on HTTP 500', async function () {
      fetchMock.post(COMPILE, { status: 500 })
      await compiler.compile()
      expect(compiling).to.equal(false)
      expect(cleanupCompileResult).to.have.been.calledOnce
      expect(setError).to.have.been.calledOnceWith('error')
    })
  })
})
