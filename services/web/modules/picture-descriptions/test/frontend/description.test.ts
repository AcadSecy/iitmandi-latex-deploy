import { expect } from 'chai'
import {
  adviceFor,
  commandEnd,
  descriptionLatex,
  readDescription,
  withDescription,
  type Description,
} from '../../frontend/js/description'

const A: Description = { alt: 'A red line' }

describe('the description of a picture', function () {
  it('is read from the options', function () {
    const cases: [string, Description][] = [
      ['\\includegraphics{a}', null],
      ['\\includegraphics[width=3cm]{a}', null],
      [
        '\\includegraphics[width=3cm, alt={A red, line}]{a}',
        { alt: 'A red, line' },
      ],
      ['\\includegraphics [alt=Short,width=3cm]{a}', { alt: 'Short' }],
      [
        '\\includegraphics<2>[alt={50\\% \\& a\\_b\n   \\lbrack{}x\\rbrack{}}]{a}',
        { alt: '50% & a_b [x]' },
      ],
      ['\\includegraphics[artifact]{a}', 'decoration'],
      ['\\includegraphics[alt={}]{a}', null],
      ['\\includegraphics[% alt={old}\n width=3cm]{a}', null],
      ['\\begin{tikzpicture}[scale=2, alt={A circle}]', { alt: 'A circle' }],
      ['\\begin{tikzpicture}\n  [every node/.style={alt=x}]', null],
      ['\\begin{tikzpicture}', null],
    ]
    for (const [source, description] of cases) {
      expect(readDescription(source), source).to.deep.equal(description)
    }
  })

  it('is written, and nothing else changes', function () {
    const cases: [string, Description, string][] = [
      ['\\includegraphics{a}', A, '\\includegraphics[alt={A red line}]{a}'],
      ['\\includegraphics[]{a}', A, '\\includegraphics[alt={A red line}]{a}'],
      [
        '\\includegraphics[width=3cm]{a}',
        A,
        '\\includegraphics[width=3cm, alt={A red line}]{a}',
      ],
      [
        '\\includegraphics[width=3cm,]{a}',
        A,
        '\\includegraphics[width=3cm, alt={A red line},]{a}',
      ],
      [
        '\\includegraphics[alt={Old},width=3cm]{a}',
        A,
        '\\includegraphics[alt={A red line},width=3cm]{a}',
      ],
      [
        '\\includegraphics[width=3cm, artifact]{a}',
        A,
        '\\includegraphics[width=3cm, alt={A red line}]{a}',
      ],
      [
        '\\includegraphics[width=3cm, alt={Old}]{a}',
        'decoration',
        '\\includegraphics[width=3cm, artifact]{a}',
      ],
      [
        '\\includegraphics[width=3cm, alt={Old}]{a}',
        null,
        '\\includegraphics[width=3cm]{a}',
      ],
      [
        '\\includegraphics[alt={Old}, width=3cm]{a}',
        null,
        '\\includegraphics[width=3cm]{a}',
      ],
      ['\\includegraphics[alt={Old}]{a}', null, '\\includegraphics{a}'],
      ['\\includegraphics{a}', null, '\\includegraphics{a}'],
      [
        '\\includegraphics[width=3cm % wide\n]{a}',
        A,
        '\\includegraphics[width=3cm, alt={A red line} % wide\n]{a}',
      ],
      [
        '\\includegraphics<1->[width=3cm]{a}',
        A,
        '\\includegraphics<1->[width=3cm, alt={A red line}]{a}',
      ],
      ['\\begin{tikzpicture}', A, '\\begin{tikzpicture}[alt={A red line}]'],
      [
        '\\begin{tikzpicture}[scale=2, every node/.style={draw, circle}]',
        A,
        '\\begin{tikzpicture}[scale=2, every node/.style={draw, circle}, alt={A red line}]',
      ],
    ]
    for (const [source, wanted, result] of cases) {
      expect(withDescription(source, wanted), source).to.equal(result)
    }
  })

  it('is the same again when it is read', function () {
    for (const alt of [
      '50% of R&D_1 #2 costs $5 [see {b}] ~5 a^^b',
      'तापमान बढ़ता है, फिर गिरता है',
      'It says “slow”',
      'Long words '.repeat(30).trim(),
    ]) {
      for (const source of [
        '\\includegraphics{a}',
        '\\includegraphics[width=0.8\\linewidth]{figures/a}',
        '\\includegraphics[alt={Old one},angle=3]{a}',
        '\\begin{tikzpicture}[scale=2]',
      ]) {
        const next = withDescription(source, { alt }, '  ')!
        expect(readDescription(next), next).to.deep.equal({ alt })
        for (const line of next.split('\n')) {
          expect(line.length, line).to.be.below(101)
        }
      }
    }
  })

  it('gets its own lines when it is long', function () {
    expect(
      withDescription(
        '\\includegraphics[width=\\linewidth]{a}',
        {
          alt: 'The temperature rises from 20 to 80 degrees within ten minutes and then stays',
        },
        '  '
      )
    ).to.equal(
      '\\includegraphics[width=\\linewidth,\n    alt={The temperature rises from 20 to 80 degrees within ten minutes and then\n      stays}]{a}'
    )
    expect(
      withDescription(
        '\\includegraphics[\n  width=2cm, % keep width\n  alt={Old}\n]{a}',
        null
      )
    ).to.equal('\\includegraphics[\n  width=2cm % keep width\n]{a}')
    expect(
      withDescription(
        '\\includegraphics[\n  alt={Old}, % alt comment\n  width=2cm\n]{a}',
        null
      )
    ).to.equal('\\includegraphics[\n   % alt comment\n  width=2cm\n]{a}')
    expect(
      withDescription(
        '\\includegraphics[alt={First}, % keep\n  width=2cm, alt={Second}]{a}',
        A
      )
    ).to.equal('\\includegraphics[ % keep\n  width=2cm, alt={A red line}]{a}')
  })

  it('escapes quotes and special characters', function () {
    expect(descriptionLatex('a "b" 5% & ~1')).to.equal(
      'a “b” 5\\% \\& \\string~1'
    )
  })

  it('knows where the command ends', function () {
    const end = (text: string) => text.slice(0, commandEnd(text, 0))
    expect(end('\\includegraphics[a=[x]]{b} c')).to.equal(
      '\\includegraphics[a=[x]]{b}'
    )
    expect(end('\\begin{tikzpicture}[a] \\draw')).to.equal(
      '\\begin{tikzpicture}[a]'
    )
    expect(commandEnd('\\includegraphics[', 0)).to.equal(-1)
  })
})

describe('the advice', function () {
  const advice = (text: string) =>
    adviceFor(text, {
      caption: 'Temperature of the oven over time',
      name: 'figures/oven-curve.png',
    })
  it('is about the usual mistakes', function () {
    expect(advice('')).to.deep.equal([])
    expect(advice('Temperature of the oven over time.')).to.deep.equal([
      'caption',
    ])
    expect(advice('oven-curve')).to.deep.equal(['file'])
    expect(advice('IMG_2041.jpg')).to.deep.equal(['file'])
    expect(advice('Image of a curve that rises to 80 degrees')).to.deep.equal([
      'image-of',
    ])
    expect(advice('A curve')).to.deep.equal(['short'])
    expect(advice('x \\alpha rises over the whole time')).to.deep.equal([
      'backslash',
    ])
    expect(advice('The value of $x$ rises all the time')).to.deep.equal([
      'formula',
    ])
    expect(advice('word '.repeat(70))).to.deep.equal(['long'])
    expect(
      advice('The oven heats from 20 to 80 degrees in ten minutes, then stays')
    ).to.deep.equal([])
  })
})
