import { expect } from 'chai'
import { atomsOf, markChanges, plainParagraphs } from '../../frontend/js/marked'

const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`
const mark = async (a: string, b: string) => {
  const result = await markChanges(doc(a), doc(b))
  if (typeof result === 'string') throw new Error(result)
  return {
    ...result,
    body: result.latex
      .slice(
        result.latex.indexOf('\\begin{document}') + 17,
        result.latex.indexOf('\n\\end{document}')
      )
      .trim(),
  }
}

describe('compare files: changes in the PDF', function () {
  it('marks words inside of a paragraph', async function () {
    const { body, latex, others } = await mark(
      'The rain in Mandi is heavy.',
      'The rain in Kamand is very heavy.'
    )
    expect(body).to.equal(
      'The rain in \\removedtext{Mandi} \\addedtext{Kamand} is \\addedtext{very} heavy.'
    )
    expect(others).to.equal(0)
    expect(latex).to.include('\\usepackage{xcolor}')
    expect(latex).to.include('\\usepackage[normalem]{ulem}')
  })

  it('keeps commands and formulas whole, and never prints old ones', async function () {
    const { body, hidden } = await mark(
      'We use $a_1$ of \\cite{old} here, 50\\% of it.',
      'We use $b^2$ of \\cite[p.~3]{new} here, 60\\% of it.'
    )
    expect(body).to.equal(
      'We use \\removedtext{[...]} \\addedtext{$b^2$} of \\removedtext{[...]} \\addedtext{\\cite[p.~3]{new}} here, \\removedtext{50\\%} \\addedtext{60\\%} of it.'
    )
    expect(hidden).to.equal(2)
  })

  it('leaves headings, tables, formulas and code alone, and counts them', async function () {
    const other = (n: number) =>
      `\\section{Part ${n}}\n\\begin{tabular}{l}\nRow ${n}\n\\end{tabular}\n\\[\nx = ${n}\n\\]\n\\begin{verbatim}\ncode ${n}\n\\end{verbatim}`
    const { body, others } = await mark(other(1), other(2))
    expect(body).to.equal(other(2))
    expect(others).to.equal(4)
  })

  it('marks whole paragraphs and items that are new or gone', async function () {
    const { body } = await mark(
      'First one stays here.\n\nThis one goes away.\n\nLast.',
      'First one stays here.\n\n\\begin{itemize}\n  \\item A new point\n\\end{itemize}\n\nLast.'
    )
    expect(body).to.include('stays here.\n\n\\removedtext{This one goes away.}')
    expect(body).to.include('\\item \\addedtext{A new point}')
  })

  it('does not touch what it does not know', function () {
    for (const text of [
      'a \\vskip 3pt b',
      'a \\verb|x| b',
      '{\\bf a} b',
      'a & b',
      'a_1',
      'a \\unknown{x}',
      'open $x',
      '\\textbf{open',
    ]) {
      expect(atomsOf(text), text).to.equal(null)
    }
    expect(
      plainParagraphs(
        doc(
          '\\mycommand{\nText in an argument.\n\nMore.\n}\n\nPlain text. % note\n\nReal text.'
        )
      ).map(({ text }) => text)
    ).to.deep.equal(['Real text.'])
  })

  it('says when there is no document, or marks already', async function () {
    expect(await markChanges('a', doc('b'))).to.equal('no-document')
    const first = await markChanges(doc('a b'), doc('a c'))
    if (typeof first === 'string') throw new Error(first)
    expect(await markChanges(doc('a'), first.latex)).to.equal('marked')
  })

  it('keeps verbatim blocks containing other begin tags untouched', async function () {
    const code = (word: string) =>
      `\\begin{verbatim}\n\\begin{quote}\n${word} code line\n\\end{verbatim}`
    const { body } = await mark(code('old'), code('new'))
    expect(body).to.equal(code('new'))
  })
})
