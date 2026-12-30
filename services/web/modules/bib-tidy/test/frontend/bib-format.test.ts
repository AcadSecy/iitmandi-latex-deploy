import { expect } from 'chai'
import { BibEntry, BibParseError, parseBib } from '../../frontend/js/bib-parser'
import { tidyBib } from '../../frontend/js/bib-format'
import { REALISTIC_BIB } from './fixtures/realistic-bib'

const entriesOf = (src: string) =>
  parseBib(src).filter((b): b is BibEntry => b.kind === 'entry')

// what an entry holds, with quoted values counted as braced
function content(entry: BibEntry) {
  return JSON.stringify([
    entry.type.toLowerCase(),
    entry.key,
    entry.fields.map(f => [
      f.name.toLowerCase(),
      f.value.map(p => [p.type === 'quoted' ? 'braced' : p.type, p.text]),
      f.comments,
      f.lineComment ?? null,
    ]),
    entry.trailingComments,
  ])
}

describe('bib-tidy formatter', function () {
  it('formats fields one per line, in lower case, with values in braces', function () {
    const { text } = tidyBib(
      '@ARTICLE{key,Title="A {B} c",YEAR=2020,Month=jan,Note="x" # acm # {y},Pages={1--2}}'
    )
    expect(text).to.equal(
      '@article{key,\n  title = {A {B} c},\n  year = 2020,\n  month = jan,\n  note = {x} # acm # {y},\n  pages = {1--2}\n}\n'
    )
  })

  it('sorts entries by key, ignoring case, and keeps equal keys in order', function () {
    const src =
      '@misc{b, n = 1}\n@misc{Beta, n = 2}\n@misc{alpha, n = 3}\n@misc{beta, n = 4}\n@misc{C, n = 5}'
    const keys = entriesOf(tidyBib(src).text).map(e => e.key)
    expect(keys).to.deep.equal(['alpha', 'b', 'Beta', 'beta', 'C'])
  })

  it('keeps an entry named in crossref after the entries that name it', function () {
    const src = [
      '@inproceedings{zhang, crossref = {Conf20}}',
      '@proceedings{conf20, title = {P}, crossref = "all"}',
      '@book{All, title = {A}}',
      '@inproceedings{asha, crossref = {conf20}}',
      '@misc{loop, crossref = {loop}}',
    ].join('\n')
    const once = tidyBib(src).text
    expect(entriesOf(once).map(e => e.key)).to.deep.equal([
      'asha',
      'loop',
      'zhang',
      'conf20',
      'All',
    ])
    expect(tidyBib(once).changed).to.be.false
  })

  it('can keep the original order', function () {
    const src = '@misc{b, n = 1}\n% note\n@misc{a, n = 2}\n'
    expect(tidyBib(src, { sort: false }).text).to.equal(
      '@misc{b,\n  n = 1\n}\n\n% note\n\n@misc{a,\n  n = 2\n}\n'
    )
  })

  it('removes exact duplicates once normalised, and reports keys used twice', function () {
    const src = [
      '@article{x, title = {A  title}, year = 2020}',
      '@ARTICLE{x, YEAR = 2020, Title = "A title"}', // the same entry
      '@article{y, title = {One}}',
      '@article{y, title = {Two}}', // same key, different entry
      '@article{Y, title = {Three}}',
    ].join('\n')
    const result = tidyBib(src)
    expect(result.duplicatesRemoved).to.equal(1)
    expect(result.entries).to.equal(4)
    expect(result.duplicateKeys).to.deep.equal([
      { key: 'y', count: 3, lines: [3, 4, 5] },
    ])
    expect(entriesOf(result.text).map(e => e.key)).to.deep.equal([
      'x',
      'y',
      'y',
      'Y',
    ])
  })

  it('puts @string, @preamble, @comment and free text first, in their order', function () {
    const src =
      '% top\n@misc{b, j = acm}\n@string{acm = "ACM"}\n@misc{a, n = 1}\n@comment{c}\nfree\n@preamble{"p"}'
    expect(tidyBib(src).text).to.equal(
      '% top\n\n@string{acm = "ACM"}\n\n@comment{c}\n\nfree\n\n@preamble{"p"}\n\n@misc{a,\n  n = 1\n}\n\n@misc{b,\n  j = acm\n}\n'
    )
  })

  it('keeps comments inside entries', function () {
    const src =
      '@misc{a,\n% c1\ntitle={x},   % same line\n  year=1 % last\n%end\n}'
    expect(tidyBib(src).text).to.equal(
      '@misc{a,\n  % c1\n  title = {x}, % same line\n  year = 1 % last\n  %end\n}\n'
    )
  })

  it('keeps CRLF line endings, UTF-8 text and a byte order mark', function () {
    const src = '﻿@misc{b,\r\n  t = {Ü 😀}}\r\n@misc{a, t = "日本"}\r\n'
    const { text } = tidyBib(src)
    expect(text).to.equal(
      '﻿@misc{a,\r\n  t = {日本}\r\n}\r\n\r\n@misc{b,\r\n  t = {Ü 😀}\r\n}\r\n'
    )
  })

  it('leaves an empty file empty', function () {
    expect(tidyBib('')).to.deep.equal({
      text: '',
      changed: false,
      entries: 0,
      duplicatesRemoved: 0,
      duplicateKeys: [],
    })
  })

  it('changes nothing and names the line when the file cannot be read', function () {
    expect(() =>
      tidyBib('@misc{a, x = 1}\n@misc{b,\n  title = {open {x}\n')
    ).to.throw(BibParseError, /^Line 3: unbalanced braces/)
  })

  describe('a realistic 20-entry file', function () {
    it('keeps every entry, removes the duplicate and sorts the rest', function () {
      const before = entriesOf(REALISTIC_BIB)
      expect(before).to.have.length(20)
      const result = tidyBib(REALISTIC_BIB)
      expect(result.entries).to.equal(19)
      expect(result.duplicatesRemoved).to.equal(1)
      expect(result.duplicateKeys).to.deep.equal([
        { key: 'smith2020', count: 2, lines: [9, 112] },
      ])

      const after = entriesOf(result.text)
      const unique = [...new Set(before.map(content))]
      expect(after.map(content).sort()).to.deep.equal(unique.sort())
      const keys = after.map(e => e.key.toLowerCase())
      expect(keys).to.deep.equal([...keys].sort())
    })

    it('keeps the other blocks verbatim, before the entries', function () {
      const { text } = tidyBib(REALISTIC_BIB)
      const blocks = parseBib(text)
      const firstEntry = blocks.findIndex(b => b.kind === 'entry')
      expect(blocks.slice(firstEntry).every(b => b.kind === 'entry')).to.be.true
      expect(
        text.indexOf('@String{ieeetpami = "IEEE Transactions')
      ).to.be.lessThan(
        text.indexOf('@STRING(acm = {Association for Computing Machinery})')
      )
      expect(text).to.contain('@comment{jabref-meta: databaseType:bibtex;}')
      expect(text).to.contain('% Our own papers')
    })

    it('formats entries as expected', function () {
      const { text } = tidyBib(REALISTIC_BIB)
      expect(text).to.contain(
        '@article{smith2020,\n  author = {Smith, John and M{\\"u}ller, J{\\"o}rg},\n  title = {Deep Learning for {BibTeX} Files},\n  journal = ieeetpami,\n  year = 2020,\n  month = jan,\n  volume = {42},\n  number = {3},\n  pages = {1--10}\n}'
      )
      expect(text).to.contain(
        '  % pages = {1--4},\n  doi = {10.1000/example.2018} % checked\n}'
      )
      expect(text).to.contain('  journal = acm # { Queue},')
    })

    it('round-trips: tidying again changes nothing, also from CRLF', function () {
      const once = tidyBib(REALISTIC_BIB).text
      const twice = tidyBib(once)
      expect(twice.changed).to.be.false
      expect(twice.text).to.equal(once)
      const crlf = tidyBib(REALISTIC_BIB.replace(/\n/g, '\r\n')).text
      expect(crlf).to.equal(once.replace(/\n/g, '\r\n'))
    })
  })

  it('leaves a single CR inside a value alone', function () {
    for (const text of [
      '@article{a,\n  title = {foo\rbar}\n}\n',
      '@article{a,\r\n  title = {foo\rbar}\r\n}\r\n',
    ]) {
      expect(tidyBib(text).text).to.equal(text)
    }
  })

  it('keeps entries after a % comment and preserves lone CR line endings', function () {
    const src =
      '% header comment\r@article{b, title={B}}\r@article{a, title={A}}\r'
    const result = tidyBib(src)
    expect(result.entries).to.equal(2)
    expect(result.text).to.equal(
      '% header comment\r\r@article{a,\r  title = {A}\r}\r\r@article{b,\r  title = {B}\r}\r'
    )
  })

  it('orders long crossref chains and groups duplicate keys in linear time', function () {
    const count = 3000
    const chain = Array.from(
      { length: count },
      (_, i) => `@misc{k${String(i).padStart(4, '0')}, crossref = {k${String(i + 1).padStart(4, '0')}}}`
    ).join('\n')
    const dups = Array.from(
      { length: count },
      (_, i) => `@misc{same, a = {${i}}}`
    ).join('\n')

    const start = Date.now()
    const chainRes = tidyBib(chain)
    const dupRes = tidyBib(dups)
    expect(Date.now() - start).to.be.below(1000)

    const chainKeys = entriesOf(chainRes.text).map(e => e.key)
    expect(chainKeys[0]).to.equal('k0000')
    expect(chainKeys[count - 1]).to.equal(`k${String(count - 1).padStart(4, '0')}`)
    expect(dupRes.duplicateKeys).to.deep.equal([
      {
        key: 'same',
        count,
        lines: Array.from({ length: count }, (_, i) => i + 1),
      },
    ])
  })

  it('preserves seeded random entries and is idempotent', function () {
    let seed = 0x66112233
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const vals = ['Alpha', 'हिन्दी', 'क्‍ष', '😀', '\u200f', '\u2028', "O\\'Brien"]
    for (let trial = 0; trial < 300; trial++) {
      const eol = rand() < 0.33 ? '\r\n' : rand() < 0.5 ? '\r' : '\n'
      const n = 1 + Math.floor(rand() * 5)
      const keys: string[] = []
      const blocks: string[] = []
      for (let i = 0; i < n; i++) {
        const key = `k${trial}_${i}`
        keys.push(key)
        const title = vals[Math.floor(rand() * vals.length)]
        const cross = i > 0 && rand() < 0.4 ? `, crossref = {${keys[0]}}` : ''
        blocks.push(`@article{${key}, title = {${title}}${cross}}`)
      }
      const sort = trial % 2 === 0
      const once = tidyBib(blocks.join(eol), { sort })
      const twice = tidyBib(once.text, { sort })
      expect(once.entries).to.equal(n)
      expect(twice.text).to.equal(once.text)
    }
  })
})
