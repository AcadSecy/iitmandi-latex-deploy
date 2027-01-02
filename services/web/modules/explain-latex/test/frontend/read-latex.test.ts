import { expect } from 'chai'
import { COMMANDS } from '../../frontend/js/content/commands'
import { ENVIRONMENTS, SIGNS } from '../../frontend/js/content/environments'
import {
  columns,
  explainValue,
  lengthInWords,
} from '../../frontend/js/content/values'
import { packageInfo } from '../../frontend/js/preamble-lines'
import {
  findAtCursor,
  findInSelection,
  Found,
  infoFor,
  ownDefinitions,
} from '../../frontend/js/read-latex'
import { lookUp } from '../../frontend/js/look-up'

const at = (marked: string) =>
  findAtCursor(marked.replace('¦', ''), marked.indexOf('¦'))
const names = (found: Found[]) => found.map(({ name }) => name)
const values = (found: Found) => found.values.map(({ text }) => text)

describe('explain this LaTeX: reading', function () {
  it('has a complete list', function () {
    expect(COMMANDS.length).to.be.greaterThan(250)
    expect(packageInfo.size).to.be.greaterThan(120)
    for (const list of [COMMANDS, ENVIRONMENTS, SIGNS]) {
      expect(new Set(list.map(([name]) => name)).size).to.equal(list.length)
      for (const [name, args, what, example, tip, pkg] of list) {
        expect(what, name).to.match(/^[A-Z].*\.$/)
        expect(example, name).to.not.equal('')
        if (tip)
          expect(tip, name).to.match(
            /^(?:[A-Z0-9%&\\#?[{]|plain|pmatrix|empty).*[.?]$/
          )
        if (pkg) expect(packageInfo.has(pkg), `${name}: ${pkg}`).to.equal(true)
        // only a star can go without an explanation
        for (const arg of args) {
          expect(arg, name).to.match(/^(?:\*|[om<(](?:#\w+)? \S)/)
        }
      }
    }
    for (const { name, what, tip, uses } of packageInfo.values()) {
      expect(what, name).to.match(/^[A-Z].*\.$/)
      if (tip) expect(tip, name).to.match(/\.$/)
      if (uses !== undefined) expect(uses.trim(), name).to.equal(uses)
    }
  })

  it('finds the command that the cursor is on or in', function () {
    for (const text of [
      '¦\\includegraphics[width=0.5\\textwidth]{plot}',
      '\\include¦graphics[width=0.5\\textwidth]{plot}',
      '\\includegraphics[wi¦dth=0.5\\textwidth]{plot}',
      '\\includegraphics[width=0.5\\textwidth]{pl¦ot}',
      '\\includegraphics[width=0.5\\textwidth]{plot}¦',
    ]) {
      const [found] = at(`Text ${text} more`)
      expect(found.name, text).to.equal('includegraphics')
      expect(values(found)).to.deep.equal(['width=0.5\\textwidth', 'plot'])
    }
  })

  it('goes from the inside to the outside', function () {
    const found = at(
      '\\begin{document}\n\\begin{figure}[ht]\n\\caption{A \\textbf{b¦old} word}\n\\end{figure}\n\\end{document}'
    )
    expect(names(found)).to.deep.equal(['textbf', 'caption', 'figure'])
    expect(found[2].source).to.equal('\\begin{figure}[ht]')
  })

  it('takes an environment from its start and its end', function () {
    const text = '\\begin{tabular}{l|r}\na & b \\\\\n\\end{tabular}\nText'
    const start = findAtCursor(text, 3)
    expect(start[0]).to.include({ kind: 'environment', name: 'tabular' })
    expect(values(start[0])).to.deep.equal(['l|r'])
    const end = findAtCursor(text, text.indexOf('\\end') + 2)
    expect(names(end)).to.deep.equal(['tabular'])
    expect(findAtCursor(text, text.length)).to.deep.equal([])
  })

  it('knows signs', function () {
    expect(names(at('a ¦& b \\\\'))).to.deep.equal(['&'])
    expect(names(at('a & b \\¦\\[2mm]'))).to.deep.equal(['\\\\'])
    expect(names(at('x_¦1'))).to.deep.equal(['_'])
    expect(names(at('so ¦$x$'))).to.deep.equal(['$'])
    expect(names(at('so $¦$x$$'))).to.deep.equal(['$$'])
    expect(names(at('50\\¦% of'))).to.deep.equal(['\\%'])
    expect(names(at('text % no \\textbf{¦x}'))).to.deep.equal(['%'])
  })

  it('leaves code and \\verb alone', function () {
    const code = at('\\begin{verbatim}\n\\textbf{¦x}\n\\end{verbatim}\nAfter')
    expect(names(code)).to.deep.equal(['verbatim'])
    expect(names(at('\\verb|\\text¦bf{x}| y'))).to.deep.equal([])
    expect(
      names(at('\\begin{verbatim}\n\\begin{figure}\n\\end{verbatim}\nAf¦ter'))
    ).to.deep.equal([])
  })

  it('reads commands that nobody knows', function () {
    const [found] = at('\\my¦thing[a]{b} {c}')
    expect(found.name).to.equal('mything')
    expect(values(found)).to.deep.equal(['a', 'b', 'c'])
    expect(infoFor('command', 'mything')).to.equal(undefined)
  })

  it('reads stars, angle brackets and arguments without braces', function () {
    expect(values(at('\\sec¦tion*{One}')[0])).to.deep.equal(['*', 'One'])
    expect(values(at('\\fr¦ac12')[0])).to.deep.equal(['1', '2'])
    expect(values(at('\\cmidrule¦(lr){2-3}')[0])).to.deep.equal(['lr', '2-3'])
    expect(values(at('\\setl¦ength\\parindent{0pt}')[0])).to.deep.equal([
      '\\parindent',
      '0pt',
    ])
    expect(at('\\begin{align¦*}\na\n\\end{align*}')[0].name).to.equal('align*')
    expect(infoFor('environment', 'gather*')!.name).to.equal('gather')
  })

  it('does not take the next word for the title of a slide', function () {
    expect(
      values(at('\\beg¦in{frame}\n  \\frametitle{A}\n\\end{frame}')[0])
    ).to.deep.equal([])
    expect(
      values(at('\\beg¦in{frame}[fragile]{A}\nText\n\\end{frame}')[0])
    ).to.deep.equal(['fragile', 'A'])
  })

  it('reads all the options before the braces', function () {
    expect(values(at('\\ci¦te[see][p.~4]{rao}')[0])).to.deep.equal([
      'see',
      'p.~4',
      'rao',
    ])
    expect(values(at('\\par¦box[t][3cm][c]{4cm}{a}')[0])).to.deep.equal([
      't',
      '3cm',
      'c',
      '4cm',
      'a',
    ])
  })

  it('does not fail with broken text', function () {
    for (const text of [
      '\\textbf{¦a',
      '\\begin{¦',
      '\\begin{a}¦\\begin{b}\\end{a}',
      '\\¦',
      '¦',
      '{¦}}}',
      '\\includegraphics[¦width=',
      '\\begin{figure}\nno end ¦',
    ]) {
      expect(() => at(text), text).to.not.throw()
    }
    expect(names(at('\\begin{figure}\nno end ¦'))).to.deep.equal(['figure'])
  })

  it('lists what is in a selection once', function () {
    const text =
      '\\textbf{a} \\textbf{b} $x^2$ \\begin{itemize}\\item a\\end{itemize} \\emph{z}'
    const found = findInSelection(text, 0, text.indexOf(' \\emph'))
    expect(names(found)).to.deep.equal(['textbf', '$', '^', 'itemize', 'item'])
  })

  it('is fast in a long file', function () {
    const text = `${'Some \\textbf{words} and $x_1$ here.\n'.repeat(12000)}\\cite{a}`
    const started = performance.now()
    findAtCursor(text, text.length - 3)
    expect(performance.now() - started).to.be.lessThan(1500)
  })

  it('finds what the project makes itself', function () {
    const own = ownDefinitions(
      new Map([
        [
          'main.tex',
          '% \\newcommand{\\no}{x}\n\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand\\half[1]{\\frac{#1}{2}}\n\\def\\x#1{a}\n\\newtheorem{satz}{Satz}[section]\n\\DeclareMathOperator*{\\argmax}{argmax}',
        ],
        ['data.csv', '\\newcommand{\\bad}{}'],
      ])
    )
    expect([...own.keys()]).to.deep.equal([
      '\\R',
      '\\half',
      '\\x',
      'satz',
      '\\argmax',
    ])
    expect(own.get('\\half')).to.deep.equal({
      source: '\\newcommand\\half[1]{\\frac{#1}{2}}',
      path: 'main.tex',
      line: 3,
    })
    expect(own.get('\\x')!.source).to.equal('\\def\\x#1{a}')
  })
})

describe('explain this LaTeX: values', function () {
  it('says a length in words', function () {
    expect(lengthInWords('0.8\\linewidth')).to.equal(
      '80 percent of the width of the line'
    )
    expect(lengthInWords('\\textwidth')).to.equal('the width of the text')
    expect(lengthInWords('2.5cm')).to.equal('2.5 centimetres')
    expect(lengthInWords('-3 mm')).to.equal('-3 millimetres')
    expect(lengthInWords('!')).to.equal('the size that fits')
    expect(lengthInWords('\\dimexpr 1cm')).to.equal(null)
    expect(lengthInWords('wide')).to.equal(null)
  })

  it('explains the options of a picture', function () {
    expect(
      explainValue('graphics', 'width=0.5\\textwidth, angle=90,clip,foo=1')
    ).to.deep.equal([
      {
        code: 'width=0.5\\textwidth',
        about: 'how wide the picture is: 50 percent of the width of the text',
      },
      { code: 'angle=90', about: 'turned by 90 degrees, against the clock' },
      { code: 'clip', about: 'hides what trim cuts off' },
      { code: 'foo=1', about: '' },
    ])
  })

  it('explains columns one by one', function () {
    expect(
      columns('|l|p{3cm}@{}*{2}{c}S[x=1]').map(({ code }) => code)
    ).to.deep.equal(['|', 'l', '|', 'p{3cm}', '@{}', '*{2}{c}', 'S[x=1]'])
    expect(columns('p{3cm}')[0].about).to.equal(
      'a column with lines that break, as wide as 3 centimetres, lined up at the top'
    )
    for (const odd of ['p{', '*{', '{', '\\', '>{\\bf', 'S[']) {
      expect(() => columns(odd)).to.not.throw()
    }
  })

  it('explains the document class and the places', function () {
    expect(explainValue('class', '12pt,a4paper')[0].about).to.equal(
      'letters with a size of 12 points'
    )
    expect(explainValue('place', '!htb')).to.have.length(4)
    expect(explainValue('package', 'margin=2cm', 'geometry')[0].about).to.equal(
      'all four margins: 2 centimetres'
    )
    expect(
      explainValue('package', 'constructor', 'geometry')[0].about
    ).to.equal('')
  })

  it('looks things up', function () {
    expect(lookUp('\\textbf')[0]).to.include({
      kind: 'command',
      name: 'textbf',
    })
    expect(lookUp('figure')[0].name).to.equal('figure')
    expect(lookUp('\\begin{figure}')[0].name).to.equal('figure')
    expect(lookUp('geometry').map(({ kind }) => kind)).to.include('package')
    expect(lookUp('hyperreff')[0].name).to.equal('hyperref')
    expect(lookUp('bold').map(({ name }) => name)).to.include('textbf')
    expect(lookUp('')).to.deep.equal([])
    expect(lookUp('qqqzzz')).to.deep.equal([])
  })
})
