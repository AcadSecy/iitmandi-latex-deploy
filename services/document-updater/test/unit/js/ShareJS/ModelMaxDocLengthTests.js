const { expect } = require('chai')
const sinon = require('sinon')
const Model = require('../../../../app/js/sharejs/server/model')

function makeMemoryDb(initialText, version) {
  const ops = []
  return {
    getSnapshot(_docName, callback) {
      callback(null, { snapshot: initialText, type: 'text', v: version })
    },
    getOps(_docName, start, end, callback) {
      const from = Math.max(0, start - version)
      const to = end == null ? ops.length : end - version
      callback(null, ops.slice(from, to))
    },
    writeOp(_docName, opData, callback) {
      ops.push(opData)
      callback()
    },
    writeSnapshot(_docName, _data, _dbMeta, callback) {
      callback()
    },
  }
}

describe('ShareJS server model maxDocLength check', function () {
  it('rejects an update that pushes the snapshot over maxDocLength before emitting applyOp', function (done) {
    const model = new Model(makeMemoryDb('hello', 1), {
      maxDocLength: 8,
      maximumAge: 80,
    })
    const onApplyOp = sinon.stub()
    model.on('applyOp', onApplyOp)

    model.applyOp(
      'project-1:doc-1',
      { v: 1, op: [{ p: 5, i: ' world' }], meta: { source: 'c1' } },
      error => {
        expect(error).to.equal('Update takes doc over max doc size')
        expect(onApplyOp.called).to.equal(false)
        done()
      }
    )
  })

  it('allows deleting down an already oversized snapshot to within maxDocLength', function (done) {
    const model = new Model(makeMemoryDb('hello world', 1), {
      maxDocLength: 8,
      maximumAge: 80,
    })
    const onApplyOp = sinon.stub()
    model.on('applyOp', onApplyOp)

    model.applyOp(
      'project-1:doc-1',
      { v: 1, op: [{ p: 5, d: ' world' }], meta: { source: 'c1' } },
      error => {
        expect(error).to.equal(null)
        expect(onApplyOp.calledOnce).to.equal(true)
        done()
      }
    )
  })
})
