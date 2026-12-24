import { expect } from 'chai'
import {
  TidyError,
  applyChanges,
  onlyLeadingWhitespaceChanged,
  tidyIndentation,
  TidyOptions,
} from '../../frontend/js/tidy-indentation'
import {
  CODE,
  CODE_TIDY,
  COMMENTS,
  COMMENTS_TIDY,
  GROUPS,
  GROUPS_TIDY,
  MATH,
  MATH_TIDY,
  NESTED,
  NESTED_TIDY,
  TABULAR,
  TABULAR_TIDY,
  VERBATIM,
  VERBATIM_TIDY,
} from './fixtures/messy-files'

const tidy = (text: string, options?: TidyOptions) =>
  applyChanges(text, tidyIndentation(text, options).changes)

const block = (text: string, begin: string, end: string) =>
  text.slice(text.indexOf(begin), text.indexOf(end) + end.length)

describe('tidyIndentation', function () {
  const fixtures = {
    'nested itemize in a figure in a minipage': [NESTED, NESTED_TIDY],
    'a verbatim block': [VERBATIM, VERBATIM_TIDY],
    'a tabular': [TABULAR, TABULAR_TIDY],
    comments: [COMMENTS, COMMENTS_TIDY],
    math: [MATH, MATH_TIDY],
    'groups that span lines': [GROUPS, GROUPS_TIDY],
    'code and literal arguments': [CODE, CODE_TIDY],
  }

  for (const [name, [messy, expected]] of Object.entries(fixtures)) {
    describe(name, function () {
      it('indents one step per level', function () {
        expect(tidy(messy)).to.equal(expected)
      })

      it('changes only whitespace at the start of lines', function () {
        expect(onlyLeadingWhitespaceChanged(messy, tidy(messy))).to.equal(true)
      })

      it('changes nothing when tidied again', function () {
        expect(tidyIndentation(expected).changes).to.deep.equal([])
      })
    })
  }

  it('leaves a verbatim block byte for byte as it was', function () {
    const after = tidy(VERBATIM)
    expect(block(after, '\\begin{verbatim}', '\\end{verbatim}')).to.equal(
      block(VERBATIM, '\\begin{verbatim}', '\\end{verbatim}')
    )
  })

  it('leaves comment lines as they were', function () {
    const after = tidy(COMMENTS).split('\n')
    expect(after[1]).to.equal('% a comment line stays where it is')
    expect(after[2]).to.equal('      %   and so does this one')
  })

  it('lists each changed line with its text before and after', function () {
    const { lines } = tidyIndentation(TABULAR)
    expect(lines[0]).to.deep.equal({
      number: 2,
      before: '\\centering',
      after: '    \\centering',
    })
    expect(lines.map(line => line.number)).to.deep.equal([
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ])
  })

  it('indents with tabs when the indent unit is a tab', function () {
    expect(tidy(TABULAR, { indentUnit: '\t' })).to.equal(
      TABULAR_TIDY.replace(/ {4}/g, '\t')
    )
  })

  it('moves math lines with tabs by whole columns', function () {
    const text = '\\begin{itemize}\n\\item $a\n  b$\n\\end{itemize}'
    expect(tidy(text, { indentUnit: '\t', tabSize: 4 })).to.equal(
      '\\begin{itemize}\n\t\\item $a\n\t  b$\n\\end{itemize}'
    )
  })

  it('removes the spaces from blank lines', function () {
    expect(tidy('\\begin{center}\n   \nx\n\t\n\\end{center}')).to.equal(
      '\\begin{center}\n\n    x\n\n\\end{center}'
    )
  })

  it('does not indent the document environment', function () {
    expect(tidy('\\begin{document}\n  Hello\n\\end{document}')).to.equal(
      '\\begin{document}\nHello\n\\end{document}'
    )
  })

  it('indents lines inside an environment that starts after text', function () {
    expect(tidy('Text \\begin{center}\nx\n\\end{center} more')).to.equal(
      'Text \\begin{center}\n    x\n\\end{center} more'
    )
  })

  it('leaves environments defined as verbatim by the document alone', function () {
    const text = [
      '\\DefineVerbatimEnvironment{terminal}{Verbatim}{}',
      '\\newminted[pyblock]{python}{}',
      '\\begin{center}',
      '\\begin{terminal}',
      '  $ ls',
      '\\end{terminal}',
      '\\begin{pyblock}',
      '  x = 1',
      '\\end{pyblock}',
      '\\end{center}',
    ].join('\n')
    expect(tidy(text).split('\n').slice(3, 9)).to.deep.equal([
      '    \\begin{terminal}',
      '  $ ls',
      '\\end{terminal}',
      '    \\begin{pyblock}',
      '  x = 1',
      '\\end{pyblock}',
    ])
  })

  describe('a selection', function () {
    it('changes only the selected lines', function () {
      const after = tidy(NESTED, { fromLine: 6, toLine: 8 }).split('\n')
      const before = NESTED.split('\n')
      expect(after.slice(0, 5)).to.deep.equal(before.slice(0, 5))
      expect(after.slice(5, 8)).to.deep.equal(
        NESTED_TIDY.split('\n').slice(5, 8)
      )
      expect(after.slice(8)).to.deep.equal(before.slice(8))
    })

    it('ignores a problem after the selected lines', function () {
      const text = '\\begin{center}\nx\n\\end{center}\n\\begin{itemize}\n'
      expect(tidy(text, { fromLine: 1, toLine: 3 })).to.equal(
        '\\begin{center}\n    x\n\\end{center}\n\\begin{itemize}\n'
      )
    })
  })

  it('reads environments defined over several lines', function () {
    const definitions = [
      '\\NewDocumentEnvironment{note}{O{} m} % #1 options, {not a group',
      '{\\begin{quote}#2}',
      '{\\end{quote}}',
      '\\newenvironment{shell}[1][]',
      '{\\VerbatimEnvironment',
      '\\begin{Verbatim}[#1]}',
      '{\\end{Verbatim}}',
    ]
    const text = [
      ...definitions,
      '\\begin{note}{A}',
      'x',
      '\\end{note}',
      '\\begin{shell}',
      ' $ ls',
      '\\end{shell}',
    ]
    const after = tidy(text.join('\n')).split('\n')
    expect(after.map(line => line.trim())).to.deep.equal(
      text.map(line => line.trim())
    )
    expect(after[8]).to.equal('    x')
    // verbatim text stays as it is
    expect(after[11]).to.equal(' $ ls')
  })

  it('is not stopped by braces in text that LaTeX does not read', function () {
    const code = [
      '\\lstnewenvironment{py}{}{}',
      '\\begin{py}',
      '  d = {"a": 1  # $',
      '\\end{py}',
      '\\iffalse { \\fi',
      '\\begin{quote}',
    ]
    expect(tidy([...code, 'x', '\\end{quote}'].join('\n'))).to.equal(
      [...code, '    x', '\\end{quote}'].join('\n')
    )
  })

  it('reads text in maths and maths in it', function () {
    const text = '$a \\mbox{ for $b$ and }$\n\\begin{quote}\nx\n\\end{quote}'
    expect(tidy(text)).to.include('\n    x\n')
  })

  it('keeps verbatim environments defined with \\begin{verbatim} or bare \\verbatim', function () {
    for (const def of [
      '\\newenvironment{out}{\\begin{verbatim}}{\\end{verbatim}}',
      '\\newenvironment{out}{\\verbatim}{\\endverbatim}',
    ]) {
      const text = [def, '\\begin{out}', ' $ ls {', '\\end{out}'].join('\n')
      expect(tidy(text)).to.equal(text)
    }
  })

  it('does not unmask definitions inside comments or \\iffalse', function () {
    const text = [
      '\\begin{comment}',
      '\\NewDocumentEnvironment{foo}{m}{\\begin{quote} $ #1}{\\end{quote}}',
      '\\end{comment}',
      '\\iffalse',
      '\\NewDocumentEnvironment{bar}{m}{\\begin{quote} $ #1}{\\end{quote}}',
      '\\fi',
      '\\begin{quote}',
      'x',
      '\\end{quote}',
    ].join('\n')
    expect(tidy(text)).to.equal(text.replace('\nx\n', '\n    x\n'))
  })

  it('does not treat \\end{document} inside a definition as the end of the document', function () {
    const text = [
      '\\newcommand{\\stopnow}{\\end{document}}',
      '\\begin{document}',
      '\\begin{quote}',
      'x',
      '\\end{quote}',
      '\\end{document}',
    ].join('\n')
    expect(tidy(text)).to.equal(text.replace('\nx\n', '\n    x\n'))
  })

  it('tidies a file where the parser misses arguments it expected', function () {
    expect(
      tidy('\\begin{center}\n\\setlength\\parskip{6pt}\n\\end{center}')
    ).to.equal('\\begin{center}\n    \\setlength\\parskip{6pt}\n\\end{center}')
  })

  describe('braces or environments that do not match', function () {
    const problems: [string, string, number][] = [
      ['an environment that is not closed', 'a\n\\begin{figure}\nx\n', 2],
      ['an environment closed by another name', '\\begin{a}\nx\n\\end{b}', 1],
      [
        'environments closed in the wrong order',
        'x\n\\begin{a}\n\\begin{b}\nx\n\\end{a}\n\\end{b}',
        2,
      ],
      ['a stray closing brace', 'a\nb}\nc', 2],
      ['an \\end without a \\begin', 'x\n\\end{itemize}\n', 2],
      ['a brace that is never closed', 'x\n\\textbf{y\nz\n', 2],
      ['math that is never closed', 'x\n\\[ y\nz\n', 2],
    ]
    for (const [name, text, line] of problems) {
      it(`refuses ${name}, naming the line`, function () {
        expect(() => tidyIndentation(text))
          .to.throw(TidyError)
          .with.property('line', line)
      })
    }
  })
})

describe('onlyLeadingWhitespaceChanged', function () {
  it('accepts changes to spaces and tabs at line starts', function () {
    expect(onlyLeadingWhitespaceChanged('a\n  b\n', '  a\n\tb\n')).to.equal(
      true
    )
  })

  it('refuses any other change', function () {
    expect(onlyLeadingWhitespaceChanged('a b', 'a  b')).to.equal(false)
    expect(onlyLeadingWhitespaceChanged('a\nb', 'a\n\nb')).to.equal(false)
    expect(onlyLeadingWhitespaceChanged('a ', 'a')).to.equal(false)
  })
})
