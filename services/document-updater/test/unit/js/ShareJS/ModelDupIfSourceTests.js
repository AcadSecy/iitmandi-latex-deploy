const { expect } = require('chai')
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

describe('ShareJS server model dupIfSource check', function () {
  it('rejects a delayed op from an older socket when the retry was already applied', function (done) {
    const model = new Model(makeMemoryDb('hello', 1), {
      maximumAge: 80,
    })

    model.applyOp(
      'project-1:doc-1',
      {
        v: 1,
        op: [{ p: 5, i: '!' }],
        dupIfSource: ['c0-s2', 'c0-s1'],
        meta: { source: 'c0-s2' },
      },
      err1 => {
        expect(err1).to.equal(null)

        model.applyOp(
          'project-1:doc-1',
          {
            v: 1,
            op: [{ p: 5, i: '!' }],
            dupIfSource: ['c0-s1'],
            meta: { source: 'c0-s1' },
          },
          err2 => {
            expect(err2).to.equal('Op already submitted')
            model.getSnapshot('project-1:doc-1', (snapErr, data) => {
              expect(snapErr).to.equal(null)
              expect(data.snapshot).to.equal('hello!')
              expect(data.v).to.equal(2)
              done()
            })
          }
        )
      }
    )
  })
})
