import { expect } from 'chai'
import sinon from 'sinon'
import {
  isBackupOwnerSettled,
  resetBackupOwner,
  settleBackupOwner,
} from '@/features/ide-react/editor/offline-backup-owner'

const PREFIX = 'doc.offline-backup.'
const TAB_KEY = 'doc.offline-backup-tab'
const BACKUP = `${PREFIX}user.project.doc`

// The part of the Web Locks API that the editor uses, for several pages.
class Locks {
  private held = new Set<string>()
  private waiting: { name: string; grant: () => void }[] = []

  request(
    name: string,
    { signal }: { signal: AbortSignal },
    use: () => Promise<void>
  ) {
    return new Promise((resolve, reject) => {
      const grant = () => {
        this.held.add(name)
        resolve(use())
      }
      if (!this.held.has(name)) return grant()
      const entry = { name, grant }
      this.waiting.push(entry)
      signal.addEventListener('abort', () => {
        this.waiting = this.waiting.filter(other => other !== entry)
        reject(new Error('aborted'))
      })
    })
  }

  closePage(name: string) {
    this.held.delete(name)
    const next = this.waiting.find(entry => entry.name === name)
    this.waiting = this.waiting.filter(entry => entry !== next)
    next?.grant()
  }
}

describe('owner of the offline backups', function () {
  let clock: sinon.SinonFakeTimers
  let locks: Locks

  beforeEach(function () {
    window.sessionStorage.clear()
    resetBackupOwner()
    clock = sinon.useFakeTimers()
    locks = new Locks()
  })

  afterEach(function () {
    clock.restore()
    resetBackupOwner()
    window.sessionStorage.clear()
  })

  const later = async (ms: number) => {
    clock.tick(ms)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const openPage = () => {
    resetBackupOwner()
    return settleBackupOwner(PREFIX, locks as unknown as LockManager)
  }
  const lockName = () =>
    `${TAB_KEY}.${JSON.parse(window.sessionStorage.getItem(TAB_KEY)!)}`

  it('keeps a backup from before tabs had names', async function () {
    window.sessionStorage.setItem(BACKUP, '"text"')
    await openPage()
    expect(window.sessionStorage.getItem(BACKUP)).to.equal('"text"')
  })

  it('keeps the backup when the same tab is opened again', async function () {
    await openPage()
    const tab = lockName()
    window.sessionStorage.setItem(BACKUP, '"text"')
    locks.closePage(tab)
    await openPage()
    expect(window.sessionStorage.getItem(BACKUP)).to.equal('"text"')
    expect(lockName()).to.equal(tab)
  })

  it('waits for the page that is being reloaded', async function () {
    await openPage()
    window.sessionStorage.setItem(BACKUP, '"text"')
    const reloaded = openPage()
    await later(500)
    expect(isBackupOwnerSettled()).to.equal(false)
    locks.closePage(lockName())
    await reloaded
    expect(window.sessionStorage.getItem(BACKUP)).to.equal('"text"')
  })

  it('removes the copies in a duplicated tab and gives it its own name', async function () {
    await openPage()
    const first = lockName()
    window.sessionStorage.setItem(BACKUP, '"text"')
    window.sessionStorage.setItem('other', '"kept"')

    const copy = openPage()
    window.sessionStorage.setItem(`${PREFIX}own`, '"typed in the copy"')
    await later(3000)
    await copy
    expect(window.sessionStorage.getItem(BACKUP)).to.equal(null)
    expect(window.sessionStorage.getItem(`${PREFIX}own`)).to.be.a('string')
    expect(window.sessionStorage.getItem('other')).to.equal('"kept"')
    expect(lockName()).to.not.equal(first)
  })

  it('keeps the backup when the browser refuses locks', async function () {
    window.sessionStorage.setItem(TAB_KEY, '"tab"')
    window.sessionStorage.setItem(BACKUP, '"text"')
    resetBackupOwner()
    await settleBackupOwner(PREFIX, {
      request: () => Promise.reject(new Error('refused')),
    } as unknown as LockManager)
    expect(window.sessionStorage.getItem(BACKUP)).to.equal('"text"')
  })
})
