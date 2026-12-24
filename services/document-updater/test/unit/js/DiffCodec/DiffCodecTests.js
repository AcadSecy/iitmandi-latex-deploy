const sinon = require('sinon')
const { expect } = require('chai')
const modulePath = '../../../../app/js/DiffCodec.js'
const SandboxedModule = require('sandboxed-module')
const text = require('../../../../app/js/sharejs/types/text')

describe('DiffCodec', function () {
  beforeEach(function () {
    this.callback = sinon.stub()
    this.DiffCodec = SandboxedModule.require(modulePath)
  })

  describe('diffAsShareJsOps', function () {
    it('should insert new text correctly', function () {
      this.before = ['hello world']
      this.after = ['hello beautiful world']
      const ops = this.DiffCodec.diffAsShareJsOp(this.before, this.after)
      expect(ops).to.deep.equal([
        {
          i: 'beautiful ',
          p: 6,
        },
      ])
    })

    it('should shift later inserts by previous inserts', function () {
      this.before = ['the boy played with the ball']
      this.after = ['the tall boy played with the red ball']
      const ops = this.DiffCodec.diffAsShareJsOp(this.before, this.after)
      expect(ops).to.deep.equal([
        { i: 'tall ', p: 4 },
        { i: 'red ', p: 29 },
      ])
    })

    it('should delete text correctly', function () {
      this.before = ['hello beautiful world']
      this.after = ['hello world']
      const ops = this.DiffCodec.diffAsShareJsOp(this.before, this.after)
      expect(ops).to.deep.equal([
        {
          d: 'beautiful ',
          p: 6,
        },
      ])
    })

    it('should shift later deletes by the first deletes', function () {
      this.before = ['the tall boy played with the red ball']
      this.after = ['the boy played with the ball']
      const ops = this.DiffCodec.diffAsShareJsOp(this.before, this.after)
      expect(ops).to.deep.equal([
        { d: 'tall ', p: 4 },
        { d: 'red ', p: 24 },
      ])
    })
  })

  describe('mergeAsShareJsOp', function () {
    beforeEach(function () {
      this.merge = (base, changed, current) => {
        const op = this.DiffCodec.mergeAsShareJsOp(
          base.split('\n'),
          changed.split('\n'),
          current.split('\n')
        )
        return text.apply(current, op)
      }
    })

    it('should be the change alone when nothing else was typed', function () {
      expect(this.merge('One\nTwo\n', 'One\nTwo and\n', 'One\nTwo\n')).to.equal(
        'One\nTwo and\n'
      )
    })

    it('should be nothing when the text has the change already', function () {
      const op = this.DiffCodec.mergeAsShareJsOp(['a'], ['a', 'b'], ['a', 'b'])
      expect(op).to.deep.equal([])
    })

    it('should keep what was typed in other lines', function () {
      expect(
        this.merge(
          'One\nTwo\nThree\n',
          '0\nOne\nTwo\n',
          'One\nTwo typed\nThree\n'
        )
      ).to.equal('0\nOne\nTwo typed\n')
    })

    it('should keep what was typed in the same line', function () {
      expect(
        this.merge(
          'One line of text.\n',
          'One pushed line of text.\n',
          'One line of text. And more\n'
        )
      ).to.equal('One pushed line of text. And more\n')
    })

    it('should keep what was typed in a part that the change deletes', function () {
      expect(
        this.merge(
          'One\nTwo\nThree\n',
          'One\nThree\n',
          'One\nTwo typed\nThree\n'
        )
      ).to.contain('typed')
    })

    it('should give both texts when both wrote in an empty text', function () {
      expect(this.merge('', 'x', 'y')).to.equal('xy')
    })
  })
})
