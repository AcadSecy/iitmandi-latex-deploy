import { expect } from 'chai'
import sinon from 'sinon'
import {
  createCursorFollower,
  CursorFollower,
  decideFollowCursor,
  FOLLOW_CURSOR_DELAY_MS,
  FOLLOW_CURSOR_MIN_INTERVAL_MS,
  FollowCursorConditions,
  FollowCursorTarget,
} from '@/features/pdf-preview/util/follow-cursor'

const readyConditions = (): FollowCursorConditions => ({
  enabled: true,
  hasPdf: true,
  pdfVisible: true,
  canSync: true,
  logsOpen: false,
  compiling: false,
  syncInFlight: false,
})

const line = (
  row: number,
  docId: string | null = 'doc-1'
): FollowCursorTarget => ({
  docId,
  row,
})

describe('decideFollowCursor', function () {
  const decide = (
    overrides: Partial<FollowCursorConditions> = {},
    {
      target = line(7),
      lastTarget = null as FollowCursorTarget | null,
      lastSyncAt = null as number | null,
      now = 10000,
    } = {}
  ) =>
    decideFollowCursor({
      conditions: { ...readyConditions(), ...overrides },
      target,
      lastTarget,
      lastSyncAt,
      now,
    })

  it('follows a new line when everything is ready', function () {
    expect(decide()).to.deep.equal({ action: 'sync' })
  })

  it('does nothing when the switch is off', function () {
    expect(decide({ enabled: false })).to.deep.equal({ action: 'skip' })
  })

  it('does nothing when the line has not changed since the last follow', function () {
    expect(decide({}, { lastTarget: line(7) })).to.deep.equal({
      action: 'skip',
    })
  })

  it('follows the same line number in another file', function () {
    expect(
      decide({}, { target: line(7, 'doc-2'), lastTarget: line(7, 'doc-1') })
    ).to.deep.equal({ action: 'sync' })
  })

  it('does nothing when there is no PDF', function () {
    expect(decide({ hasPdf: false })).to.deep.equal({ action: 'skip' })
  })

  it('does nothing when the PDF pane is hidden', function () {
    expect(decide({ pdfVisible: false })).to.deep.equal({ action: 'skip' })
  })

  it('does nothing when the open file cannot be synced', function () {
    expect(decide({ canSync: false })).to.deep.equal({ action: 'skip' })
  })

  it('leaves the logs open', function () {
    expect(decide({ logsOpen: true })).to.deep.equal({ action: 'skip' })
  })

  it('waits while a compile is running', function () {
    expect(decide({ compiling: true })).to.include({ action: 'retry' })
  })

  it('waits while another SyncTeX request is running', function () {
    expect(decide({ syncInFlight: true })).to.include({ action: 'retry' })
  })

  it('waits for the rest of the minimum interval after the last follow', function () {
    expect(
      decide({}, { lastTarget: line(3), lastSyncAt: 10000, now: 10400 })
    ).to.deep.equal({
      action: 'retry',
      delay: FOLLOW_CURSOR_MIN_INTERVAL_MS - 400,
    })
    expect(
      decide(
        {},
        {
          lastTarget: line(3),
          lastSyncAt: 10000,
          now: 10000 + FOLLOW_CURSOR_MIN_INTERVAL_MS,
        }
      )
    ).to.deep.equal({ action: 'sync' })
  })
})

describe('createCursorFollower', function () {
  let clock: sinon.SinonFakeTimers
  let conditions: FollowCursorConditions
  let sync: sinon.SinonStub
  let follower: CursorFollower
  let syncTimes: number[]

  beforeEach(function () {
    clock = sinon.useFakeTimers({ now: 100000 })
    conditions = readyConditions()
    syncTimes = []
    sync = sinon.stub().callsFake(() => {
      syncTimes.push(Date.now())
    })
    follower = createCursorFollower({ getConditions: () => conditions, sync })
  })

  afterEach(function () {
    follower.stop()
    clock.restore()
  })

  it('sends nothing at all while the switch is off', function () {
    conditions.enabled = false
    for (let row = 0; row < 20; row++) {
      follower.cursorMoved(line(row))
      clock.tick(2000)
    }
    clock.tick(10000)
    expect(sync).not.to.have.been.called
    expect(clock.countTimers()).to.equal(0)
  })

  it('follows once the cursor has rested on a new line for the delay', function () {
    follower.cursorMoved(line(80))
    clock.tick(FOLLOW_CURSOR_DELAY_MS - 1)
    expect(sync).not.to.have.been.called
    clock.tick(1)
    expect(sync).to.have.been.calledOnce
  })

  it('sends at most one request while 30 characters are typed on one line', function () {
    // move to a new line, then type 30 characters on it at a typing pace
    follower.cursorMoved({ docId: 'doc-1', row: 41 })
    for (let column = 1; column <= 30; column++) {
      clock.tick(150)
      follower.cursorMoved({ docId: 'doc-1', row: 41 })
    }
    clock.tick(10000)
    expect(sync).to.have.been.calledOnce

    // typing more on the same line after it was followed sends nothing
    for (let column = 31; column <= 60; column++) {
      clock.tick(1200)
      follower.cursorMoved({ docId: 'doc-1', row: 41 })
    }
    clock.tick(10000)
    expect(sync).to.have.been.calledOnce
  })

  it('does not follow when the cursor only passes over a line', function () {
    for (let row = 0; row < 10; row++) {
      follower.cursorMoved(line(row))
      clock.tick(200)
    }
    expect(sync).not.to.have.been.called
    clock.tick(FOLLOW_CURSOR_DELAY_MS)
    expect(sync).to.have.been.calledOnce
  })

  it('never sends two requests within the minimum interval', function () {
    // a new line every 1.1 seconds for 30 seconds
    for (let row = 0; row < 28; row++) {
      follower.cursorMoved(line(row))
      clock.tick(1100)
    }
    clock.tick(10000)

    expect(syncTimes.length).to.be.greaterThan(1)
    for (let i = 1; i < syncTimes.length; i++) {
      expect(syncTimes[i] - syncTimes[i - 1]).to.be.at.least(
        FOLLOW_CURSOR_MIN_INTERVAL_MS
      )
    }
  })

  it('holds a follow while a compile runs and sends it afterwards', function () {
    conditions.compiling = true
    follower.cursorMoved(line(12))
    clock.tick(30000)
    expect(sync).not.to.have.been.called

    conditions.compiling = false
    clock.tick(2000)
    expect(sync).to.have.been.calledOnce
  })

  it('sends nothing when there is no PDF or the PDF pane is hidden', function () {
    conditions.hasPdf = false
    follower.cursorMoved(line(5))
    clock.tick(10000)

    conditions.hasPdf = true
    conditions.pdfVisible = false
    follower.cursorMoved(line(6))
    clock.tick(10000)

    expect(sync).not.to.have.been.called
  })

  it('drops a pending follow when stopped', function () {
    follower.cursorMoved(line(9))
    clock.tick(FOLLOW_CURSOR_DELAY_MS / 2)
    follower.stop()
    clock.tick(10000)
    expect(sync).not.to.have.been.called
  })

  it('keeps the minimum interval when the switch is turned off and on again', function () {
    follower.cursorMoved(line(1))
    clock.tick(FOLLOW_CURSOR_DELAY_MS)
    expect(sync).to.have.been.calledOnce

    follower.stop()
    follower.cursorMoved(line(1))
    clock.tick(FOLLOW_CURSOR_DELAY_MS)
    expect(sync).to.have.been.calledOnce
    clock.tick(FOLLOW_CURSOR_MIN_INTERVAL_MS)
    expect(sync).to.have.been.calledTwice
    expect(syncTimes[1] - syncTimes[0]).to.be.at.least(
      FOLLOW_CURSOR_MIN_INTERVAL_MS
    )
  })
})
