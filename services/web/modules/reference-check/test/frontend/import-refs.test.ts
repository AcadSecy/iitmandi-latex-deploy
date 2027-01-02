import { expect } from 'chai'
import { parseBib } from '../../../bib-tidy/frontend/js/bib-parser'
import {
  additionTo,
  entryText,
  escapeBib,
  freeKey,
  prepare,
  readImport,
} from '../../frontend/js/import-refs'
import { readBib } from '../../frontend/js/read-bib'

const RIS = `TY  - JOUR
AU  - Verma, Asha
AU  - Müller, Jörg
TI  - Rain & 50% of DNA in the Himalaya
T2  - Journal of Hydrology
PY  - 2021/03/01/
VL  - 12
IS  - 3
SP  - 101
EP  - 110
DO  - https://doi.org/10.1016/j.jhydrol.2021.1
UR  - https://example.org/a
ER  - 

TY  - CONF
A1  - Rao, B.
T1  - A long
 title
T2  - Proceedings of X
Y1  - 2019//
ER  -
`
const NBIB = `PMID- 12345678
TI  - Landslide risk in
      Nepal.
PG  - 1123-30
LID - 10.1000/xyz123 [doi]
LID - S0140-6736(20) [pii]
FAU - Sharma, Ravi K
AU  - Sharma RK
FAU - Iyer, Meera
AU  - Iyer M
PT  - Journal Article
TA  - Lancet
JT  - Lancet (London, England)
DP  - 2020 Feb 15
VI  - 395
IP  - 10223
`
const SCHOLAR = `@article{rao2020deep,
  title={Deep learning for India},
  author={Rao, A and Iyer, B},
  journal={Nature},
  volume={521},
  number={7553},
  pages={436--444},
  year={2020},
  publisher={Nature Publishing Group UK London}
}`

const read = (text: string) => {
  const result = readImport(text)
  if ('problem' in result) throw new Error(result.problem)
  return result.entries
}
const text = (source: string) =>
  prepare(read(source), []).map(({ entry, key }) => entryText(entry, key))

describe('check references: sources from other programs', function () {
  it('reads RIS', function () {
    const [article, paper] = text(RIS)
    expect(article).to.equal(`@article{verma2021rain,
  author = {Verma, Asha and Müller, Jörg},
  title = {Rain \\& 50\\% of {DNA} in the {Himalaya}},
  journal = {Journal of Hydrology},
  year = {2021},
  volume = {12},
  number = {3},
  pages = {101--110},
  doi = {10.1016/j.jhydrol.2021.1}
}`)
    expect(paper).to.include('@inproceedings{rao2019long,')
    expect(paper).to.include('title = {A long title}')
    expect(paper).to.include('booktitle = {Proceedings of X}')
  })

  it('reads a file of PubMed', function () {
    expect(text(NBIB)).to.deep.equal([
      `@article{sharma2020landslide,
  author = {Sharma, Ravi K and Iyer, Meera},
  title = {Landslide risk in {Nepal}},
  journal = {Lancet (London, England)},
  year = {2020},
  volume = {395},
  number = {10223},
  pages = {1123--1130},
  doi = {10.1000/xyz123}
}`,
    ])
  })

  it('reads the tags of EndNote', function () {
    const [entry] = text(
      '%0 Journal Article\n%A Rao, A.\n%A Iyer, B.\n%T Soil\n%J Geo\n%D 2001\n%P 5-9\n'
    )
    expect(entry).to.include('author = {Rao, A. and Iyer, B.}')
    expect(entry).to.include('pages = {5--9}')
  })

  it('reads BibTeX from Google Scholar and keeps its key', function () {
    const [entry] = text(SCHOLAR)
    expect(entry).to.match(/^@article\{rao2020deep,/)
    expect(entry).to.include('title = {Deep learning for {India}}')
  })

  it('keeps numbers, months and words of @string', function () {
    const source =
      '@string{n = {Nature}}\n@article{a, title={T}, journal = n, month = jan # "~3", year = 2020}'
    const result = readImport(source)
    if ('problem' in result) throw new Error()
    const [{ entry, key }] = prepare(result.entries, [])
    const code = additionTo('', [{ entry, key }], result.strings)
    expect(code).to.include('@string{n = {Nature}}\n\n@article{a,')
    expect(code).to.include('journal = n,')
    expect(code).to.include('month = jan # {~3},')
    expect(code).to.include('year = 2020')
  })

  it('says what it cannot read', function () {
    expect(readImport('')).to.deep.equal({ problem: 'empty' })
    expect(readImport('hello')).to.deep.equal({ problem: 'unknown' })
    expect(readImport('@article{a,\n title={x}\n')).to.deep.equal({
      problem: 'broken',
      line: 1,
    })
    expect(readImport('TY  - JOUR\nER  - ')).to.deep.equal({ problem: 'empty' })
  })

  it('makes keys that nobody has', function () {
    const files = [
      {
        path: 'a.bib',
        isLoaded: true,
        entries: [{ key: 'Verma2021rain', doi: '', work: '' }],
      },
    ]
    expect(prepare(read(RIS + RIS), files).map(({ key }) => key)).to.deep.equal(
      ['verma2021rainb', 'rao2019long', 'verma2021rainc', 'rao2019longb']
    )
    const taken = new Set(
      ['a', ...'bcdefghijklmnopqrstuvwxyz'].map((c, i) => (i ? `a${c}` : 'a'))
    )
    expect(freeKey('a', taken)).to.equal('a-2')
  })

  it('knows sources that are there already', function () {
    const files = [
      {
        path: 'a.bib',
        isLoaded: true,
        entries: [
          { key: 'old', doi: '10.1016/j.jhydrol.2021.1', work: '' },
          { key: 'deep', doi: '', work: 'deeplearningforindia|2020' },
        ],
      },
    ]
    expect(
      prepare(read(RIS), files).map(({ already }) => already)
    ).to.deep.equal(['old', null])
    expect(prepare(read(SCHOLAR), files)[0].already).to.equal('deep')
    expect(prepare(read(RIS + RIS), [])[2].already).to.equal('verma2021rain')
  })

  it('makes a key for names without Latin letters', function () {
    const [{ key }] = prepare(
      read('TY  - BOOK\nAU  - शर्मा, रवि\nTI  - हिन्दी\nPY  - 2011\nER  - '),
      []
    )
    expect(key).to.equal('source2011')
  })

  it('escapes what TeX reads as something else', function () {
    expect(escapeBib('a_b & 5% #1 $x {y} \\z')).to.equal(
      'a\\_b \\& 5\\% \\#1 \\$x \\{y\\} \\textbackslash{}z'
    )
    expect(escapeBib('<i>E. coli</i> in H<sub>2</sub>O &amp; x < y')).to.equal(
      '\\emph{E. coli} in H\\textsubscript{2}O \\& x $<$ y'
    )
    expect(escapeBib('<i>open')).to.equal('\\emph{open}')
    expect(escapeBib('10^6 ~5 \u03b1-helix \u2265 2')).to.equal(
      '10\\textasciicircum{}6 \\textasciitilde{}5 $\\alpha$-helix $\\geq$ 2'
    )
  })

  it('never writes a lone brace, which would swallow the next entries', function () {
    for (const title of ['Sets { and more', 'Sets } and more', 'a } b { c']) {
      const chosen = prepare(
        read(`TY  - JOUR\nAU  - Rao, A\nTI  - ${title}\nPY  - 2020\nER  - `),
        []
      )
      const whole = `${additionTo('', chosen, [])}\n@misc{next, title={X}}\n`
      expect(readBib(whole, '').map(({ key }) => key)).to.have.length(2)
      expect(parseBib(whole)).to.have.length(2)
    }
  })

  it('writes entries that both readers read again', function () {
    for (const source of [RIS, NBIB, SCHOLAR]) {
      const chosen = prepare(read(source), [])
      const before = '@misc{x, title={X}}'
      const whole = before + additionTo(before, chosen, [])
      expect(
        parseBib(whole).filter(({ kind }) => kind === 'entry')
      ).to.have.length(chosen.length + 1)
      const again = readBib(whole, 'a.bib')
      expect(again.map(({ key }) => key)).to.deep.equal([
        'x',
        ...chosen.map(({ key }) => key),
      ])
      expect(again.every(({ isOpen }) => !isOpen)).to.equal(true)
      expect(whole).to.match(/\}\}\n\n@/)
      expect(whole.endsWith('}\n')).to.equal(true)
    }
  })
})
