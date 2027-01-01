import { expect } from 'chai'
import {
  Block,
  Inline,
  labelWords,
  parseLatexText,
  plainText,
} from '../../frontend/js/latex-text'
import { collectMacros } from '../../frontend/js/macros'

const text = (text: string): Inline => ({ type: 'text', text })
const math = (tex: string): Inline => ({ type: 'math', tex })
const paragraph = (...children: Inline[]): Block => ({
  type: 'paragraph',
  children,
})

describe('revision cards: LaTeX text', function () {
  it('reads styles, formulas and paragraphs', function () {
    expect(
      parseLatexText(
        'A \\emph{big \\textbf{set}} $V$ with \\(x\\).\n\nNext {\\bf bold} one.'
      )
    ).to.deep.equal([
      paragraph(
        text('A '),
        {
          type: 'style',
          style: 'em',
          children: [
            text('big '),
            { type: 'style', style: 'strong', children: [text('set')] },
          ],
        },
        text(' '),
        math('V'),
        text(' with '),
        math('x'),
        text('.')
      ),
      paragraph(
        text('Next '),
        { type: 'style', style: 'strong', children: [text('bold')] },
        text(' one.')
      ),
    ])
  })

  it('leaves the steps of slides out of formulas', function () {
    expect(parseLatexText('$a \\pause = \\alert<2>{b}$')).to.deep.equal([
      paragraph({ type: 'math', tex: 'a   =  b' }),
    ])
  })

  it('takes displayed formulas out of the paragraph, without labels', function () {
    expect(
      parseLatexText(
        'We have \\[ a \\] and\n\\begin{align*}\\label{eq:x} b&=c\\end{align*} $$d$$'
      )
    ).to.deep.equal([
      paragraph(text('We have')),
      { type: 'math', tex: 'a' },
      paragraph(text('and')),
      { type: 'math', tex: '\\begin{align*}b&=c\\end{align*}' },
      { type: 'math', tex: 'd' },
    ])
  })

  it('reads lists inside lists', function () {
    const [list] = parseLatexText(
      '\\begin{enumerate}[label=(\\roman*)]\\item one\\item<2-> two\\begin{itemize}\\item[*] deep\\end{itemize}\\end{enumerate}'
    )
    expect(list).to.deep.equal({
      type: 'list',
      kind: 'numbers',
      numbers: 'lower-roman',
      items: [
        { term: null, blocks: [paragraph(text('one'))] },
        {
          term: null,
          blocks: [
            paragraph(text('two')),
            {
              type: 'list',
              kind: 'bullets',
              numbers: 'decimal',
              items: [{ term: [text('*')], blocks: [paragraph(text('deep'))] }],
            },
          ],
        },
      ],
    })
  })

  it('reads tables, quotes, code and pictures', function () {
    const blocks = parseLatexText(
      [
        '\\begin{tabular}{l|r}\\toprule a & \\textbf{b} \\\\ \\midrule 1 & 2\\\\ \\end{tabular}',
        '\\begin{quote}said\\end{quote}',
        '\\begin{verbatim}\n<b>x</b>\n\\end{verbatim}',
        '\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}',
      ].join('\n')
    )
    expect(blocks.map(({ type }) => type)).to.deep.equal([
      'table',
      'quote',
      'code',
      'picture',
    ])
    expect((blocks[0] as { rows: Inline[][][] }).rows).to.have.length(2)
    expect(blocks[2]).to.deep.equal({ type: 'code', text: '<b>x</b>' })
  })

  it('writes signs, accents and quotes as letters', function () {
    expect(
      plainText(
        "``Schr\\\"odinger'' \\& Erd\\H{o}s -- 5\\% of na\\\"{\\i}ve\\ldots{} Poincar\\'e~\\S 3"
      )
    ).to.equal('“Schrödinger” & Erdős – 5% of naïve… Poincaré §3')
  })

  it('drops commands it does not know and keeps their text', function () {
    expect(
      plainText(
        '\\vspace{1cm}\\noindent\\myfancy{Hello} \\label{x}\\index{y}world\\footnote{no} \\textcolor{red}{red} \\href{https://a.example}{link}'
      )
    ).to.equal('Hello world red link')
    // names that every JavaScript object has are commands like any other
    expect(plainText('\\constructor{a} \\toString b')).to.equal('a b')
  })

  it('writes out the macros of the project, also in text', function () {
    const macros = collectMacros(
      '\\newcommand{\\defn}[1]{\\emph{#1}}\\newcommand{\\ie}{i.e.\\xspace}\\newcommand{\\loop}{\\loop\\loop}'
    )
    expect(plainText('A \\defn{field}, \\ie a ring', macros)).to.equal(
      'A field, i.e. a ring'
    )
    expect(plainText('ends \\loop', macros)).to.equal('ends')
  })

  it('shows references by their label', function () {
    expect(
      parseLatexText('By~\\cref{thm:rank_nullity} and \\cite{a,b}')
    ).to.deep.equal([
      paragraph(
        text('By\u00a0'),
        {
          type: 'reference',
          label: 'thm:rank_nullity',
          words: 'rank nullity',
        },
        text(' and [a,b]')
      ),
    ])
    expect(labelWords('eq:euler-lagrange')).to.equal('euler lagrange')
  })

  it('survives text that is not right', function () {
    for (const wrong of [
      '$x',
      '\\[ x',
      '{a',
      'a}',
      '\\begin{itemize}\\item a',
      '\\end{x}',
      '\\',
      '\\emph',
      '\\begin{',
      '\\textbf{a',
      '\\item[',
    ]) {
      expect(() => parseLatexText(wrong), wrong).not.to.throw()
    }
  })
})
