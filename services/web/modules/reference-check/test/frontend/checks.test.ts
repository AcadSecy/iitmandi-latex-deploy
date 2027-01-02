import { expect } from 'chai'
import {
  checkNames,
  checkPages,
  checkReferences,
  checkYear,
  Finding,
  missingFields,
  nearestKey,
  normalDoi,
  Report,
} from '../../frontend/js/checks'
import { sentenceAround } from '../../frontend/js/cites'
import { readBib } from '../../frontend/js/read-bib'
import { files } from './samples'

const entry = (text: string) => readBib(text, 'a.bib')[0]

describe('check references: one entry', function () {
  const missing = (text: string) => missingFields(entry(text))

  it('knows what each kind needs', function () {
    expect(
      missing('@article{a, author={A}, title={T}, year=2020}')
    ).to.deep.equal({
      required: ['journal|journaltitle'],
      nice: ['volume', 'pages|eid|number|doi'],
    })
    expect(
      missing('@book{a, editor={A}, title={T}, date={2020-01}, publisher={}}')
        .required
    ).to.deep.equal(['publisher'])
    expect(missing('@mastersthesis{a}').required).to.deep.equal([
      'author',
      'title',
      'school|institution',
      'year|date',
    ])
    expect(missing('@misc{a, title={T}, url={u}, year=2020}')).to.deep.equal({
      required: [],
      nice: [],
    })
  })

  it('takes fields from the proceedings that a paper belongs to', function () {
    const parent = entry('@proceedings{p, title={Proc}, year=2020}')
    expect(
      missingFields(entry('@inproceedings{a, author={A}, title={T}}'), parent)
        .required
    ).to.deep.equal([])
  })

  it('looks at the year', function () {
    const why = (year: string) =>
      checkYear(entry(`@misc{a, year={${year}}}`), 2027)?.why ?? null
    expect(why('2020')).to.equal(null)
    expect(why('2028')).to.equal(null)
    expect(why('2029')).to.equal('future')
    expect(why('202')).to.equal('no-year')
    expect(why('20200')).to.equal('no-year')
    expect(why('1020')).to.equal('old')
    expect(why('in press')).to.equal(null)
    expect(why('2020a')).to.equal(null)
    expect(checkYear(entry('@misc{a, date={2019-05/2020-06}}'), 2027)).to.equal(
      null
    )
    expect(checkYear(entry('@misc{a}'), 2027)).to.equal(null)
  })

  it('looks at the pages', function () {
    expect(checkPages('12--15')).to.equal(null)
    expect(checkPages('12-15')).to.equal(null)
    expect(checkPages('e1234')).to.equal(null)
    expect(checkPages('S1--S9, 20')).to.equal(null)
    expect(checkPages('iv--xii')).to.equal(null)
    expect(checkPages('1123--30')).to.deep.equal({
      why: 'short',
      better: '1123--1130',
    })
    expect(checkPages('130--123')).to.deep.equal({ why: 'backwards' })
    expect(checkPages('1130--29')).to.deep.equal({ why: 'backwards' })
    expect(checkPages('pp. 12–15')).to.deep.equal({
      why: 'sign',
      better: '12–15',
    })
    expect(checkPages('12--')).to.deep.equal({ why: 'half' })
  })

  it('looks at the names', function () {
    const better = (names: string) => {
      const result = checkNames(names)
      return result && (result.better ?? 'unclear')
    }
    expect(better('Rao, A. and Iyer, B.')).to.equal(null)
    expect(
      better('van der Berg, Jan and {Indian Space Research, and Co}')
    ).to.equal(null)
    expect(better('King, Jr., Martin Luther')).to.equal(null)
    expect(better('Asha Rao, Ravi Iyer, Neha Negi')).to.equal(
      'Asha Rao and Ravi Iyer and Neha Negi'
    )
    expect(better('Asha Rao, Ravi Iyer and Neha Negi')).to.equal(
      'Asha Rao and Ravi Iyer and Neha Negi'
    )
    expect(better('A. Rao, B. Iyer and C. Negi')).to.equal(
      'A. Rao and B. Iyer and C. Negi'
    )
    expect(better('Rao, A., Iyer, B. C.')).to.equal('Rao, A. and Iyer, B. C.')
    expect(better('Rao, A.; Iyer, B.')).to.equal('Rao, A. and Iyer, B.')
    expect(better('Rao, A. et al.')).to.equal('Rao, A. and others')
    expect(better('Rao, Asha, Iyer, Ravi')).to.equal('unclear')
  })

  it('never makes two people of one with a long name', function () {
    const better = (names: string) => checkNames(names)?.better
    // two people, or one: nobody can tell
    expect(checkNames('García Márquez, Gabriel José')).to.deep.equal({
      better: undefined,
    })
    for (const names of [
      'de la Cruz, Maria Elena',
      'García Márquez, Gabriel José and Rao, A.',
      'García Márquez, Gabriel José and Mora Vega, Juan Luis',
      '{van der Berg}, Jan Peter',
    ]) {
      expect(checkNames(names), names).to.equal(null)
    }
    expect(better('{Foo; Bar Ltd.} and Rao, A.')).to.equal(undefined)
    expect(better('{A; B}; {C, D and E}; Rao, A. et al.')).to.equal(
      '{A; B} and {C, D and E} and Rao, A. and others'
    )
  })

  it('compares DOIs and keys', function () {
    expect(normalDoi('https://doi.org/10.1000/ABC.1')).to.equal('10.1000/abc.1')
    expect(normalDoi('doi: 10.1000/a\\_b.')).to.equal('10.1000/a_b')
    expect(nearestKey('roa2020', ['iyer2019', 'rao2020'])).to.equal('rao2020')
    expect(nearestKey('abc', ['xyz'])).to.equal(null)
  })
})

describe('check references: the sentence of a citation', function () {
  const around = (text: string) => {
    const from = text.indexOf('@')
    const { start, end } = sentenceAround(text, from, from + 1)
    return text.slice(start, end).trim()
  }
  it('goes from one full stop to the next', function () {
    expect(around('One. Two is @ here. Three.')).to.equal('Two is @ here.')
    expect(around('See Fig. 3 by Rao et al. @ now. End.')).to.equal(
      'See Fig. 3 by Rao et al. @ now.'
    )
    expect(around('It rained. @ Next day.')).to.contain('It rained. @')
    expect(around('\\section{A b}\nText @\n\nMore')).to.equal('Text @')
    expect(around('\\item First @ one \\item Second')).to.equal('First @ one')
    expect(around('वर्षा हुई। नदी @ बढ़ी। अंत')).to.equal('नदी @ बढ़ी।')
  })
})

describe('check references: the whole project', function () {
  let report: Report
  before(async function () {
    report = await checkReferences(files(), 'main.tex', 2027)
  })
  const of = (kind: Finding['kind']) =>
    report.findings.filter(finding => finding.kind === kind)

  it('finds cited keys that no .bib file has, with the key that was meant', function () {
    expect(
      of('not-in-bib').map(({ key, place, others }) => [
        key,
        place.line,
        others,
      ])
    ).to.deep.equal([
      [
        'missing2021',
        8,
        [{ key: 'missing2021', place: { path: 'old.bib', line: 1 } }],
      ],
      [
        'Rao2020',
        13,
        [{ key: 'rao2020', place: { path: 'refs.bib', line: 3 } }],
      ],
    ])
  })

  it('finds what is wrong in the entries', function () {
    expect(
      of('same-key').map(({ key, place }) => [key, place.line])
    ).to.deep.equal([['rao2020', 25]])
    expect(of('type')[0]).to.include({ now: '@artcle', better: 'article' })
    expect(of('missing').map(({ key, fields }) => [key, fields])).to.deep.equal(
      [['iyer2019', ['booktitle']]]
    )
    expect(of('names')[0].better).to.equal(undefined)
    expect(of('year').map(({ key, why }) => [key, why])).to.deep.equal([
      ['negi2018', 'future'],
    ])
    expect(of('pages').map(({ key, why }) => [key, why])).to.deep.equal([
      ['rao2020', 'backwards'],
      ['again', 'sign'],
    ])
    expect(of('shouting')[0].better).to.equal(
      'Landslides in the {Himalaya} using {GPS} data'
    )
    expect(of('small').map(({ key, words }) => [key, words])).to.deep.equal([
      ['rao2020', ['Kullu']],
      ['again', ['DNA', 'Kullu']],
    ])
  })

  it('finds the same work under two keys', function () {
    expect(of('twice')).to.have.length(1)
    expect(of('twice')[0]).to.include({ key: 'rao2020', why: 'doi' })
    expect(of('twice')[0].others![0].key).to.equal('again')
  })

  it('finds sources that are never cited', function () {
    expect(of('never-cited').map(({ key }) => key)).to.deep.equal(['again'])
  })

  it('shows every sentence that cites a source', function () {
    const cites = report.sources.find(({ key }) => key === 'rao2020')!.cites
    expect(cites.map(({ place, sentence }) => [place, sentence])).to.deep.equal(
      [
        [
          { path: 'main.tex', line: 6 },
          [
            'They cost lives, as Rao et al. ',
            'rao2020',
            ' show for the Beas valley.',
          ],
        ],
        [
          { path: 'chapters/two.tex', line: 1 },
          ['The DNA was clear ', 'rao2020', '.'],
        ],
      ]
    )
    const negi = report.sources.find(({ key }) => key === 'negi2018')!
    expect(negi.cites).to.have.length(1)
    expect(report.citeCount).to.equal(5)
  })

  it('knows which .bib files the document loads', function () {
    expect(
      report.files.map(({ path, isLoaded }) => [path, isLoaded])
    ).to.deep.equal([
      ['old.bib', false],
      ['refs.bib', true],
    ])
  })

  it('reads \\bibitem lists', async function () {
    const report = await checkReferences(
      new Map([
        [
          'main.tex',
          '\\documentclass{article}\\begin{document}A \\cite{a,c}.\\begin{thebibliography}{9}\n\\bibitem{a} Rao, \\emph{Rain}.\n\\bibitem[B]{b} Iyer.\n\\end{thebibliography}\\end{document}',
        ],
      ]),
      null,
      2027
    )
    expect(report.findings.map(({ kind, key }) => [kind, key])).to.deep.equal([
      ['not-in-bib', 'c'],
      ['never-cited', 'b'],
    ])
    expect(report.sources.map(({ title }) => title)).to.deep.equal([
      'Rao, Rain.',
      'Iyer.',
    ])
  })

  it('leaves the capitals to biblatex, and knows \\nocite{*}', async function () {
    const report = await checkReferences(
      new Map([
        [
          'main.tex',
          '\\documentclass{article}\\usepackage{biblatex}\\addbibresource{a.bib}\\begin{document}\\nocite{*}\\end{document}',
        ],
        ['a.bib', '@misc{a, title={DNA in India}, url={u}, year=2020}'],
      ]),
      null,
      2027
    )
    expect(report.findings).to.deep.equal([])
  })

  it('checks a .bib file without a document', async function () {
    const report = await checkReferences(
      new Map([['a.bib', '@misc{a}']]),
      null,
      2027
    )
    expect(report.hasDocument).to.equal(false)
    expect(report.findings.map(({ kind }) => kind)).to.deep.equal([
      'missing',
      'nice',
    ])
    expect((await checkReferences(new Map(), null, 2027)).files).to.deep.equal(
      []
    )
  })

  it('stays quick with a large project', async function () {
    this.timeout(20000)
    const many = files()
    for (let i = 0; i < 100; i++) {
      many.set(
        `chapters/c${i}.tex`,
        `A sentence about rain \\cite{k${i}}. More words follow here.\n`.repeat(
          60
        )
      )
    }
    many.set(
      'main.tex',
      files()
        .get('main.tex')!
        .replace(
          '\\nocite',
          Array.from({ length: 100 }, (_, i) => `\\input{chapters/c${i}}`).join(
            '\n'
          ) + '\\nocite'
        )
    )
    many.set(
      'refs.bib',
      Array.from(
        { length: 2000 },
        (_, i) =>
          `@article{k${i}, author={Rao, A.}, title={About the DNA of plant number ${i}}, journal={J}, year=2020, volume=1, pages={1--2}}`
      ).join('\n')
    )
    const started = performance.now()
    const report = await checkReferences(many, 'main.tex', 2027)
    expect(report.citeCount).to.equal(6005)
    expect(performance.now() - started).to.be.lessThan(5000)
  })

  it('handles repeated unclosed package options quickly', async function () {
    const started = performance.now()
    const bad = new Map([
      [
        'main.tex',
        '\\documentclass{article}' +
          '\\usepackage['.repeat(40_000) +
          '\\begin{document}\\end{document}',
      ],
    ])
    const report = await checkReferences(bad, 'main.tex', 2027)
    expect(report.citeCount).to.equal(0)
    expect(performance.now() - started).to.be.lessThan(1000)
  })

  it('handles prototype entry types and literal private-use characters in author names', function () {
    expect(missingFields(entry('@constructor{k, title={T}}'))).to.deep.equal({
      required: [],
      nice: [],
    })
    expect(
      checkNames('Asha \ue000, Ravi Kumar, Neha Singh and {Group One}')
    ).to.deep.equal({
      better: 'Asha \ue000 and Ravi Kumar and Neha Singh and {Group One}',
    })
  })
})
