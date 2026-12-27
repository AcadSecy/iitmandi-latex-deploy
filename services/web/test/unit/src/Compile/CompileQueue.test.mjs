import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CompileQueue,
  CompileQueueError,
} from '../../../../app/src/Features/Compile/CompileQueue.mjs'

// Collects the order in which queued requests are given a slot.
function track(queue, request, started) {
  const promise = queue.acquire(request).then(release => {
    started.push(`${request.userKey}/${request.projectId}`)
    return release
  })
  promise.catch(() => {})
  return promise
}

// Returns the reason a promise rejects with. (The unit test bootstrap loads
// chai-as-promised, which replaces vitest's `expect(promise).rejects`.)
async function rejectionOf(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected the promise to reject')
}

async function flush() {
  await new Promise(resolve => setImmediate(resolve))
}

describe('CompileQueue', function () {
  let started

  beforeEach(function () {
    started = []
  })

  afterEach(function () {
    vi.useRealTimers()
  })

  it('lets every compile through when disabled', async function () {
    const queue = new CompileQueue({ slots: 0 })
    expect(queue.enabled).toBe(false)
    for (let i = 0; i < 5; i++) {
      track(queue, { userKey: `u${i}`, projectId: 'p' }, started)
    }
    await flush()
    expect(started).toHaveLength(5)
  })

  it('runs at most `slots` compiles and starts the next when one is released', async function () {
    const queue = new CompileQueue({ slots: 2 })
    const a = track(queue, { userKey: 'a', projectId: 'p1' }, started)
    track(queue, { userKey: 'b', projectId: 'p2' }, started)
    track(queue, { userKey: 'c', projectId: 'p3' }, started)
    await flush()
    expect(started).toEqual(['a/p1', 'b/p2'])
    expect(queue.getStatus('p3', 'c')).toMatchObject({
      state: 'waiting',
      position: 1,
      running: 2,
      waiting: 1,
    })

    const releaseA = await a
    releaseA()
    await flush()
    expect(started).toEqual(['a/p1', 'b/p2', 'c/p3'])
    expect(queue.getStatus('p3', 'c').state).toBe('running')
  })

  it('ignores a second release call', async function () {
    const queue = new CompileQueue({ slots: 1 })
    const a = track(queue, { userKey: 'a', projectId: 'p1' }, started)
    track(queue, { userKey: 'b', projectId: 'p2' }, started)
    track(queue, { userKey: 'c', projectId: 'p3' }, started)
    const releaseA = await a
    releaseA()
    releaseA()
    await flush()
    expect(started).toEqual(['a/p1', 'b/p2'])
  })

  it('waits for the shared compiler even when there is a free slot', async function () {
    const queue = new CompileQueue({ slots: 2 })
    const first = await queue.acquire({
      userKey: 'a',
      projectId: 'shared',
      sharedProject: true,
    })
    track(
      queue,
      { userKey: 'b', projectId: 'shared', sharedProject: true },
      started
    )
    track(queue, { userKey: 'c', projectId: 'other' }, started)
    await flush()
    expect(started).toEqual(['c/other'])
    expect(queue.getStatus('shared', 'b').state).toBe('waiting')

    first()
    await flush()
    expect(started).toEqual(['c/other', 'b/shared'])
  })

  it('runs one compile per user and keeps their place in line', async function () {
    const queue = new CompileQueue({ slots: 2 })
    const a1 = track(queue, { userKey: 'a', projectId: 'p1' }, started)
    track(queue, { userKey: 'a', projectId: 'p2' }, started)
    track(queue, { userKey: 'b', projectId: 'p3' }, started)
    await flush()
    // b skips past a's second compile because a is already compiling
    expect(started).toEqual(['a/p1', 'b/p3'])
    expect(queue.getStatus('p2', 'a')).toMatchObject({
      state: 'waiting',
      position: 1,
    })

    const releaseA1 = await a1
    releaseA1()
    await flush()
    expect(started).toEqual(['a/p1', 'b/p3', 'a/p2'])
  })

  it('says when a compile waits only for another project of the same user', async function () {
    const queue = new CompileQueue({ slots: 2 })
    const a1 = track(queue, { userKey: 'a', projectId: 'p1' }, started)
    track(queue, { userKey: 'a', projectId: 'p2' }, started)
    await flush()
    // the second slot is free, but a is already compiling
    expect(queue.getStatus('p2', 'a')).toMatchObject({
      state: 'waiting',
      position: 1,
      waitingForOwnProject: true,
      running: 1,
    })
    expect(queue.getStatus('p1', 'a').waitingForOwnProject).toBe(false)

    const releaseA1 = await a1
    releaseA1()
    await flush()
    expect(queue.getStatus('p2', 'a')).toMatchObject({
      state: 'running',
      waitingForOwnProject: false,
    })
  })

  it('gives only the position when a compile waits for other people', async function () {
    const queue = new CompileQueue({ slots: 1 })
    track(queue, { userKey: 'a', projectId: 'p1' }, started)
    track(queue, { userKey: 'b', projectId: 'p2' }, started)
    track(queue, { userKey: 'a', projectId: 'p3' }, started)
    await flush()
    expect(queue.getStatus('p2', 'b')).toMatchObject({
      state: 'waiting',
      position: 1,
      waitingForOwnProject: false,
    })
    // a is compiling too, but b gets the slot first
    expect(queue.getStatus('p3', 'a')).toMatchObject({
      state: 'waiting',
      position: 2,
      waitingForOwnProject: false,
    })
  })

  it('does not call a second compile of the same project another project', async function () {
    const queue = new CompileQueue({ slots: 2 })
    track(queue, { userKey: 'a', projectId: 'p1' }, started)
    track(queue, { userKey: 'a', projectId: 'p1' }, started)
    await flush()
    expect(queue.getStatus('p1', 'a')).toMatchObject({
      state: 'waiting',
      position: 1,
      waitingForOwnProject: false,
    })
  })

  it('serves requested compiles before auto-compiles', async function () {
    const queue = new CompileQueue({ slots: 1 })
    const first = track(queue, { userKey: 'x', projectId: 'p0' }, started)
    track(
      queue,
      { userKey: 'auto', projectId: 'p1', isAutoCompile: true },
      started
    )
    track(queue, { userKey: 'manual', projectId: 'p2' }, started)
    await flush()
    expect(queue.getStatus('p2', 'manual').position).toBe(1)
    expect(queue.getStatus('p1', 'auto')).toMatchObject({
      position: 2,
      isAutoCompile: true,
    })

    const release = await first
    release()
    await flush()
    expect(started).toEqual(['x/p0', 'manual/p2'])
  })

  it('promotes a waiting auto-compile without losing its arrival time', async function () {
    const queue = new CompileQueue({ slots: 1 })
    const first = track(queue, { userKey: 'x', projectId: 'p0' }, started)
    track(
      queue,
      { userKey: 'auto', projectId: 'p1', isAutoCompile: true },
      started
    )
    track(queue, { userKey: 'manual', projectId: 'p2' }, started)
    await flush()

    expect(queue.promote('p1', 'auto')).toBe(true)
    expect(queue.promote('p1', 'auto')).toBe(false)
    expect(queue.getStatus('p1', 'auto')).toMatchObject({
      position: 1,
      isAutoCompile: false,
    })

    const release = await first
    release()
    await flush()
    expect(started).toEqual(['x/p0', 'auto/p1'])
  })

  it('rejects a cancelled request and leaves running compiles alone', async function () {
    const queue = new CompileQueue({ slots: 1 })
    track(queue, { userKey: 'a', projectId: 'p1' }, started)
    const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
    await flush()

    expect(queue.cancel('p1', 'a')).toBe(false)
    expect(queue.cancel('p2', 'b')).toBe(true)
    const error = await rejectionOf(b)
    expect(error).toBeInstanceOf(CompileQueueError)
    expect(error.reason).toBe('cancelled')
    expect(queue.getStatus('p2', 'b').state).toBe('idle')
    expect(queue.getStatus('p1', 'a').state).toBe('running')
  })

  it('rejects a request whose signal aborts while waiting', async function () {
    const queue = new CompileQueue({ slots: 1 })
    track(queue, { userKey: 'a', projectId: 'p1' }, started)
    const controller = new AbortController()
    const b = track(
      queue,
      { userKey: 'b', projectId: 'p2', signal: controller.signal },
      started
    )
    await flush()
    controller.abort()
    const error = await rejectionOf(b)
    expect(error).toBeInstanceOf(CompileQueueError)
    expect(error.reason).toBe('aborted')
    expect(queue.getStatus('p2', 'b').state).toBe('idle')
  })

  it('rejects an already-aborted signal without queueing', async function () {
    const queue = new CompileQueue({ slots: 1 })
    const controller = new AbortController()
    controller.abort()
    const error = await rejectionOf(
      queue.acquire({
        userKey: 'a',
        projectId: 'p1',
        signal: controller.signal,
      })
    )
    expect(error.reason).toBe('aborted')
    expect(queue.getStatus('p1', 'a').waiting).toBe(0)
  })

  it('gives up after the maximum wait', async function () {
    vi.useFakeTimers()
    const queue = new CompileQueue({ slots: 1, maxWaitMs: 1000 })
    track(queue, { userKey: 'a', projectId: 'p1' }, started)
    const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
    vi.advanceTimersByTime(1000)
    expect((await rejectionOf(b)).reason).toBe('timeout')
    expect(queue.getStatus('p2', 'b').state).toBe('idle')
  })

  it('does not time out once a request has started', async function () {
    vi.useFakeTimers()
    const queue = new CompileQueue({ slots: 1, maxWaitMs: 1000 })
    const a = queue.acquire({ userKey: 'a', projectId: 'p1' })
    vi.advanceTimersByTime(5000)
    const release = await a
    expect(queue.getStatus('p1', 'a').state).toBe('running')
    release()
    expect(queue.getStatus('p1', 'a').state).toBe('idle')
  })

  describe('taking turns', function () {
    function pauseHandlers(budgetMs = 60_000) {
      return {
        budgetMs,
        suspend: vi.fn().mockResolvedValue(),
        resume: vi.fn().mockResolvedValue(),
      }
    }

    it('pauses a compile after its turn while someone waits, and resumes it later', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      const releaseA = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers()
      queue.allowPausing('p1', 'a', handlers)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)

      await vi.advanceTimersByTimeAsync(999)
      expect(handlers.suspend).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(handlers.suspend).toHaveBeenCalledOnce()
      expect(started).toEqual(['b/p2'])
      expect(queue.getStatus('p1', 'a')).toMatchObject({
        state: 'waiting',
        paused: true,
        position: 1,
      })
      expect(queue.hasPaused('p1', 'a')).toBe(true)

      const releaseB = await b
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      expect(handlers.resume).toHaveBeenCalledOnce()
      expect(queue.getStatus('p1', 'a').state).toBe('running')

      expect(queue.hasPaused('p1', 'a')).toBe(false)
      releaseA()
      expect(queue.getStatus('p1', 'a').state).toBe('idle')
    })

    it('still pauses a compile when its turn timer fires early', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers()
      queue.allowPausing('p1', 'a', handlers)
      track(queue, { userKey: 'b', projectId: 'p2' }, started)

      // the clock lags the timer by a millisecond, as real timers can
      vi.setSystemTime(Date.now() - 1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(handlers.suspend).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(handlers.suspend).toHaveBeenCalledOnce()
      expect(started).toEqual(['b/p2'])
    })

    it('lets a compile run on while nobody waits', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers()
      queue.allowPausing('p1', 'a', handlers)
      await vi.advanceTimersByTimeAsync(5000)
      expect(handlers.suspend).not.toHaveBeenCalled()

      // someone arrives after the turn is over
      track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(0)
      expect(handlers.suspend).toHaveBeenCalledOnce()
      expect(started).toEqual(['b/p2'])
    })

    it('never pauses compiles when turns are off', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers()
      queue.allowPausing('p1', 'a', handlers)
      track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(handlers.suspend).not.toHaveBeenCalled()
      expect(queue.getStatus('p2', 'b').state).toBe('waiting')
    })

    it('lets a compile run on when it cannot be paused', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers()
      handlers.suspend.mockRejectedValue(new Error('not running'))
      queue.allowPausing('p1', 'a', handlers)
      track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(5000)
      expect(handlers.suspend).toHaveBeenCalledOnce()
      expect(queue.getStatus('p1', 'a').state).toBe('running')
      expect(started).toEqual([])
    })

    it('tries the pause again when the compile was still starting', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers()
      handlers.suspend.mockRejectedValueOnce({ response: { status: 404 } })
      queue.allowPausing('p1', 'a', handlers)
      track(queue, { userKey: 'b', projectId: 'p2' }, started)

      await vi.advanceTimersByTimeAsync(1000)
      expect(queue.getStatus('p1', 'a').state).toBe('running')
      await vi.advanceTimersByTimeAsync(1000)
      expect(handlers.suspend).toHaveBeenCalledTimes(2)
      expect(queue.getStatus('p1', 'a').paused).toBe(true)
      expect(queue.getStatus('p2', 'b').state).toBe('running')
    })

    it('does not pause a compile that could then miss its deadline', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({
        slots: 1,
        turnMs: 1000,
        maxRequestMs: 4000,
      })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers(3000)
      queue.allowPausing('p1', 'a', handlers)
      track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(3000)
      expect(handlers.suspend).not.toHaveBeenCalled()
    })

    it('resumes a paused compile first when it would otherwise miss its deadline', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({
        slots: 1,
        turnMs: 1000,
        maxRequestMs: 10_000,
      })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlers = pauseHandlers(3000)
      queue.allowPausing('p1', 'a', handlers)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)

      await vi.advanceTimersByTimeAsync(1000)
      expect(handlers.suspend).toHaveBeenCalledOnce()
      expect(queue.getStatus('p1', 'a').position).toBe(2)

      // a needs 2 s more and the request ends at 10 s: from 7 s it goes first
      await vi.advanceTimersByTimeAsync(6000)
      expect(queue.getStatus('p1', 'a').position).toBe(1)
      const releaseB = await b
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      expect(handlers.resume).toHaveBeenCalledOnce()
      expect(started).toEqual(['b/p2'])
    })

    it('pauses at most maxPaused compiles', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000, maxPaused: 1 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      await queue.acquire({ userKey: 'b', projectId: 'p2' })
      const handlersA = pauseHandlers()
      const handlersB = pauseHandlers()
      queue.allowPausing('p1', 'a', handlersA)
      queue.allowPausing('p2', 'b', handlersB)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)
      track(queue, { userKey: 'd', projectId: 'p4' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      expect(
        handlersA.suspend.mock.calls.length +
          handlersB.suspend.mock.calls.length
      ).toBe(1)
      expect(started).toEqual(['c/p3'])
    })

    it('keeps a paused compile when its user cancels other requests', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      queue.allowPausing('p1', 'a', pauseHandlers())
      track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      expect(queue.getStatus('p1', 'a').paused).toBe(true)

      expect(queue.cancel('p1', 'a')).toBe(false)
      expect(queue.hasPaused('p1', 'a')).toBe(true)
    })

    it('does not start a second compile of a user whose compile is paused', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const releaseB = await queue.acquire({ userKey: 'b', projectId: 'p2' })
      queue.allowPausing('p1', 'a', pauseHandlers())
      track(queue, { userKey: 'a', projectId: 'p3' }, started)
      track(queue, { userKey: 'c', projectId: 'p4' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      expect(started).toEqual(['c/p4'])
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      // the free slot resumes the paused compile, not the second request
      expect(queue.getStatus('p1', 'a').state).toBe('running')
      expect(queue.getStatus('p3', 'a').state).toBe('waiting')
    })

    it('counts one waiting user once when pausing compiles for waiting requests', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000, maxPaused: 2 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      await queue.acquire({ userKey: 'b', projectId: 'p2' })
      const handlersA = pauseHandlers()
      const handlersB = pauseHandlers()
      queue.allowPausing('p1', 'a', handlersA)
      queue.allowPausing('p2', 'b', handlersB)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)
      track(queue, { userKey: 'c', projectId: 'p4' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      expect(
        handlersA.suspend.mock.calls.length +
          handlersB.suspend.mock.calls.length
      ).toBe(1)
      expect(queue.getSummary()).toMatchObject({ running: 2, paused: 1 })
    })

    it('dispatches another eligible pause when suspend rejects', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000, maxPaused: 1 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      await queue.acquire({ userKey: 'b', projectId: 'p2' })
      let rejectA
      const handlersA = {
        budgetMs: 60_000,
        suspend: vi.fn(
          () =>
            new Promise((_resolve, reject) => {
              rejectA = reject
            })
        ),
        resume: vi.fn().mockResolvedValue(),
      }
      const handlersB = pauseHandlers()
      queue.allowPausing('p1', 'a', handlersA)
      queue.allowPausing('p2', 'b', handlersB)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      expect(handlersA.suspend).toHaveBeenCalledOnce()
      expect(handlersB.suspend).not.toHaveBeenCalled()

      rejectA(new Error('not running'))
      await vi.advanceTimersByTimeAsync(0)
      expect(handlersB.suspend).toHaveBeenCalledOnce()
      expect(started).toEqual(['c/p3'])
    })

    it('waits for resume to finish before starting the next turn timer', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      const releaseA = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      let finishResume
      const handlersA = {
        budgetMs: 60_000,
        suspend: vi.fn().mockResolvedValue(),
        resume: vi.fn().mockImplementationOnce(
          () =>
            new Promise(resolve => {
              finishResume = resolve
            })
        ),
      }
      queue.allowPausing('p1', 'a', handlersA)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      const releaseB = await b
      track(queue, { userKey: 'c', projectId: 'p3' }, started)

      releaseB()
      await vi.advanceTimersByTimeAsync(1500)
      expect(handlersA.suspend).toHaveBeenCalledTimes(1)
      expect(queue.getStatus('p3', 'c').state).toBe('waiting')

      finishResume()
      await vi.advanceTimersByTimeAsync(999)
      expect(handlersA.suspend).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(handlersA.suspend).toHaveBeenCalledTimes(2)
      releaseA()
    })

    it('retries resume after a transient error and stops retrying on 404', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      const releaseA = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlersA = pauseHandlers()
      handlersA.resume
        .mockRejectedValueOnce(new Error('500'))
        .mockResolvedValueOnce()
      queue.allowPausing('p1', 'a', handlersA)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      const releaseB = await b
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      expect(handlersA.resume).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(1000)
      expect(handlersA.resume).toHaveBeenCalledTimes(2)
      releaseA()

      // 404 stops retrying immediately
      const releaseC = await queue.acquire({ userKey: 'c', projectId: 'p3' })
      const notFound = Object.assign(new Error('gone'), {
        response: { status: 404 },
      })
      const handlersC = pauseHandlers()
      handlersC.resume.mockRejectedValue(notFound)
      queue.allowPausing('p3', 'c', handlersC)
      const d = track(queue, { userKey: 'd', projectId: 'p4' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      const releaseD = await d
      releaseD()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(handlersC.resume).toHaveBeenCalledTimes(1)
      releaseC()
    })

    it('holds the same user back until an in-flight suspend settles after release', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000 })
      const releaseA1 = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const releaseB = await queue.acquire({ userKey: 'b', projectId: 'p2' })
      let finishSuspend
      queue.allowPausing('p1', 'a', {
        budgetMs: 60_000,
        suspend: vi.fn(
          () =>
            new Promise(resolve => {
              finishSuspend = resolve
            })
        ),
        resume: vi.fn().mockResolvedValue(),
      })
      track(queue, { userKey: 'a', projectId: 'p1' }, started)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)
      await vi.advanceTimersByTimeAsync(1000)

      // A1 finishes while its suspend request is still in flight
      releaseA1()
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      // another user gets a freed slot immediately, while A2 waits for suspend
      expect(started).toEqual(['c/p3'])
      expect(queue.getSummary().running).toBe(1)

      finishSuspend()
      await vi.advanceTimersByTimeAsync(0)
      expect(started).toEqual(['c/p3', 'a/p1'])
      expect(queue.getSummary().running).toBe(2)
    })

    it('reports waitingForOwnProject when another project of the same user is paused', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      await queue.acquire({
        userKey: 'a',
        projectId: 'p1',
        isAutoCompile: true,
      })
      queue.allowPausing('p1', 'a', pauseHandlers())
      track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      track(queue, { userKey: 'a', projectId: 'p3' }, started)
      await vi.advanceTimersByTimeAsync(0)
      expect(queue.getStatus('p3', 'a')).toMatchObject({
        state: 'waiting',
        position: 1,
        waitingForOwnProject: true,
      })
    })

    it('resumes a paused compile after a turn even if the replacement never enables pausing', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000, maxPaused: 2 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      await queue.acquire({ userKey: 'b', projectId: 'p2' })
      const handlersA = pauseHandlers()
      const handlersB = pauseHandlers()
      queue.allowPausing('p1', 'a', handlersA)
      queue.allowPausing('p2', 'b', handlersB)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)

      await vi.advanceTimersByTimeAsync(1000)
      expect(queue.hasPaused('p1', 'a')).toBe(true)
      expect(queue.getStatus('p2', 'b').state).toBe('running')

      // c never calls allowPausing, yet a's own timer lets b yield after a turn
      await vi.advanceTimersByTimeAsync(1000)
      expect(handlersB.suspend).toHaveBeenCalledOnce()
      expect(handlersA.resume).toHaveBeenCalledOnce()
      expect(queue.getStatus('p1', 'a').state).toBe('running')
    })

    it('does not shrink activeMs or stall a paused compile when the clock jumps backward', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({
        slots: 1,
        turnMs: 1000,
        maxRequestMs: 6500,
      })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlersA = pauseHandlers(3000)
      queue.allowPausing('p1', 'a', handlersA)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
      // At t=1000, jump the clock back past turnStartedAt so raw elapsed is -1000 ms
      const originalSuspend = handlersA.suspend
      handlersA.suspend = vi.fn(() => {
        vi.setSystemTime(Date.now() - 2000)
        return originalSuspend()
      })
      await vi.advanceTimersByTimeAsync(1000)
      expect(queue.hasPaused('p1', 'a')).toBe(true)
      // Restore clock before b finishes so a resumes with turnStartedAt=1000
      vi.setSystemTime(Date.now() + 2000)
      const releaseB = await b
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      const c = track(queue, { userKey: 'c', projectId: 'p3' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      // At t=2000 (turn 2 elapsed = 1000 ms); deadline = 6500, budget = 3000.
      // Clamped activeMs=0 -> urgentAt=3500 (>= 3000, pauses).
      // Negative activeMs=-1000 -> urgentAt=2500 (< 3000, would skip pausing).
      expect(handlersA.suspend).toHaveBeenCalledTimes(2)
      ;(await c)()
    })

    it('reports waitingForOwnProject and releases user fence when a settling suspend rejects', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000 })
      const releaseA1 = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const releaseB = await queue.acquire({ userKey: 'b', projectId: 'p2' })
      let rejectSuspend
      queue.allowPausing('p1', 'a', {
        budgetMs: 60_000,
        suspend: vi.fn(
          () =>
            new Promise((_resolve, reject) => {
              rejectSuspend = reject
            })
        ),
        resume: vi.fn().mockResolvedValue(),
      })
      track(queue, { userKey: 'c', projectId: 'p3' }, started)
      track(queue, { userKey: 'a', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(1000)

      releaseA1()
      releaseB()
      await vi.advanceTimersByTimeAsync(0)
      expect(queue.getStatus('p2', 'a')).toMatchObject({
        state: 'waiting',
        position: 1,
        waitingForOwnProject: true,
      })

      rejectSuspend(new Error('500'))
      await vi.advanceTimersByTimeAsync(0)
      expect(queue.getStatus('p2', 'a').state).toBe('running')
    })

    it('stops retrying resume after 3 retries, stops on NotFoundError, and cancels retry on release', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      const releaseA = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlersA = pauseHandlers()
      handlersA.resume.mockRejectedValue(new Error('500'))
      queue.allowPausing('p1', 'a', handlersA)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      ;(await b)()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(handlersA.resume).toHaveBeenCalledTimes(4)
      releaseA()

      const releaseC = await queue.acquire({ userKey: 'c', projectId: 'p3' })
      const nf = Object.assign(new Error('gone'), { name: 'NotFoundError' })
      const handlersC = pauseHandlers()
      handlersC.resume.mockRejectedValue(nf)
      queue.allowPausing('p3', 'c', handlersC)
      const d = track(queue, { userKey: 'd', projectId: 'p4' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      ;(await d)()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(handlersC.resume).toHaveBeenCalledTimes(1)
      releaseC()

      const releaseE = await queue.acquire({ userKey: 'e', projectId: 'p5' })
      const handlersE = pauseHandlers()
      handlersE.resume.mockRejectedValue(new Error('503'))
      queue.allowPausing('p5', 'e', handlersE)
      const f = track(queue, { userKey: 'f', projectId: 'p6' }, started)
      await vi.advanceTimersByTimeAsync(1000)
      ;(await f)()
      await vi.advanceTimersByTimeAsync(0)
      expect(handlersE.resume).toHaveBeenCalledTimes(1)
      releaseE()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(handlersE.resume).toHaveBeenCalledTimes(1)
    })

    it('handles empty, Hindi, and very long user and project identifiers', async function () {
      const queue = new CompileQueue({ slots: 1 })
      const longId = 'प'.repeat(10_000)
      const a = track(queue, { userKey: '', projectId: 'मेरा लेख' }, started)
      const b = track(
        queue,
        { userKey: 'उपयोगकर्ता-१', projectId: longId, isAutoCompile: true },
        started
      )
      await flush()
      expect(queue.getStatus(longId, 'उपयोगकर्ता-१')).toMatchObject({
        state: 'waiting',
        position: 1,
        isAutoCompile: true,
      })
      expect(queue.promote(longId, 'उपयोगकर्ता-१')).toBe(true)
      expect(queue.cancel(longId, 'उपयोगकर्ता-१')).toBe(true)
      expect((await rejectionOf(b)).reason).toBe('cancelled')
      ;(await a)()
      expect(queue.getSummary()).toMatchObject({
        running: 0,
        queued: 0,
        paused: 0,
      })
    })

    it('reschedules the paused wake-up timer if it fires slightly before turnMs', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 2, turnMs: 1000, maxPaused: 2 })
      await queue.acquire({ userKey: 'a', projectId: 'p1' })
      await queue.acquire({ userKey: 'b', projectId: 'p2' })
      const handlersA = pauseHandlers()
      const handlersB = pauseHandlers()
      queue.allowPausing('p1', 'a', handlersA)
      queue.allowPausing('p2', 'b', handlersB)
      track(queue, { userKey: 'c', projectId: 'p3' }, started)

      await vi.advanceTimersByTimeAsync(1000)
      expect(queue.hasPaused('p1', 'a')).toBe(true)

      // Shift wall clock back 10 ms so the first wake-up fires before turnMs
      // has elapsed; it must reschedule instead of stalling paused compile A.
      vi.setSystemTime(Date.now() - 10)
      await vi.advanceTimersByTimeAsync(1000)
      expect(handlersA.resume).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(10)
      expect(handlersB.suspend).toHaveBeenCalledOnce()
      expect(handlersA.resume).toHaveBeenCalledOnce()
      expect(queue.getStatus('p1', 'a').state).toBe('running')
    })

    it('yields within one turn after a backward clock jump while running', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 1, turnMs: 1000 })
      const releaseA = await queue.acquire({ userKey: 'a', projectId: 'p1' })
      const handlersA = pauseHandlers()
      queue.allowPausing('p1', 'a', handlersA)
      const b = track(queue, { userKey: 'b', projectId: 'p2' }, started)

      await vi.advanceTimersByTimeAsync(500)
      // Simulate NTP jumping the clock back 1 hour mid-turn.
      vi.setSystemTime(Date.now() - 3_600_000)
      await vi.advanceTimersByTimeAsync(500)
      expect(handlersA.suspend).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1000)
      expect(handlersA.suspend).toHaveBeenCalledOnce()
      const releaseB = await b
      releaseB()
      releaseA()
      expect(queue.getSummary()).toMatchObject({
        running: 0,
        queued: 0,
        paused: 0,
      })
    })

    it('keeps slot and per-user invariants across randomized operations and clock jumps', async function () {
      vi.useFakeTimers()
      const queue = new CompileQueue({ slots: 3, turnMs: 500, maxPaused: 3 })
      let seed = 1337
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }
      const users = ['', 'उपयोगकर्ता', 'u'.repeat(500), 'u1', 'u2']
      const projects = ['', 'मेरा लेख', 'p'.repeat(500), 'p1', 'p2', 'p3']
      const active = []
      const pending = []

      const checkInvariants = () => {
        const s = queue.getSummary()
        expect(s.running).toBeLessThanOrEqual(3)
        const activePerUser = new Map()
        for (const item of active) {
          activePerUser.set(
            item.userKey,
            (activePerUser.get(item.userKey) || 0) + 1
          )
        }
        for (const count of activePerUser.values()) {
          expect(count).toBeLessThanOrEqual(1)
        }
      }

      for (let step = 0; step < 60; step++) {
        const userKey = users[Math.floor(rand() * users.length)]
        const projectId = projects[Math.floor(rand() * projects.length)]
        const roll = rand()
        if (roll < 0.45) {
          const controller = new AbortController()
          const item = { userKey, projectId, controller, release: null }
          const p = queue
            .acquire({
              userKey,
              projectId,
              isAutoCompile: rand() < 0.5,
              signal: controller.signal,
            })
            .then(
              release => {
                item.release = release
                active.push(item)
                queue.allowPausing(projectId, userKey, {
                  budgetMs: 60_000,
                  suspend: () =>
                    rand() < 0.15
                      ? Promise.reject(new Error('500'))
                      : Promise.resolve(),
                  resume: () =>
                    rand() < 0.2
                      ? Promise.reject(new Error('503'))
                      : Promise.resolve(),
                })
              },
              () => {}
            )
          pending.push({ item, p })
        } else if (roll < 0.65 && active.length > 0) {
          const [item] = active.splice(Math.floor(rand() * active.length), 1)
          item.release()
          item.release()
        } else if (roll < 0.8) {
          queue.cancel(projectId, userKey)
        } else if (roll < 0.9 && pending.length > 0) {
          pending[Math.floor(rand() * pending.length)].item.controller.abort()
        } else {
          vi.setSystemTime(Date.now() + (rand() < 0.5 ? -50 : 50))
        }
        await vi.advanceTimersByTimeAsync(Math.floor(rand() * 700))
        checkInvariants()
      }

      while (active.length > 0) {
        active.pop().release()
        await vi.advanceTimersByTimeAsync(0)
      }
      await vi.advanceTimersByTimeAsync(10_000)
      for (const { item } of pending) {
        item.controller.abort()
      }
      await Promise.allSettled(pending.map(entry => entry.p))
      while (active.length > 0) {
        active.pop().release()
      }
      expect(queue.getSummary()).toMatchObject({
        running: 0,
        queued: 0,
        paused: 0,
      })
    })
  })
})
