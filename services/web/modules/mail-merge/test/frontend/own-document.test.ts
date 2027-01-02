import { expect } from 'chai'
import { fieldCommands, ownFile, readOwn } from '../../frontend/js/own-document'

const list = {
  heads: ['Name', 'Roll No.', 'नाम'],
  rows: [
    ['Asha & Co', 'B21', 'आशा'],
    ['', '', ''],
  ],
}
const wrap = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`

describe('one for each name: my own document', function () {
  it('finds the fields that LaTeX reads', function () {
    const read = readOwn(
      wrap(
        'Dear {{ name }} ({{roll no}}) {{Deep Learning}}\n% {{name}}\nagain {{NAME}}'
      ),
      list
    )
    expect(read).to.deep.equal({
      document: {
        columns: [0, 1],
        unknown: ['Deep Learning'],
        lines: [
          {
            number: 3,
            text: 'Dear {{ name }} ({{roll no}}) {{Deep Learning}}',
          },
          { number: 5, text: 'again {{NAME}}' },
        ],
      },
    })
  })

  it('says why a document cannot be used', function () {
    const problem = (source: string) => {
      const read = readOwn(source, list)
      return 'problem' in read ? read.problem : null
    }
    expect(problem('a chapter with {{name}}')).to.equal('not-main')
    expect(problem(wrap('hello'))).to.equal('no-fields')
    expect(problem(wrap('% {{name}}'))).to.equal('no-fields')
    expect(problem(wrap('{{name}} \\verb|x|'))).to.equal('verbatim')
    expect(
      problem(wrap('{{name}}\\begin{lstlisting}\na\n\\end{lstlisting}'))
    ).to.equal('verbatim')
    expect(problem(wrap('{{name}} \\textbf{x'))).to.equal('open-group')
    expect(problem(wrap('{{name}} } x {'))).to.equal('open-group')
    expect(problem(wrap('{{name}} \\} x \\{'))).to.equal(null)
  })

  it('prints the document once for each person', function () {
    const code = ownFile(
      wrap(
        '{{name}} \\newcommand{\\x}[1]{#1} 5\\# \\maketitle',
        '\\title{For {{name}}}\n'
      ),
      list,
      'quiz.tex'
    )!
    expect(code).to.include('\\title{For \\fieldName{}}')
    expect(code).to.include('\\fieldName{} \\newcommand{\\x}[1]{##1} 5\\#')
    expect(code).to.include('\\person{Asha \\& Co}\n\\end{document}')
    expect(code).to.include('\\titleagain')
    expect(code.match(/\\person\{/g)).to.have.length(2) // the comment too
    expect(code.match(/\\begin\{document\}/g)).to.have.length(1)
    expect(code).not.to.match(/\{\{\s*name/i)
  })

  it('adds fonts only when the document has none', function () {
    const code = ownFile(wrap('{{नाम}}'), list, 'a.tex')!
    expect(code).to.include('\\usepackage{fontspec}')
    expect(code).to.include('\\person{\\hindi{आशा}}')
    const own = ownFile(
      wrap(
        '{{नाम}}',
        '\\usepackage{fontspec}\\newfontfamily\\hindifont{X}\\newcommand{\\hindi}[1]{{\\hindifont #1}}\n'
      ),
      list,
      'a.tex'
    )!
    expect(own.match(/\{fontspec\}/g)).to.have.length(1)
    expect(own).not.to.include('Noto')
  })

  it('makes a command for every field', function () {
    const commands = fieldCommands(
      ['Name', 'name!', 'Roll No. 2', 'नाम', 'Prénom'],
      [0, 1, 2, 3, 4]
    )
    expect([...commands.values()]).to.deep.equal([
      '\\fieldName',
      '\\fieldNameX',
      '\\fieldRollNo',
      '\\fieldD',
      '\\fieldPrenom',
    ])
  })

  it('gives up when the document has changed', function () {
    expect(ownFile('gone', list, 'a.tex')).to.equal(null)
  })

  it('refuses more than nine fields and keeps newlines out of the comment header', function () {
    const tenHeads = Array.from({ length: 10 }, (_, i) => `C${i}`)
    const tenDoc = wrap(tenHeads.map(name => `{{${name}}}`).join(' '))
    expect(
      ownFile(
        tenDoc,
        { heads: tenHeads, rows: [tenHeads.map(() => 'x')] },
        'ten.tex'
      )
    ).to.equal(null)
    const code = ownFile(
      wrap('{{nameinputx}}'),
      { heads: ['Name\n\\input{x}%'], rows: [['Asha']] },
      'one.tex'
    )!
    expect(code).not.to.include('\n\\input{x}%')
  })
})
