import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import {
  inLiteralBlock,
  logoBlock,
  logoInsertion,
} from '../../frontend/js/logo-insertion'

const BLOCK = logoBlock('iitmandi-logo.jpg')

function insertAt(doc: string, cursor: number) {
  let text = doc
  const changes = logoInsertion(doc, cursor, 'iitmandi-logo.jpg')
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, change.from) + change.insert + text.slice(change.to)
  }
  return text
}

describe('IIT Mandi logo insertion', function () {
  const main =
    '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\n\\end{document}\n'

  it('loads graphicx and inserts the logo on an empty line', function () {
    const cursor = main.indexOf('\n\n') + 1
    expect(insertAt(main, cursor)).to.equal(
      `\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{graphicx}\n\\begin{document}\nHello\n${BLOCK}\n\n\\end{document}\n`
    )
  })

  it('puts the logo on lines of its own next to text', function () {
    const withGraphicx = main.replace('amsmath', 'graphicx')
    const end = withGraphicx.indexOf('Hello') + 'Hello'.length
    expect(insertAt(withGraphicx, end)).to.equal(
      withGraphicx.replace('Hello', `Hello\n${BLOCK}`)
    )
    const middle = withGraphicx.indexOf('Hello') + 2
    expect(insertAt(withGraphicx, middle)).to.equal(
      withGraphicx.replace('Hello', `He\n${BLOCK}\nllo`)
    )
  })

  it('moves a cursor in the preamble to the start of the document', function () {
    const withGraphicx = main.replace('amsmath', 'graphicx')
    expect(insertAt(withGraphicx, 0)).to.equal(
      withGraphicx.replace(
        '\\begin{document}\n',
        `\\begin{document}\n${BLOCK}\n`
      )
    )
  })

  it('moves a cursor after \\end{document} to just before it', function () {
    const withGraphicx = main.replace('amsmath', 'graphicx')
    expect(insertAt(withGraphicx, withGraphicx.length)).to.equal(
      withGraphicx.replace('\\end{document}', `${BLOCK}\n\\end{document}`)
    )
  })

  it('ignores a commented or second \\end{document}', function () {
    const doc =
      '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nA\\\\% \\end{document}\nB \\\\end{document}\nHello\n\\end{document}\nNotes\n% \\end{document}\n\\end{document}\n'
    expect(insertAt(doc, doc.length)).to.equal(
      doc.replace('Hello\n', `Hello\n${BLOCK}\n`)
    )
  })

  for (const environment of [
    'verbatim',
    'verbatim*',
    'BVerbatim',
    'lstlisting',
    'minted',
    'comment',
  ]) {
    it(`ignores \\end{document} inside ${environment}`, function () {
      const language = environment === 'minted' ? '{latex}' : ''
      const doc =
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n' +
        `\\begin{${environment}}${language}\n% literal text\n\\end{document}\n\\end{${environment}}\n` +
        'Hello\n\\end{document}\nNotes\n'
      expect(insertAt(doc, doc.length)).to.equal(
        doc.replace('Hello\n', `Hello\n${BLOCK}\n`)
      )
      const cursor = doc.indexOf('Hello')
      expect(insertAt(doc, cursor)).to.equal(
        doc.replace('Hello\n', `${BLOCK}\nHello\n`)
      )
    })
  }

  for (const literal of [
    '\\verb|\\end{document}|',
    '\\verb*+\\end{document}+',
    '\\verb%\\end{document}%',
    '\\lstinline[language=TeX]|\\end{document}|',
    '\\lstinline[language=TeX]{{sample} \\end{document}}',
  ]) {
    it(`ignores the inline literal ${literal}`, function () {
      const doc =
        '\\documentclass{article}\\usepackage{graphicx}\\begin{document}' +
        `${literal}Hello\\end{document}Notes`
      expect(insertAt(doc, doc.length)).to.equal(
        doc.replace('Hello', `Hello\n${BLOCK}\n`)
      )
    })
  }

  it('does not mistake a printed example for the start of a literal block', function () {
    const doc = '\\lstinline{\\begin{verbatim}}\nOutside'
    expect(inLiteralBlock(doc, doc.indexOf('Outside'))).to.equal(false)
  })

  it('moves the logo past a braced inline listing containing a percent sign', function () {
    const listing = '\\lstinline{a % {sample}}'
    const doc = main
      .replace('amsmath', 'graphicx')
      .replace('Hello', `${listing} Hello`)
    expect(insertAt(doc, doc.indexOf('sample'))).to.equal(
      doc.replace(`${listing} Hello`, `${listing}\n${BLOCK}\n Hello`)
    )
  })

  it('ignores commented and escaped literal openers', function () {
    const doc =
      '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n' +
      '% \\begin{verbatim}\n\\\\begin{minted}\n% \\verb|\n\\\\verb|\n' +
      'Hello\n\\end{document}\nNotes\n'
    expect(insertAt(doc, doc.length)).to.equal(
      doc.replace('Hello\n', `Hello\n${BLOCK}\n`)
    )
  })

  it('does not clamp the cursor when only literal terminators exist', function () {
    const doc =
      '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n' +
      '\\begin{verbatim}\n\\end{document}\n\\end{verbatim}\nHello\n'
    expect(insertAt(doc, doc.length)).to.equal(`${doc}${BLOCK}\n`)
  })

  it('keeps the logo inside a document written on one line', function () {
    const doc =
      '\\documentclass{article}\\usepackage{graphicx}\\begin{document}Hi\\end{document}'
    expect(insertAt(doc, doc.length)).to.equal(
      doc.replace('Hi', `Hi\n${BLOCK}\n`)
    )
    expect(insertAt(doc, 0)).to.equal(doc.replace('Hi', `\n${BLOCK}\nHi`))
  })

  it('adds graphicx to a document written on one line', function () {
    const doc = '\\documentclass{article}\\begin{document}Hi you\\end{document}'
    const changes = logoInsertion(doc, doc.indexOf(' you'), 'iitmandi-logo.jpg')
    expect(
      EditorState.create({ doc }).update({ changes }).newDoc.toString()
    ).to.equal(
      `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}Hi\n${BLOCK}\n you\\end{document}`
    )
  })

  it('only inserts the logo in a file that is not the main file', function () {
    const chapter = 'Some text\n'
    expect(insertAt(chapter, chapter.length)).to.equal(`Some text\n${BLOCK}\n`)
  })

  // The logo goes where ^ is when the cursor is at |
  function expectLogo(body: string, chapter = false) {
    const text = chapter
      ? body
      : `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n${body}\n\\end{document}\n`
    const cursor = text.replace('^', '').indexOf('|')
    const expected = text.replace('|', '').replace('^', `\n${BLOCK}`)
    expect(insertAt(text.replace(/[|^]/g, ''), cursor)).to.equal(expected)
  }

  for (const [name, body] of [
    [
      'a figure',
      '\\begin{figure}[h]\n\\centering\n|\n\\caption{A}\n\\end{figure}^\nText',
    ],
    ['a \\begin command', 'A\n\\begin{fig|ure}\nB\n\\end{figure}^'],
    [
      'nested environments',
      '\\begin{figure*}\n\\begin{minipage}{3cm}\n\\begin{tabular}{l}\nA|\n\\end{tabular}\n\\end{minipage}\n\\end{figure*}^\nText',
    ],
    [
      'a table inside a title page',
      '\\begin{titlepage}\n\\begin{tabular}{l}\nA|\n\\end{tabular}^\nB\n\\end{titlepage}',
    ],
    [
      'a figure holding a literal \\end{figure}',
      '\\begin{figure}\n|\n% \\end{figure}\n\\verb+\\end{figure}+\n\\end{figure}^',
    ],
    ['an equation', '\\begin{align*}\nx |&= 1\n\\end{align*}^\nText'],
    ['display math', '\\[\nx| \\\\[2pt]\n\\]^\nText'],
    ['dollar math', 'Costs \\$5.\n$$\nx|\n$$^\nText $y$'],
    ['verbatim text', '\\begin{verbatim}\n|% x\n\\end{verbatim}^\nText'],
    [
      'a code listing',
      '\\begin{lstlisting}[language=C]\nint |a;\n\\end{lstlisting}^\nText',
    ],
    ['a heading', '\\section[A]{A \\emph{b|c} d}^\nText'],
    ['an optional argument', '\\section[A|B]{Title}^\nText'],
    ['the end of an optional argument', '\\section[A]|{Title}^\nText'],
    [
      'an optional argument on several lines',
      '\\includegraphics[\n  width=3cm|,\n  height=2cm\n]\n{a.png}^\nText',
    ],
    [
      'an optional argument with a comment after it',
      '\\includegraphics[wi|dth=3cm]% {\n{a.png}^\nText',
    ],
    [
      'an optional argument with brackets in braces',
      '\\includegraphics[alt={a[1]}, wi|dth=3cm]{a.png}^\nText',
    ],
    ['an optional argument after a space', '\\section [A|B]{Title}^\nText'],
    [
      'an optional argument after a space with nested braces',
      '\\includegraphics [alt={\\textbf{a}}, wi|dth=3cm]{a.png}^\nText',
    ],
    [
      'an optional argument on the line after its command',
      '\\includegraphics*\n  [alt={a[1]}, wi|dth=3cm]{a.png}^\nText',
    ],
    [
      'the options of an environment',
      '\\begin{minipage}[t|]{3cm}^\nA\n\\end{minipage}',
    ],
    ['the options of a figure', '\\begin{figure}[h|]\nA\n\\end{figure}^\nText'],
    [
      'the options of a command with two arguments',
      '\\parbox[t|]{3cm}{A}^\nText',
    ],
    ['the space after a line break', 'A \\\\[2|pt]^\nB'],
    [
      'the space after a line break before a group',
      'A \\\\[1|cm]^\n{\\large B}',
    ],
    ['a comment', 'Text % a no|te here^\nMore'],
    ['a comment after an escaped backslash', 'Text \\\\% a no|te^\nMore'],
    ['a comment in a figure', '\\begin{figure}\n% no|te\n\\end{figure}^\nText'],
    ['a \\begin that it stays in', '\\begin{title|page}^\nA\n\\end{titlepage}'],
    ['a command', '\\sec|tion{A} \\label{a}^\nText'],
    ['inline literal text', 'A \\verb+a|b+^\nc'],
    ['inline code with a $', 'A \\lstinline!$! a|^\nb $x$ end'],
    ['inline code', 'A \\lstinline[language=C]!a|b!^\nc'],
    [
      'a listing that shows a whole document',
      '\\begin{Verbatim}\n|\\end{document}\n\\end{Verbatim}^\nText',
    ],
    ['an unclosed figure', '\\begin{figure}\nA|^'],
  ]) {
    it(`handles a cursor inside ${name}`, function () {
      expectLogo(body)
      expectLogo(body, true)
    })
  }

  it('keeps the cursor where the logo already compiles', function () {
    for (const body of [
      '\\begin{titlepage}\nA|^\n\\end{titlepage}',
      '\\begin{frame}\nA|^\n\\end{frame}',
      '\\begin{figure}\nA\n\\end{figure}|^\nText',
      '\\begin{figure}\n\\end{figure}\nA|^\n\\begin{figure}\n\\end{figure}',
      '50\\%|^',
      '$x$ and A|^\nB $y$',
      'A [see B|^\nC] D',
      'A \\\\{\\large B|^\nC}',
      '\\cite{a}[0, 1)\n\nA|^\nB [c]',
      'see [1,|^\n2] and [0, 1)',
      '\\LaTeX [1,|^\n2] A',
      '\\noindent [1,|^\n2] {\\bfseries A}',
      '\\textbf{A} [1,|^\n2] B',
    ]) {
      expectLogo(body)
    }
  })

  it('does not split \\begin{document}', function () {
    const withGraphicx = main.replace('amsmath', 'graphicx')
    expect(
      insertAt(withGraphicx, withGraphicx.indexOf('{document}') + 3)
    ).to.equal(
      withGraphicx.replace('\\begin{document}', `\\begin{document}\n${BLOCK}`)
    )
  })

  it('keeps a comment on the \\begin{document} line with CRLF endings', function () {
    const crlf =
      '\\documentclass{article}\r\n\\usepackage{graphicx}\r\n\\begin{document} % body\r\nHello\r\n\\end{document}\r\n'
    expect(insertAt(crlf, 5)).to.equal(
      `\\documentclass{article}\r\n\\usepackage{graphicx}\r\n\\begin{document} % body\r\n${BLOCK}\nHello\r\n\\end{document}\r\n`
    )
  })
})
