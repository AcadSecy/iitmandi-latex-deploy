import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { Readable } from 'node:stream'
import sinon from 'sinon'
import { expect } from 'chai'
import { strict as esmock } from 'esmock'

const MODULE_PATH = '../../../../app/js/LocalFileWriter.js'

describe('LocalFileWriter', function () {
  beforeEach(async function () {
    this.uploadFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'lfw-test-'))
    this.stubPath = null
    this.LargeFileManager = {
      replaceWithStubIfNeeded: sinon
        .stub()
        .callsFake((fsPath, _fileId, _size, cb) => {
          const stubPath = `${fsPath}-stub`
          this.stubPath = stubPath
          fs.writeFileSync(stubPath, 'stub')
          cb(null, stubPath)
        }),
    }
    this.LocalFileWriter = await esmock(MODULE_PATH, {
      '@overleaf/settings': {
        default: { path: { uploadFolder: this.uploadFolder } },
      },
      '@overleaf/metrics': {
        default: {
          Timer: class {
            done() {}
          },
        },
      },
      '../../../../app/js/LargeFileManager.js': this.LargeFileManager,
    })
  })

  afterEach(function () {
    fs.rmSync(this.uploadFolder, { recursive: true, force: true })
  })

  it('deletes both the original temp file and stub file after success', function (done) {
    const inStream = Readable.from(['hello world'])
    let seenFsPath = null
    this.LocalFileWriter.bufferOnDisk(
      inStream,
      'http://filestore.test/file',
      'file-1',
      (newFsPath, cb) => {
        seenFsPath = newFsPath
        expect(newFsPath).to.equal(this.stubPath)
        expect(fs.existsSync(newFsPath)).to.equal(true)
        cb(null, 'hash-1')
      },
      (err, hash) => {
        expect(err).to.not.exist
        expect(hash).to.equal('hash-1')
        expect(fs.existsSync(seenFsPath)).to.equal(false)
        expect(fs.readdirSync(this.uploadFolder)).to.deep.equal([])
        done()
      }
    )
  })

  it('deletes both the original temp file and stub file when consumeOutStream fails', function (done) {
    const inStream = Readable.from(['hello world'])
    this.LocalFileWriter.bufferOnDisk(
      inStream,
      'http://filestore.test/file',
      'file-2',
      (_newFsPath, cb) => {
        cb(new Error('upload failed'))
      },
      err => {
        expect(err).to.be.an('error')
        expect(err.message).to.equal('upload failed')
        expect(fs.readdirSync(this.uploadFolder)).to.deep.equal([])
        done()
      }
    )
  })

  it('cleans up temp file with Hindi fileId when input stream errors before stub creation', function (done) {
    const inStream = new Readable({
      read() {
        this.destroy(new Error('stream broke'))
      },
    })
    this.LocalFileWriter.bufferOnDisk(
      inStream,
      'http://filestore.test/file',
      'फ़ाइल-१',
      () => {
        done(new Error('consumeOutStream should not be called'))
      },
      err => {
        expect(err).to.be.an('error')
        expect(err.message).to.equal('stream broke')
        expect(this.LargeFileManager.replaceWithStubIfNeeded.called).to.equal(
          false
        )
        expect(fs.readdirSync(this.uploadFolder)).to.deep.equal([])
        done()
      }
    )
  })
})
