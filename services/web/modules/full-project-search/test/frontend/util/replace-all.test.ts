import { expect } from 'chai'
import { SearchQuery } from '@codemirror/search'
import {
  replaceAll,
  ReplaceableDoc,
} from '../../../frontend/js/util/replace-all'
import { ShareJsTextOp } from '../../../frontend/js/util/replace'

class FakeDoc implements ReplaceableDoc {
  content: string
  historyOT = false
  joinError?: Error
  failOnSubmit = false
  submitted: ShareJsTextOp[][] = []
  trackChangesUserId: string | null | undefined
  buffered = false
  joined = false
  left = false
  cm6?: unknown
  listeners: Record<string, ((...args: any[]) => void)[]> = {}

  constructor(content: string) {
    this.content = content
  }

  join(callback: (error?: Error) => void) {
    setTimeout(() => {
      this.joined = !this.joinError
      callback(this.joinError)
    })
  }

  isHistoryOT() {
    return this.historyOT
  }

  getSnapshot() {
    return this.content
  }

  setTrackChangesUserId(userId: string | null) {
    this.trackChangesUserId = userId
  }

  submitOp(...ops: ShareJsTextOp[]) {
    this.submitted.push(ops)
    for (const op of ops) {
      if ('d' in op) {
        this.content =
          this.content.slice(0, op.p) + this.content.slice(op.p + op.d.length)
      } else {
        this.content =
          this.content.slice(0, op.p) + op.i + this.content.slice(op.p)
      }
    }
    this.buffered = true
  }

  flush() {
    setTimeout(() => {
      if (this.failOnSubmit) {
        this.buffered = false
        for (const listener of this.listeners.error ?? []) {
          listener(new Error('otUpdateError'))
        }
      } else {
        this.buffered = false
      }
    }, 5)
  }

  hasBufferedOps() {
    return this.buffered
  }

  leaveAndCleanUpPromise() {
    this.left = true
    return Promise.resolve()
  }

  on(event: string, callback: (...args: any[]) => void) {
    ;(this.listeners[event] ??= []).push(callback)
  }

  off(event: string, callback: (...args: any[]) => void) {
    this.listeners[event] = (this.listeners[event] ?? []).filter(
      listener => listener !== callback
    )
  }
}

const query = new SearchQuery({ search: 'colour', literal: true })

describe('replaceAll', function () {
  it('changes the open file through the editor and the others in the background', async function () {
    const docs: Record<string, FakeDoc> = {
      'doc-b': new FakeDoc('one colour\ntwo colour'),
      'doc-c': new FakeDoc('colour'),
    }
    const editorCalls: string[] = []
    const progress: number[] = []

    const result = await replaceAll({
      targets: [
        { path: 'main.tex', docId: 'doc-a' },
        { path: 'b.tex', docId: 'doc-b' },
        { path: 'c.tex', docId: 'doc-c' },
      ],
      query,
      replace: 'color',
      currentDocId: 'doc-a',
      replaceInCurrentDoc: docId => {
        editorCalls.push(docId)
        return 4
      },
      getDocument: docId => docs[docId],
      trackChangesUserId: null,
      pollMs: 1,
      onProgress: done => progress.push(done),
    })

    expect(editorCalls).to.deep.equal(['doc-a'])
    expect(docs['doc-b'].content).to.equal('one color\ntwo color')
    expect(docs['doc-c'].content).to.equal('color')
    // one operation per file
    expect(docs['doc-b'].submitted).to.have.length(1)
    expect(docs['doc-b'].left).to.equal(true)
    expect(docs['doc-b'].trackChangesUserId).to.equal(null)
    expect(result).to.deep.equal({
      replacedMatches: 7,
      replacedFiles: 3,
      failedPaths: [],
    })
    expect(progress).to.deep.equal([1, 2, 3])
  })

  it('tracks the replacements when asked', async function () {
    const doc = new FakeDoc('colour')
    await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      currentDocId: null,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: 'user-1',
      pollMs: 1,
    })
    expect(doc.trackChangesUserId).to.equal('user-1')
  })

  it('reports the files it could not change and carries on', async function () {
    const historyDoc = new FakeDoc('colour')
    historyDoc.historyOT = true
    const brokenDoc = new FakeDoc('colour')
    brokenDoc.joinError = new Error('join failed')
    const rejectedDoc = new FakeDoc('colour')
    rejectedDoc.failOnSubmit = true
    const goodDoc = new FakeDoc('colour')
    const docs: Record<string, FakeDoc> = {
      history: historyDoc,
      broken: brokenDoc,
      rejected: rejectedDoc,
      good: goodDoc,
    }

    const result = await replaceAll({
      targets: [
        { path: 'open.tex', docId: 'open' },
        { path: 'history.tex', docId: 'history' },
        { path: 'broken.tex', docId: 'broken' },
        { path: 'rejected.tex', docId: 'rejected' },
        { path: 'missing.tex', docId: 'missing' },
        { path: 'good.tex', docId: 'good' },
      ],
      query,
      replace: 'color',
      currentDocId: 'open',
      // the editor did not answer
      replaceInCurrentDoc: () => null,
      getDocument: docId => docs[docId],
      trackChangesUserId: null,
      pollMs: 1,
    })

    expect(result.failedPaths).to.deep.equal([
      'open.tex',
      'history.tex',
      'broken.tex',
      'rejected.tex',
      'missing.tex',
    ])
    expect(historyDoc.submitted).to.have.length(0)
    expect(historyDoc.left).to.equal(true)
    expect(goodDoc.content).to.equal('color')
    expect(result.replacedFiles).to.equal(1)
  })

  it('does not leave a file the user opened in the editor meanwhile', async function () {
    const doc = new FakeDoc('colour')
    doc.cm6 = {}
    await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      currentDocId: null,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
    })
    expect(doc.content).to.equal('color')
    expect(doc.left).to.equal(false)
  })

  it('gives up on a file whose changes are never acknowledged', async function () {
    const doc = new FakeDoc('colour')
    doc.flush = () => {}
    const result = await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      currentDocId: null,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
      timeoutMs: 30,
    })
    expect(result.failedPaths).to.deep.equal(['a.tex'])
  })
})
