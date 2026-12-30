const { expect } = require('chai')
const RangesTracker = require('../..')

describe('RangesTracker', function () {
  describe('with duplicate change ids', function () {
    beforeEach(function () {
      this.comments = []
      this.changes = [
        { id: 'id1', op: { p: 1, i: 'hello' } },
        { id: 'id2', op: { p: 10, i: 'world' } },
        { id: 'id3', op: { p: 20, i: '!!!' } },
        { id: 'id1', op: { p: 30, d: 'duplicate' } },
      ]
      this.rangesTracker = new RangesTracker(this.changes, this.comments)
    })

    it('getChanges() returns all changes with the given ids', function () {
      expect(this.rangesTracker.getChanges(['id1', 'id2'])).to.deep.equal([
        this.changes[0],
        this.changes[1],
        this.changes[3],
      ])
    })

    it('removeChangeIds() removes all changes with the given ids', function () {
      this.rangesTracker.removeChangeIds(['id1', 'id2'])
      expect(this.rangesTracker.changes).to.deep.equal([this.changes[2]])
    })
  })

  describe('with duplicate tracked insert ids', function () {
    beforeEach(function () {
      this.comments = []
      this.changes = [
        { id: 'id1', op: { p: 10, i: 'one' } },
        { id: 'id1', op: { p: 20, i: 'two' } },
        { id: 'id1', op: { p: 30, d: 'three' } },
      ]
      this.rangesTracker = new RangesTracker(this.changes, this.comments)
    })

    it("deleting one tracked insert doesn't delete the others", function () {
      this.rangesTracker.applyOp({ p: 20, d: 'two' })
      expect(this.rangesTracker.changes).to.deep.equal([
        this.changes[0],
        this.changes[2],
      ])
    })
  })

  describe('with duplicate tracked delete ids', function () {
    beforeEach(function () {
      this.comments = []
      this.changes = [
        { id: 'id1', op: { p: 10, d: 'one' } },
        { id: 'id1', op: { p: 20, d: 'two' } },
        { id: 'id1', op: { p: 30, d: 'three' } },
      ]
      this.rangesTracker = new RangesTracker(this.changes, this.comments)
    })

    it('deleting over tracked deletes in tracked changes mode removes the tracked deletes covered', function () {
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp({
        p: 15,
        d: '567890123456789012345',
      })
      expect(this.rangesTracker.changes.map(c => c.op)).to.deep.equal([
        { p: 10, d: 'one' },
        { p: 15, d: '56789two0123456789three012345' },
      ])
    })

    it('a tracked delete between two tracked deletes joins them into a single tracked delete', function () {
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp({
        p: 20,
        d: '0123456789',
      })
      expect(this.rangesTracker.changes.map(c => c.op)).to.deep.equal([
        { p: 10, d: 'one' },
        { p: 20, d: 'two0123456789three' },
      ])
    })

    it("rejecting one tracked delete doesn't reject the others", function () {
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp({
        p: 20,
        i: 'two',
        u: true,
      })
      expect(this.rangesTracker.changes.map(c => c.op)).to.deep.equal([
        { p: 10, d: 'one' },
        { p: 33, d: 'three' },
      ])
    })

    it("rejecting all tracked deletes doesn't introduce tracked inserts", function () {
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp({
        p: 10,
        i: 'one',
        u: true,
      })
      this.rangesTracker.applyOp({
        p: 23,
        i: 'two',
        u: true,
      })
      this.rangesTracker.applyOp({
        p: 36,
        i: 'three',
        u: true,
      })
      expect(this.rangesTracker.changes.map(c => c.op)).to.deep.equal([])
    })
  })

  describe('with multiple tracked deletes at the same position', function () {
    beforeEach(function () {
      this.comments = []
      this.changes = [
        { id: 'id1', op: { p: 33, d: 'before' } },
        { id: 'id2', op: { p: 50, d: 'right before' } },
        { id: 'id3', op: { p: 50, d: 'this one' } },
        { id: 'id4', op: { p: 50, d: 'right after' } },
        { id: 'id5', op: { p: 75, d: 'long after' } },
      ]
      this.rangesTracker = new RangesTracker(this.changes, this.comments)
    })

    it('preserves the text order when rejecting changes', function () {
      this.rangesTracker.applyOp(
        { p: 50, i: 'this one', u: true },
        { user_id: 'user-id' }
      )
      expect(this.rangesTracker.changes).to.deep.equal([
        { id: 'id1', op: { p: 33, d: 'before' } },
        { id: 'id2', op: { p: 50, d: 'right before' } },
        { id: 'id4', op: { p: 58, d: 'right after' } },
        { id: 'id5', op: { p: 83, d: 'long after' } },
      ])
    })

    it('moves all tracked deletes after the insert if not rejecting changes', function () {
      this.rangesTracker.applyOp(
        { p: 50, i: 'some other text', u: true, orderedRejections: true },
        { user_id: 'user-id' }
      )
      expect(this.rangesTracker.changes).to.deep.equal([
        { id: 'id1', op: { p: 33, d: 'before' } },
        { id: 'id2', op: { p: 65, d: 'right before' } },
        { id: 'id3', op: { p: 65, d: 'this one' } },
        { id: 'id4', op: { p: 65, d: 'right after' } },
        { id: 'id5', op: { p: 90, d: 'long after' } },
      ])
    })
  })

  describe('with multiple tracked deletes at the same position with the same content', function () {
    beforeEach(function () {
      this.comments = []
      this.changes = [
        { id: 'id1', op: { p: 10, d: 'cat' } },
        { id: 'id2', op: { p: 10, d: 'giraffe' } },
        { id: 'id3', op: { p: 10, d: 'cat' } },
        { id: 'id4', op: { p: 10, d: 'giraffe' } },
      ]
      this.rangesTracker = new RangesTracker(this.changes, this.comments)
    })

    it('removes only the first matching tracked delete', function () {
      this.rangesTracker.applyOp(
        { p: 10, i: 'giraffe', u: true },
        { user_id: 'user-id' }
      )
      expect(this.rangesTracker.changes).to.deep.equal([
        { id: 'id1', op: { p: 10, d: 'cat' } },
        { id: 'id3', op: { p: 17, d: 'cat' } },
        { id: 'id4', op: { p: 17, d: 'giraffe' } },
      ])
    })
  })

  describe('with a tracked insert at the same position as a tracked delete', function () {
    beforeEach(function () {
      this.comments = []
      this.changes = [
        {
          id: 'id1',
          op: { p: 5, d: 'before' },
          metadata: { user_id: 'user-id' },
        },
        {
          id: 'id2',
          op: { p: 10, d: 'delete' },
          metadata: { user_id: 'user-id' },
        },
        {
          id: 'id3',
          op: { p: 10, i: 'insert' },
          metadata: { user_id: 'user-id' },
        },
      ]
      this.rangesTracker = new RangesTracker(this.changes, this.comments)
    })

    it('places a tracked insert at the same position before both the delete and the insert', function () {
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp(
        { p: 10, i: 'incoming' },
        { user_id: 'user-id' }
      )
      expect(this.rangesTracker.changes.map(change => change.op)).to.deep.equal(
        [
          { p: 5, d: 'before' },
          { p: 10, i: 'incoming' },
          { p: 18, d: 'delete' },
          { p: 18, i: 'insert' },
        ]
      )
    })
  })

  describe('merging tracked inserts from the same user', function () {
    beforeEach(function () {
      this.comments = []
    })

    it('keeps the earlier timestamp when the existing insert is older', function () {
      this.rangesTracker = new RangesTracker(
        [
          {
            id: 'id1',
            op: { p: 10, i: 'foo' },
            metadata: { user_id: 'user-1', ts: '2024-01-01T00:00:00.000Z' },
          },
        ],
        this.comments
      )
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp(
        { p: 13, i: 'bar' },
        { user_id: 'user-1', ts: new Date('2024-06-01T00:00:00.000Z') }
      )
      expect(this.rangesTracker.changes).to.have.length(1)
      const [change] = this.rangesTracker.changes
      expect(change.op).to.deep.equal({ p: 10, i: 'foobar' })
      expect(change.metadata.user_id).to.equal('user-1')
      expect(new Date(change.metadata.ts).toISOString()).to.equal(
        '2024-01-01T00:00:00.000Z'
      )
    })

    it('keeps the earlier timestamp when the incoming insert is older', function () {
      this.rangesTracker = new RangesTracker(
        [
          {
            id: 'id1',
            op: { p: 10, i: 'foo' },
            metadata: { user_id: 'user-1', ts: '2024-06-01T00:00:00.000Z' },
          },
        ],
        this.comments
      )
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp(
        { p: 13, i: 'bar' },
        { user_id: 'user-1', ts: new Date('2024-01-01T00:00:00.000Z') }
      )
      expect(this.rangesTracker.changes).to.have.length(1)
      const [change] = this.rangesTracker.changes
      expect(change.op).to.deep.equal({ p: 10, i: 'foobar' })
      expect(change.metadata.user_id).to.equal('user-1')
      expect(new Date(change.metadata.ts).toISOString()).to.equal(
        '2024-01-01T00:00:00.000Z'
      )
    })

    it('uses the defined timestamp when the existing insert has a null timestamp', function () {
      this.rangesTracker = new RangesTracker(
        [
          {
            id: 'id1',
            op: { p: 10, i: 'foo' },
            metadata: { user_id: 'user-1', ts: null },
          },
        ],
        this.comments
      )
      this.rangesTracker.track_changes = true
      this.rangesTracker.applyOp(
        { p: 13, i: 'bar' },
        { user_id: 'user-1', ts: new Date('2024-01-01T00:00:00.000Z') }
      )
      expect(this.rangesTracker.changes).to.have.length(1)
      const [change] = this.rangesTracker.changes
      expect(new Date(change.metadata.ts).toISOString()).to.equal(
        '2024-01-01T00:00:00.000Z'
      )
    })

    it('keeps the earlier timestamp when re-merging inserts after a deletion', function () {
      this.rangesTracker = new RangesTracker(
        [
          {
            id: 'id1',
            op: { p: 10, i: 'aaa' },
            metadata: { user_id: 'user-1', ts: '2024-03-01T00:00:00.000Z' },
          },
          {
            id: 'id2',
            op: { p: 13, i: 'bb' },
            metadata: { user_id: 'user-2', ts: '2024-02-01T00:00:00.000Z' },
          },
          {
            id: 'id3',
            op: { p: 15, i: 'ccc' },
            metadata: { user_id: 'user-1', ts: '2024-01-01T00:00:00.000Z' },
          },
        ],
        this.comments
      )
      this.rangesTracker.applyOp({ p: 13, d: 'bb' })
      expect(this.rangesTracker.changes).to.have.length(1)
      const [change] = this.rangesTracker.changes
      expect(change.op).to.deep.equal({ p: 10, i: 'aaaccc' })
      expect(change.metadata.user_id).to.equal('user-1')
      expect(new Date(change.metadata.ts).toISOString()).to.equal(
        '2024-01-01T00:00:00.000Z'
      )
    })

    it('re-merges adjacent inserts after a deletion even when an earlier insert is present', function () {
      this.rangesTracker = new RangesTracker(
        [
          {
            id: 'id0',
            op: { p: 0, i: 'x' },
            metadata: { user_id: 'user-3', ts: '2024-01-01T00:00:00.000Z' },
          },
          {
            id: 'id1',
            op: { p: 10, i: 'aaa' },
            metadata: { user_id: 'user-1', ts: '2024-03-01T00:00:00.000Z' },
          },
          {
            id: 'id2',
            op: { p: 13, i: 'bb' },
            metadata: { user_id: 'user-2', ts: '2024-02-01T00:00:00.000Z' },
          },
          {
            id: 'id3',
            op: { p: 15, i: 'ccc' },
            metadata: { user_id: 'user-1', ts: '2024-01-01T00:00:00.000Z' },
          },
        ],
        this.comments
      )
      this.rangesTracker.applyOp({ p: 13, d: 'bb' })
      expect(this.rangesTracker.changes).to.have.length(2)
      expect(this.rangesTracker.changes[1].op).to.deep.equal({
        p: 10,
        i: 'aaaccc',
      })
      expect(this.rangesTracker.changes[1].metadata.user_id).to.equal('user-1')
    })
  })

  describe('random inserts, deletes, comments and empty ops', function () {
    it('ignores empty insert and delete ops in track changes mode', function () {
      const rt = new RangesTracker([], [])
      rt.track_changes = true
      rt.applyOp({ p: 0, i: '' }, { user_id: 'u1' })
      rt.applyOp({ p: 0, d: '' }, { user_id: 'u1' })
      expect(rt.changes).to.deep.equal([])
    })

    it('keeps valid non-overlapping ranges and restores initial text on reject all', function () {
      let seed = 0x22334455
      const rand = () => {
        seed = (seed + 0x6d2b79f5) >>> 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
      const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))
      const alphabet = [
        'a',
        'b',
        '\n',
        '\r',
        '\r\n',
        '\t',
        '\\',
        '%',
        '{',
        '}',
        '😀',
        'क्‍ष',
        'हिन्दी',
        '\u200d',
        '\u200f',
        '\0',
        '\u2028',
      ]
      const randStr = (lo, hi) =>
        Array.from(
          { length: randInt(lo, hi) },
          () => alphabet[randInt(0, alphabet.length - 1)]
        ).join('')

      const rejectAll = (rt, doc) => {
        const sorted = [...rt.changes].sort(
          (a, b) =>
            b.op.p - a.op.p ||
            (a.op.i != null && b.op.d != null ? -1 : 1)
        )
        let out = doc
        for (const c of sorted) {
          if (c.op.i != null) {
            expect(out.slice(c.op.p, c.op.p + c.op.i.length)).to.equal(c.op.i)
            out = out.slice(0, c.op.p) + out.slice(c.op.p + c.op.i.length)
          } else {
            out = out.slice(0, c.op.p) + c.op.d + out.slice(c.op.p)
          }
        }
        return out
      }

      for (let trial = 0; trial < 400; trial++) {
        const initial = randStr(0, 18)
        let doc = initial
        const rt = new RangesTracker([], [])
        rt.track_changes = true
        rt.setIdSeed('000000000000000001')

        for (let s = 0; s < 20; s++) {
          const meta = {
            user_id: rand() < 0.5 ? 'u1' : 'u2',
            ts: new Date(1000 + s),
          }
          const dels = rt.changes.filter(c => c.op.d != null)
          const r = rand()
          let op
          if (r < 0.05) {
            op = { p: randInt(0, doc.length), i: '' }
          } else if (r < 0.35) {
            op = { p: randInt(0, doc.length), i: randStr(1, 3) }
          } else if (r < 0.65 && doc.length > 0) {
            const p = randInt(0, doc.length - 1)
            op = {
              p,
              d: doc.slice(p, p + randInt(1, Math.min(6, doc.length - p))),
            }
          } else if (r < 0.85 && dels.length > 0) {
            const d = dels[randInt(0, dels.length - 1)]
            op = { p: d.op.p, i: d.op.d, u: true }
          } else {
            const p = randInt(0, doc.length)
            const len =
              doc.length > p ? randInt(0, Math.min(5, doc.length - p)) : 0
            op = { p, c: doc.slice(p, p + len), t: `c${s}` }
          }

          if (op.i != null) {
            doc = doc.slice(0, op.p) + op.i + doc.slice(op.p)
          } else if (op.d != null) {
            doc = doc.slice(0, op.p) + doc.slice(op.p + op.d.length)
          }
          rt.applyOp(op, meta)
          rt.validate(doc)

          const sorted = [...rt.changes].sort(
            (a, b) =>
              a.op.p - b.op.p ||
              (a.op.d != null ? 0 : 1) - (b.op.d != null ? 0 : 1)
          )
          for (const c of sorted) {
            expect(c.op.p).to.be.within(0, doc.length)
            expect(c.op.i ?? c.op.d).to.not.equal('')
            if (c.op.i != null) {
              expect(c.op.p + c.op.i.length).to.be.at.most(doc.length)
            }
          }
          for (let i = 0; i < sorted.length - 1; i++) {
            const a = sorted[i]
            const b = sorted[i + 1]
            if (a.op.i != null) {
              expect(b.op.p).to.be.at.least(a.op.p + a.op.i.length)
            }
            if (a.op.d != null && b.op.d != null) {
              expect(b.op.p).to.be.greaterThan(a.op.p)
            }
          }
          expect(rejectAll(rt, doc)).to.equal(initial)
        }
      }
    })
  })
})
