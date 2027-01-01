import { expect } from 'chai'
import {
  DESIGNS,
  findProblem,
  mergeFile,
  Plan,
  signersOf,
} from '../../frontend/js/designs'
import { missingLetters, needsUnicode, toTex } from '../../frontend/js/tex-text'
import { draftName, freeName } from '../../frontend/js/add-file'

const plan = (change: Partial<Plan> = {}): Plan => ({
  design: 'certificate',
  list: {
    heads: ['Name', 'Department', 'Rank'],
    rows: [
      ['Asha Verma', 'R&D 50%', 'First'],
      ['', 'nobody', ''],
      ['A_b #1 {x}', '[x]', '*'],
    ],
  },
  name: 0,
  rank: 2,
  below: [1],
  words: {
    organiser: 'Club & Co',
    title: 'Certificate',
    lead: 'This is for',
    text: 'of {{ department }} at 100% of {{Nothing}}',
    date: '',
    signers: 'Asha, Convener, Club\nRavi',
    event: 'Robots',
    from: 'Me',
    to: '{{name}}\n{{department}}',
    subject: 'Hello',
    letter: 'Dear {{name}},\n\nbye.',
    closing: 'Yours,\nMe',
  },
  colour: 'blue',
  logo: null,
  ...change,
})

const balance = (text: string) =>
  [...text.replace(/\\[{}\\%]/g, '').replace(/%.*/g, '')].reduce(
    (sum, c) => sum + (c === '{' ? 1 : c === '}' ? -1 : 0),
    0
  )
const listIn = (code: string) =>
  code.split('\\begin{document}\n')[1].split('\n\\end{document}')[0].split('\n')

describe('one for each name: empty fields', function () {
  it('can end a first line that is empty for somebody', function () {
    const base = plan()
    const code = mergeFile({
      ...base,
      design: 'letter',
      words: {
        ...base.words,
        from: '{{department}}\nMandi',
        letter: '{{department}}\nline two\n\n{{name}}',
        closing: '{{name}}\nMe',
      },
    })
    // three first lines; a paragraph of one line ends by itself
    expect(code.split('\\leavevmode #').length - 1).to.equal(3)
  })
})

describe('one for each name: words in LaTeX', function () {
  it('prints every sign as it was typed', function () {
    expect(toTex('50% & a_b #1 $5 {x} \\ ~ ^')).to.equal(
      '50\\% \\& a\\_b \\#1 \\$5 \\{x\\} \\textbackslash{} \\textasciitilde{} \\textasciicircum{}'
    )
    expect(toTex('[a] * b')).to.equal('{[}a] * b')
    expect(toTex('₹500')).to.equal('\\rupee{}500')
  })

  it('marks the words of other scripts', function () {
    expect(toTex('Dr. रवि कुमार & ரவி')).to.equal(
      'Dr. \\hindi{रवि कुमार} \\& \\tamil{ரவி}'
    )
    expect(needsUnicode('José “Müller” – ₹5')).to.equal(false)
    expect(needsUnicode('रवि')).to.equal(true)
    expect(missingLetters('रवि 中 é 😀')).to.deep.equal(['中', '😀'])
  })
})

describe('one for each name: the files', function () {
  it('has one line for each person with a name', function () {
    expect(listIn(mergeFile(plan()))).to.deep.equal([
      '\\certificate{Asha Verma}{R\\&D 50\\%}',
      '\\certificate{A\\_b \\#1 \\{x\\}}{{[}x]}',
    ])
    expect(listIn(mergeFile(plan({ design: 'rank' })))[0]).to.equal(
      '\\certificate{Asha Verma}{First}{R\\&D 50\\%}'
    )
  })

  it('puts the fields into the words, and leaves unknown ones', function () {
    const code = mergeFile(plan())
    expect(code).to.include('of #2 at 100\\% of \\{\\{Nothing\\}\\}')
  })

  for (const design of DESIGNS) {
    it(`writes tidy code for ${design}`, function () {
      for (const logo of [null, 'figures/club.png']) {
        const code = mergeFile(plan({ design, logo }))
        expect(balance(code)).to.equal(0)
        for (const line of code.split('\n')) {
          expect(line.length).to.be.at.most(100)
        }
        expect(code.includes('\\includegraphics')).to.equal(logo !== null)
        expect(code).to.match(/^[^%\n]*\\documentclass/m)
        // never signed for anybody
        expect(code).not.to.match(/iitmandi|IIT/i)
      }
    })
  }

  it('leaves room to sign', function () {
    const code = mergeFile(plan())
    expect(code).to.include('\\signature{Asha}{Convener, Club}')
    expect(code).to.include('\\signature{Ravi}{}')
    expect(signersOf('a\n\nb\nc\nd\ne')).to.have.length(4)
  })

  it('says that the Institute has to allow its name', function () {
    for (const design of ['certificate', 'rank', 'tags'] as const) {
      expect(mergeFile(plan({ design }))).to.include('you need its permission')
    }
  })

  it('loads the fonts that the names need', function () {
    const hindi = plan()
    hindi.list.rows.push(['रवि', '', ''])
    expect(mergeFile(hindi)).to.include('{Noto Serif Devanagari}')
    expect(mergeFile(hindi)).not.to.include('Renderer')
    expect(mergeFile({ ...hindi, isLua: true })).to.include('Renderer=HarfBuzz')
    expect(mergeFile(plan())).to.include('\\iftutex')
  })

  it('knows what is missing', function () {
    expect(findProblem(plan())).to.equal(null)
    expect(findProblem(plan({ list: { heads: [], rows: [] } }))?.kind).to.equal(
      'no-rows'
    )
    expect(
      findProblem(plan({ list: { heads: ['a'], rows: [['']] } }))?.kind
    ).to.equal('no-names')
    const heads = Array.from({ length: 11 }, (_, i) => `c${i}`)
    const many = plan({ list: { heads, rows: [heads] } })
    many.words.text = heads.map(head => `{{${head}}}`).join(' ')
    expect(findProblem(many)?.kind).to.equal('too-many-fields')
  })

  it('writes 500 people in no time', function () {
    const rows = Array.from({ length: 500 }, (_, i) => [`Person ${i}`, 'x', ''])
    const started = performance.now()
    expect(
      listIn(mergeFile(plan({ list: { heads: ['Name', 'D', 'R'], rows } })))
    ).to.have.length(500)
    expect(performance.now() - started).to.be.lessThan(500)
  })
})

describe('adding a file: its name', function () {
  it('never takes one that is there', function () {
    expect(freeName(['main.tex'], 'letters.tex')).to.equal('letters.tex')
    expect(freeName(['Letters.tex', 'letters-2.tex'], 'letters.tex')).to.equal(
      'letters-3.tex'
    )
    expect(freeName(['handout'], 'handout')).to.equal('handout-2')
    expect(draftName('a-b.tex')).to.match(/^a-b-[a-z0-9]{10,}\.tex$/)
    expect(draftName('Certificates.TEX')).to.match(
      /^Certificates-[a-z0-9]{10,}\.TEX$/
    )
    expect(draftName('certificates')).to.match(/^certificates-[a-z0-9]{10,}$/)
  })
})
