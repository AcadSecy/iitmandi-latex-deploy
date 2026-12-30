import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import zlib from 'node:zlib'
import globby from 'globby'
import ArchiveManager from '../../../../app/src/Features/Uploads/ArchiveManager.mjs'

const UTF8_FLAG = 0x800
const ENCRYPTED_FLAG = 0x1

/**
 * A zip file with exactly the names, flags and methods given
 */
function makeZip(entries) {
  const files = []
  const directory = []
  let offset = 0
  for (const { name, flags = 0, method = 0, content = 'x' } of entries) {
    const nameBytes = Buffer.from(name)
    const data = Buffer.from(content)
    const fields = Buffer.alloc(26)
    fields.writeUInt16LE(20, 0)
    fields.writeUInt16LE(flags, 2)
    fields.writeUInt16LE(method, 4)
    fields.writeUInt32LE(zlib.crc32(data), 10)
    fields.writeUInt32LE(data.length, 14)
    fields.writeUInt32LE(data.length - (flags & ENCRYPTED_FLAG ? 12 : 0), 18)
    fields.writeUInt16LE(nameBytes.length, 22)
    const file = Buffer.concat([
      Buffer.from('PK\x03\x04'),
      fields,
      nameBytes,
      data,
    ])
    const end = Buffer.alloc(14)
    end.writeUInt32LE(offset, 10)
    directory.push(Buffer.from('PK\x01\x02\x14\x00'), fields, end, nameBytes)
    files.push(file)
    offset += file.length
  }
  const directoryBytes = Buffer.concat(directory)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(entries.length, 4)
  end.writeUInt16LE(entries.length, 6)
  end.writeUInt32LE(directoryBytes.length, 8)
  end.writeUInt32LE(offset, 12)
  return Buffer.concat([
    ...files,
    directoryBytes,
    Buffer.from('PK\x05\x06'),
    end,
  ])
}

describe('ArchiveManager with real zip files', function () {
  beforeEach(async function (ctx) {
    ctx.folder = await fs.mkdtemp(Path.join(os.tmpdir(), 'archive-manager-'))
    ctx.extract = async entries => {
      const source = Path.join(ctx.folder, 'source.zip')
      const destination = Path.join(ctx.folder, 'contents')
      await fs.writeFile(source, makeZip(entries))
      await ArchiveManager.promises.extractZipArchive(source, destination)
      return (
        await globby('**', { cwd: destination, dot: true, nodir: true })
      ).sort()
    }
  })

  afterEach(async function (ctx) {
    await fs.rm(ctx.folder, { recursive: true, force: true })
  })

  it('reads UTF-8 names with and without their flag', async function (ctx) {
    const files = await ctx.extract([
      { name: 'अध्याय/एक.tex', flags: UTF8_FLAG },
      { name: 'चित्र/दो.tex' },
    ])
    expect(files).to.deep.equal(['अध्याय/एक.tex', 'चित्र/दो.tex'])
  })

  it('joins the letters that macOS splits', async function (ctx) {
    const files = await ctx.extract([{ name: 'résumé.tex'.normalize('NFD') }])
    expect(files).to.deep.equal(['résumé.tex'.normalize('NFC')])
  })

  it('does not change names that are marked as UTF-8', async function (ctx) {
    const name = 'résumé.tex'.normalize('NFD')
    const files = await ctx.extract([{ name, flags: UTF8_FLAG }])
    expect(files).to.deep.equal([name])
  })

  it('reads names in the DOS code page', async function (ctx) {
    const files = await ctx.extract([
      { name: Buffer.from('caf\x82', 'latin1') },
    ])
    expect(files).to.deep.equal(['café'])
  })

  it('accepts "./", "/" and "//" in names', async function (ctx) {
    const files = await ctx.extract([
      { name: './main.tex' },
      { name: '/a.tex' },
      { name: 'ch//b.tex' },
    ])
    expect(files).to.deep.equal(['a.tex', 'ch/b.tex', 'main.tex'])
  })

  it('never writes outside the destination', async function (ctx) {
    const files = await ctx.extract([
      { name: 'main.tex' },
      { name: '../../out.tex' },
      { name: '..\\out.tex' },
    ])
    expect(files).to.deep.equal(['main.tex'])
    expect(await fs.readdir(ctx.folder)).to.have.members([
      'source.zip',
      'contents',
    ])
  })

  it('replaces characters that a file name can not have', async function (ctx) {
    const files = await ctx.extract([
      { name: 'main.tex' },
      { name: 'figs /photo 😀.png', flags: UTF8_FLAG },
      { name: 'a*.tex' },
    ])
    expect(files).to.deep.equal(['a_.tex', 'figs/photo __.png', 'main.tex'])
  })

  it('keeps both files when a changed name is taken', async function (ctx) {
    expect(
      await ctx.extract([{ name: 'a_.tex' }, { name: 'a*.tex' }])
    ).to.deep.equal(['a_.tex', 'a__1.tex'])
    expect(
      await ctx.extract([{ name: 'b*.tex' }, { name: 'b_.tex' }])
    ).to.include.members(['b_.tex', 'b__1.tex'])
  })

  it('keeps all three files in a three-way rename collision', async function (ctx) {
    expect(
      await ctx.extract([
        { name: 'b*.tex', content: 'star' },
        { name: 'b_.tex', content: 'under' },
        { name: 'b__1.tex', content: 'one' },
      ])
    ).to.have.members(['b_.tex', 'b__1.tex', 'b__1_1.tex'])
    const contents = await Promise.all(
      ['b_.tex', 'b__1.tex', 'b__1_1.tex'].map(name =>
        fs.readFile(Path.join(ctx.folder, 'contents', name), 'utf8')
      )
    )
    expect(contents).to.have.members(['star', 'under', 'one'])
  })

  it('keeps both files when unflagged NFC and NFD names normalize to the same name', async function (ctx) {
    expect(
      await ctx.extract([
        { name: 'résumé.tex'.normalize('NFC'), content: 'nfc' },
        { name: 'résumé.tex'.normalize('NFD'), content: 'nfd' },
      ])
    ).to.have.members([
      'résumé.tex'.normalize('NFC'),
      'résumé_1.tex'.normalize('NFC'),
    ])
  })

  it('skips entries whose path has no file name or trims to ".."', async function (ctx) {
    const files = await ctx.extract([
      { name: 'main.tex' },
      { name: '.' },
      { name: '   ' },
      { name: 'sub/   ' },
      { name: ' .. /out.tex' },
    ])
    expect(files).to.deep.equal(['main.tex'])
  })

  it('ignores OS junk files even with a leading "./"', async function (ctx) {
    const files = await ctx.extract([
      { name: './proj/main.tex' },
      { name: './.DS_Store' },
      { name: './__MACOSX/._main.tex' },
    ])
    expect(files).to.deep.equal(['proj/main.tex'])
    const top = await ArchiveManager.promises.findTopLevelDirectory(
      Path.join(ctx.folder, 'contents')
    )
    expect(top).to.equal(Path.join(ctx.folder, 'contents', 'proj'))
  })

  it('says that a zip file has a password', async function (ctx) {
    await expect(
      ctx.extract([
        { name: 'main.tex', flags: ENCRYPTED_FLAG, content: 'x'.repeat(20) },
      ])
    ).to.be.rejectedWith('zip_file_has_password')
  })

  it('says that a compression method is not supported', async function (ctx) {
    await expect(
      ctx.extract([{ name: 'main.tex', method: 14 }])
    ).to.be.rejectedWith('zip_file_unsupported_compression')
  })

  it('says that a zip with only ignored files is empty', async function (ctx) {
    await expect(
      ctx.extract([{ name: '__MACOSX/._main.tex' }, { name: '.DS_Store' }])
    ).to.be.rejectedWith('empty_zip_file')
    await expect(ctx.extract([{ name: 'main.aux' }])).to.be.rejectedWith(
      'empty_zip_file'
    )
  })

  it('truncates segments over 255 UTF-8 bytes and keeps colliding files', async function (ctx) {
    const longAscii = 'a'.repeat(250) + '.tex'
    const longAsciiChanged = ' ' + longAscii
    const longHindi = 'हिन्दी'.repeat(40) + '.tex'
    const longEmoji = '😀'.repeat(126) + '.tex'
    const files = await ctx.extract([
      { name: longAscii, content: 'ascii-1' },
      { name: longAsciiChanged, content: 'ascii-2' },
      { name: longHindi, flags: UTF8_FLAG, content: 'hindi' },
      { name: longEmoji, flags: UTF8_FLAG, content: 'emoji' },
    ])
    expect(files).to.have.lengthOf(4)
    for (const file of files) {
      expect(Buffer.byteLength(file, 'utf8')).to.be.at.most(255)
    }
    const contents = await Promise.all(
      files.map(name =>
        fs.readFile(Path.join(ctx.folder, 'contents', name), 'utf8')
      )
    )
    expect(contents).to.have.members(['ascii-1', 'ascii-2', 'hindi', 'emoji'])
  })

  it('keeps both entries when a file precedes a directory of the same path', async function (ctx) {
    const files = await ctx.extract([
      { name: 'foo', content: 'file' },
      { name: 'foo/bar.tex', content: 'nested' },
    ])
    expect(files).to.deep.equal(['foo', 'foo_1/bar.tex'])
  })

  it('keeps both entries when a directory precedes a file of the same path', async function (ctx) {
    const files = await ctx.extract([
      { name: 'baz/bar.tex', content: 'nested' },
      { name: 'baz', content: 'file' },
    ])
    expect(files).to.deep.equal(['baz/bar.tex', 'baz_1'])
  })

  it('extracts seeded random tricky names without filesystem errors', async function (ctx) {
    let seed = 0x2f6e2b1
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const parts = [
      'a',
      'A',
      'é',
      'e\u0301',
      '😀',
      'हिन्दी',
      'क्‍ष',
      ' ',
      '\t',
      'a'.repeat(250),
      'हिन्दी'.repeat(30),
    ]
    const entries = []
    for (let i = 0; i < 30; i++) {
      const depth = 1 + Math.floor(rand() * 3)
      const segs = []
      for (let d = 0; d < depth; d++) {
        segs.push(
          parts[Math.floor(rand() * parts.length)] +
            (rand() < 0.5 ? '.tex' : '')
        )
      }
      entries.push({
        name: segs.join('/'),
        flags: UTF8_FLAG,
        content: `c${i}`,
      })
    }
    const files = await ctx.extract(entries)
    expect(files.length).to.be.greaterThan(0)
    for (const file of files) {
      for (const seg of file.split('/')) {
        expect(Buffer.byteLength(seg, 'utf8')).to.be.at.most(255)
      }
    }
  })

  it('takes about as long for many entries of one name as for different names', async function (ctx) {
    let total = 0 // both go to the same folder
    const extract = async nameOf => {
      const started = process.cpuUsage()
      const files = await ctx.extract(
        Array.from({ length: 400 }, (_, i) => ({
          name: nameOf(i),
          flags: UTF8_FLAG,
          content: `c${i}`,
        }))
      )
      expect(new Set(files).size).to.equal((total += 400))
      return process.cpuUsage(started).user
    }
    const different = await extract(i => `${i}${'x'.repeat(250)}.tex`)
    const same = await extract(() => `${'x'.repeat(300)}.tex`)
    expect(same).to.be.lessThan(3 * different + 1e6)
  }, 60_000)

  it('keeps the files of a renamed folder together', async function (ctx) {
    const files = await ctx.extract([
      { name: 'part', content: 'a file' },
      { name: 'part/one.tex', content: '1' },
      { name: 'part/two.tex', content: '2' },
    ])
    expect(files.sort()).to.deep.equal([
      'part',
      'part_1/one.tex',
      'part_1/two.tex',
    ])
  })
})
