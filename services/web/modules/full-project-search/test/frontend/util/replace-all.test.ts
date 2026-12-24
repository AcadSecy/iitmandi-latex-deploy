import { expect } from 'chai'
import { SearchQuery } from '@codemirror/search'
import {
  replaceAll,
  ReplaceableDoc,
} from '../../../frontend/js/util/replace-all'
import { ShareJsTextOp } from '../../../frontend/js/util/replace'
import { createFileFilter } from '../../../frontend/js/util/file-filter'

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
      getCurrentDocId: () => 'doc-a',
      isDocOpen: () => false,
      isCurrentInstance: () => true,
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

  it('leaves alone the files the "Files to search" filter does not keep', async function () {
    const docs: Record<string, FakeDoc> = {
      main: new FakeDoc('colour'),
      chapter: new FakeDoc('colour'),
      refs: new FakeDoc('colour'),
    }
    const progress: [number, number][] = []

    const result = await replaceAll({
      targets: [
        { path: 'main.tex', docId: 'main' },
        { path: 'chapters/a.tex', docId: 'chapter' },
        { path: 'refs.bib', docId: 'refs' },
      ],
      fileFilter: createFileFilter('chapters/**'),
      query,
      replace: 'color',
      getCurrentDocId: () => null,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: () => null,
      getDocument: docId => docs[docId],
      trackChangesUserId: null,
      pollMs: 1,
      onProgress: (done, total) => progress.push([done, total]),
    })

    expect(docs.main.content).to.equal('colour')
    expect(docs.main.joined).to.equal(false)
    expect(docs.refs.content).to.equal('colour')
    expect(docs.refs.joined).to.equal(false)
    expect(docs.chapter.content).to.equal('color')
    expect(result).to.deep.equal({
      replacedMatches: 1,
      replacedFiles: 1,
      failedPaths: [],
    })
    expect(progress).to.deep.equal([[1, 1]])
  })

  it('tracks the replacements when asked', async function () {
    const doc = new FakeDoc('colour')
    await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      getCurrentDocId: () => null,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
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
      getCurrentDocId: () => 'open',
      isDocOpen: () => false,
      isCurrentInstance: () => true,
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
      getCurrentDocId: () => null,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
    })
    expect(doc.content).to.equal('color')
    expect(doc.left).to.equal(false)
  })

  it('leaves a file that would get too many suggested changes, and goes on', async function () {
    const docs: Record<string, FakeDoc> = {
      'doc-a': new FakeDoc('colour '.repeat(1500)),
      'doc-b': new FakeDoc('colour'),
    }
    const run = (trackChangesUserId: string | null) =>
      replaceAll({
        targets: [
          { path: 'a.tex', docId: 'doc-a' },
          { path: 'b.tex', docId: 'doc-b' },
        ],
        query,
        replace: 'color',
        getCurrentDocId: () => null,
        isDocOpen: () => false,
        isCurrentInstance: () => true,
        replaceInCurrentDoc: () => null,
        getDocument: docId => docs[docId],
        trackChangesUserId,
        pollMs: 1,
      })

    const suggesting = await run('user-1')
    expect(suggesting.failedPaths).to.deep.equal(['a.tex'])
    expect(docs['doc-a'].submitted).to.have.length(0)
    expect(docs['doc-b'].content).to.equal('color')

    const editing = await run(null)
    expect(editing.failedPaths).to.deep.equal([])
    expect(docs['doc-a'].content).to.equal('color '.repeat(1500))
  })

  it('skips a file the editor has open already, without touching it', async function () {
    const doc = new FakeDoc('colour')
    let fetched = false
    const result = await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      getCurrentDocId: () => null,
      isDocOpen: () => true,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: () => null,
      getDocument: () => {
        fetched = true
        return doc
      },
      trackChangesUserId: null,
      pollMs: 1,
    })
    expect(fetched).to.equal(false)
    expect(result.failedPaths).to.deep.equal(['a.tex'])
  })

  it('sends nothing when the editor takes the file over during the join', async function () {
    const doc = new FakeDoc('colour')
    let current: string | null = null
    doc.join = callback => {
      setTimeout(() => {
        // the user opens the file while it is being joined
        current = 'doc-a'
        callback()
      })
    }
    const result = await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      getCurrentDocId: () => current,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
    })
    expect(doc.submitted).to.have.length(0)
    expect(doc.left).to.equal(false)
    expect(result.failedPaths).to.deep.equal(['a.tex'])
  })

  it('reads the open file afresh for each file', async function () {
    const docs: Record<string, FakeDoc> = { 'doc-b': new FakeDoc('colour') }
    let current = 'doc-a'
    const editorCalls: string[] = []
    await replaceAll({
      targets: [
        { path: 'a.tex', docId: 'doc-a' },
        { path: 'b.tex', docId: 'doc-b' },
      ],
      query,
      replace: 'color',
      getCurrentDocId: () => current,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: docId => {
        editorCalls.push(docId)
        current = 'doc-b'
        return 1
      },
      getDocument: docId => docs[docId],
      trackChangesUserId: null,
      pollMs: 1,
    })
    // b.tex became the open file, so it went through the editor too
    expect(editorCalls).to.deep.equal(['doc-a', 'doc-b'])
    expect(docs['doc-b'].submitted).to.have.length(0)
  })

  it('does not leave an instance that was handed to someone else', async function () {
    const doc = new FakeDoc('colour')
    let ours = true
    const flush = doc.flush.bind(doc)
    doc.flush = () => {
      ours = false
      flush()
    }
    await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      getCurrentDocId: () => null,
      isDocOpen: () => false,
      isCurrentInstance: () => ours,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
    })
    expect(doc.content).to.equal('color')
    expect(doc.left).to.equal(false)
  })

  it('refuses a replacement that makes a file too long for the server', async function () {
    const doc = new FakeDoc('colour')
    const result = await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'a much longer colour',
      getCurrentDocId: () => null,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
      maxDocLength: 10,
    })
    expect(doc.submitted).to.have.length(0)
    expect(result.failedPaths).to.deep.equal(['a.tex'])
  })

  it('gives up on a file whose changes are never acknowledged', async function () {
    const doc = new FakeDoc('colour')
    doc.flush = () => {}
    const result = await replaceAll({
      targets: [{ path: 'a.tex', docId: 'doc-a' }],
      query,
      replace: 'color',
      getCurrentDocId: () => null,
      isDocOpen: () => false,
      isCurrentInstance: () => true,
      replaceInCurrentDoc: () => null,
      getDocument: () => doc,
      trackChangesUserId: null,
      pollMs: 1,
      timeoutMs: 30,
    })
    expect(result.failedPaths).to.deep.equal(['a.tex'])
  })
})
