import { expect } from 'chai'
import {
  hindiInsertion,
  hindiLatex,
  splitScripts,
} from '../../frontend/js/hindi-insertion'
import {
  compilerState,
  hindiSetupChanges,
  linesForHindi,
  readHindiSetup,
  TEXT_HINDI,
  wholePreamble,
} from '../../frontend/js/hindi-setup'
import type { TextChange } from '../../../page-setup/frontend/js/preamble'

const SETUP = { wrap: TEXT_HINDI }
const LINES = [
  '\\usepackage{polyglossia}',
  '\\setotherlanguage{hindi}',
  '\\newfontfamily\\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}',
]

const apply = (doc: string, changes: TextChange[]) =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )

/** Inserts at ¦ and shows the cursor afterwards as ¦ */
function insert(
  marked: string,
  text: string,
  setup = SETUP,
  withLines = false
) {
  const from = marked.indexOf('¦')
  const to = marked.lastIndexOf('¦')
  const doc = marked.replace(/¦/g, '')
  const { changes, cursor } = hindiInsertion(
    doc,
    from,
    to > from ? to - 1 : from,
    text,
    setup,
    withLines ? hindiSetupChanges(doc) : []
  )
  const result = apply(doc, changes)
  return result.slice(0, cursor) + '¦' + result.slice(cursor)
}

describe('Hindi in LaTeX', function () {
  it('moves from a one-line preamble into the document body', function () {
    expect(
      insert(
        '\\document¦class{article}\\begin{document}Hello\\end{document}',
        'एक'
      )
    ).to.equal(
      '\\documentclass{article}\\begin{document}\n\\texthindi{एक}¦\nHello\\end{document}'
    )
  })

  it('takes Hindi and English apart', function () {
    expect(splitScripts('यह IIT Mandi है, 25% सही।')).to.deep.equal([
      { hindi: true, text: 'यह ' },
      { hindi: false, text: 'IIT Mandi ' },
      { hindi: true, text: 'है, 25% सही।' },
    ])
  })

  it('sets only the Hindi in the Hindi font', function () {
    expect(hindiLatex('यह IIT Mandi है', SETUP)).to.equal(
      '\\texthindi{यह} IIT Mandi \\texthindi{है}'
    )
    expect(hindiLatex('नमस्ते', SETUP)).to.equal('\\texthindi{नमस्ते}')
    expect(hindiLatex('hello', SETUP)).to.equal('hello')
  })

  it('escapes the signs of LaTeX, and prints signs that the font lacks', function () {
    expect(hindiLatex('५०% लाभ #1 a_b', SETUP)).to.equal(
      '\\texthindi{५०\\% लाभ} \\#1 a\\_b'
    )
    expect(hindiLatex('राम & श्याम', SETUP)).to.equal(
      '\\texthindi{राम} \\& \\texthindi{श्याम}'
    )
  })

  it('makes straight quotes round', function () {
    expect(hindiLatex('"हाँ" कहा', SETUP)).to.equal('\\texthindi{“हाँ” कहा}')
  })

  it('writes at the cursor in a line', function () {
    expect(insert('Say ¦ now', 'नमस्ते')).to.equal(
      'Say \\texthindi{नमस्ते}¦ now'
    )
    expect(insert('\\section{¦}', 'परिचय')).to.equal(
      '\\section{\\texthindi{परिचय}¦}'
    )
    expect(insert('\\item¦', 'परिचय')).to.equal('\\item \\texthindi{परिचय}¦')
    expect(insert('a ¦namaste¦ b', 'नमस्ते')).to.equal(
      'a \\texthindi{नमस्ते}¦ b'
    )
  })

  it('does not set Hindi twice, and ends it around English', function () {
    expect(insert('\\texthindi{यह ¦ है}', 'अच्छा')).to.equal(
      '\\texthindi{यह अच्छा¦ है}'
    )
    expect(insert('\\texthindi{यह ¦ है}', 'IIT का')).to.contain(
      '\\texthindi{यह }IIT \\texthindi{का'
    )
  })

  it('writes several paragraphs, but not inside a heading', function () {
    expect(insert('¦', 'एक\nदो')).to.equal(
      '\\texthindi{एक}\n\n\\texthindi{दो}¦'
    )
    expect(insert('\\section{¦}', 'एक\nदो')).to.equal(
      '\\section{\\texthindi{एक} \\texthindi{दो}¦}'
    )
  })

  it('keeps out of code, comments and the preamble', function () {
    const main = (body: string) =>
      `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`
    expect(
      insert(main('\\begin{verbatim}\na ¦b\n\\end{verbatim}'), 'एक')
    ).to.equal(
      main('\\begin{verbatim}\na b\n\\end{verbatim}\n\\texthindi{एक}¦')
    )
    expect(insert(main('a % no¦te\nb'), 'एक')).to.equal(
      main('a % note\n\\texthindi{एक}¦\nb')
    )
    expect(
      insert(
        '\\docu¦mentclass{article}\n\\begin{document}\na\n\\end{document}',
        'एक'
      )
    ).to.equal(
      '\\documentclass{article}\n\\begin{document}\n\\texthindi{एक}¦\na\n\\end{document}'
    )
    expect(
      insert(
        '\\documentclass{article}\n\\title{¦}\n\\begin{document}\n\\end{document}',
        'एक'
      )
    ).to.contain('\\title{\\texthindi{एक}¦}')
    expect(insert(main('a') + '¦', 'एक')).to.contain(
      'a\n\\texthindi{एक}¦\n\\end{document}'
    )
  })

  it('does not write into a name', function () {
    expect(insert('\\begin{cen¦ter} a', 'एक')).to.equal(
      '\\begin{center}\\texthindi{एक}¦ a'
    )
    expect(insert('\\sec¦tion{a}', 'एक')).to.contain('\\section ')
    expect(insert('Hello \\\\sec¦tion{Title}', 'एक')).to.equal(
      'Hello \\\\sec \\texthindi{एक}¦ tion{Title}'
    )
  })

  it('leaves selected words in a listing or comment', function () {
    expect(
      insert('\\begin{BVerbatim}\na ¦hello¦\n\\end{BVerbatim}', 'एक')
    ).to.equal(
      '\\begin{BVerbatim}\na hello\n\\end{BVerbatim}\n\\texthindi{एक}¦'
    )
    expect(insert('a % ¦hello¦\nb', 'एक')).to.equal(
      'a % hello\n\\texthindi{एक}¦\nb'
    )
  })

  it('moves from notes after the real end back into the document', function () {
    const body = '\\documentclass{article}\n\\begin{document}\nHello\n'
    const notes = '\\end{document}\n% \\end{document}\nNotes'
    expect(insert(body + notes + '¦', 'एक')).to.equal(
      body + '\\texthindi{एक}¦\n' + notes
    )
  })

  it('handles \\verb, commented verbatim and unclosed verbatim safely', function () {
    expect(insert('\\verb|%| hel¦lo', 'एक')).to.equal(
      '\\verb|%| hel \\texthindi{एक}¦ lo'
    )
    expect(insert('\\verb|co¦de| hi', 'एक')).to.equal(
      '\\verb|code|\\texthindi{एक}¦ hi'
    )
    expect(
      insert('% \\begin{verbatim}\nHel¦lo\n\\end{verbatim}', 'एक')
    ).to.equal('% \\begin{verbatim}\nHel \\texthindi{एक}¦ lo\n\\end{verbatim}')
    expect(insert('\\begin{verbatim}\nco¦de\n', 'एक')).to.equal(
      '\\texthindi{एक}¦\n\\begin{verbatim}\ncode\n'
    )
  })

  it('breaks long paragraphs into short lines', function () {
    const long = insert('¦', 'यह एक बहुत लंबा वाक्य है '.repeat(20))
    for (const line of long.split('\n')) expect(line.length).to.be.lessThan(101)
    expect(long).to.match(/^\\texthindi\{[^{}]*\}¦$/)
  })
})

describe('Hindi in the preamble', function () {
  const doc = (preamble: string, cls = 'article') =>
    `\\documentclass{${cls}}\n${preamble}\\begin{document}\nx ¦\n\\end{document}\n`

  it('adds the lines of the guide together with the text', function () {
    expect(insert(doc('\\usepackage{amsmath}\n'), 'एक', SETUP, true)).to.equal(
      `\\documentclass{article}\n${LINES.join('\n')}\n\\usepackage{amsmath}\n` +
        '\\begin{document}\nx \\texthindi{एक}¦\n\\end{document}\n'
    )
  })

  it('finds the end of a long \\documentclass', function () {
    const long =
      '% \\documentclass{x}\n\\documentclass[\n  a4paper, % paper\n  title={a]b},\n]{book} % class\n'
    const text = long + '\\begin{document}\n\\end{document}\n'
    expect(apply(text, hindiSetupChanges(text))).to.equal(
      long + LINES.join('\n') + '\n\\begin{document}\n\\end{document}\n'
    )
  })

  it('changes nothing in a file that has them, or has no preamble', function () {
    expect(hindiSetupChanges(doc(LINES.join('\n') + '\n'))).to.deep.equal([])
    expect(hindiSetupChanges('\\chapter{One}\n')).to.deep.equal([])
  })

  it('adds a font for slides, and keeps away from babel', function () {
    expect(linesForHindi('\\documentclass{beamer}').at(-1)).to.equal(
      '\\newfontfamily\\devanagarifontsf[Script=Devanagari]{Noto Sans Devanagari}'
    )
    expect(
      linesForHindi('\\documentclass{article}\\usepackage[english]{babel}')
    ).to.deep.equal([
      '\\usepackage{fontspec}',
      LINES[2],
      '\\newcommand{\\texthindi}[1]{{\\devanagarifont #1}}',
    ])
  })

  it('completes a preamble that loads the package already', function () {
    const changed = apply(
      doc('\\usepackage{polyglossia}\n'),
      hindiSetupChanges(doc('\\usepackage{polyglossia}\n'))
    )
    expect(changed).to.contain(LINES.join('\n'))
    expect(changed.match(/usepackage/g)).to.have.length(1)
  })

  it('reads the usual ways to set Hindi', function () {
    const wrap = (preamble: string) => readHindiSetup(preamble)?.wrap
    expect(wrap(LINES.join('\n'))).to.deep.equal(TEXT_HINDI)
    expect(wrap('% ' + LINES.join('\n% '))).to.equal(undefined)
    expect(wrap(LINES.join('\n').replace('other', 'main'))).to.equal(null)
    expect(wrap('\\setmainfont{Noto Serif Devanagari}')).to.equal(null)
    expect(
      wrap('\\babelprovide[import]{hindi}\\babelfont[hindi]{rm}{Kokila}')
    ).to.deep.equal({ open: '\\foreignlanguage{hindi}{', close: '}' })
    expect(
      wrap('\\newfontfamily\\hindi[Script=Devanagari]{Mangal}')
    ).to.deep.equal({ open: '{\\hindi ', close: '}' })
    expect(wrap('\\usepackage{fontspec}')).to.equal(undefined)
  })

  it('looks into the files that the main file loads', function () {
    const files: Record<string, string> = {
      'a/setup.tex': '\\input{fonts}',
      'a/fonts.tex': LINES.join('\n'),
    }
    const whole = wholePreamble(
      { read: path => files[path] ?? null },
      'a/main.tex',
      '\\documentclass{article}\\input{setup}\\begin{document}\\input{b}'
    )
    expect(readHindiSetup(whole)).to.deep.equal(SETUP)
  })

  it('knows which compiler prints Hindi', function () {
    expect(compilerState('xelatex', '')).to.equal('yes')
    expect(compilerState('lualatex', '')).to.equal('yes')
    expect(compilerState('pdflatex', '')).to.equal('switches')
    expect(compilerState('latex', '')).to.equal('no')
    expect(compilerState('pdflatex', '% !TEX program = pdflatex\n')).to.equal(
      'named'
    )
    expect(compilerState('pdflatex', '% !TEX program = xelatex\n')).to.equal(
      'yes'
    )
    const start = performance.now()
    expect(compilerState('pdflatex', ' \n'.repeat(100_000))).to.equal(
      'switches'
    )
    expect(performance.now() - start).to.be.below(1000)
  })

  it('handles repeated unclosed package options quickly', function () {
    const start = performance.now()
    const bad = '\\usepackage['.repeat(40_000)
    expect(linesForHindi(bad)).to.have.length(3)
    expect(wholePreamble({ read: () => null }, 'main.tex', bad)).to.equal(bad)
    expect(performance.now() - start).to.be.below(1000)
  })

  it('keeps a newline before the next preamble command on a single-line preamble', function () {
    const doc =
      '\\documentclass{article}\\usepackage{amsmath}\\begin{document}\nHi\n\\end{document}\n'
    const after = apply(doc, hindiSetupChanges(doc))
    expect(after).to.not.match(/Noto Serif Devanagari\}\\usepackage/)
    expect(after).to.include('Noto Serif Devanagari}\n\\usepackage{amsmath}')
  })
})
