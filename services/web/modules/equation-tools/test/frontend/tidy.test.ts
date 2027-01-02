import { expect } from 'chai'
import { applyEdits } from '../../../table-fit/frontend/js/latex-tokens'
import { bracketEdits } from '../../frontend/js/brackets'
import { isSame, smallEdits } from '../../frontend/js/tidy'
import { find, inDocument, tidyAt } from './helpers'

const r = String.raw
const bodyOf = (text: string) =>
  /\\begin\{document\}\n([^]*)\n\\end\{document\}/.exec(text)![1]
const after = (
  body: string,
  wanted?: Parameters<typeof tidyAt>[1],
  line?: number
) => bodyOf(tidyAt(inDocument(body), wanted, line).text)

const TERMS = Array.from({ length: 14 }, (_, i) => `a_{${i}} x`).join(' + ')

describe('finding formulas', function () {
  it('takes the outermost one at the cursor or beside it', function () {
    const texts = (body: string) =>
      find(inDocument(body)).map(({ text }) => text)
    expect(texts('a $x¦$ b')).to.deep.equal(['$x$'])
    expect(texts('a $x$¦ b')).to.deep.equal(['$x$'])
    expect(
      texts(r`\[ x = \begin{pmatrix} a & ¦b \end{pmatrix} \] $y$`)
    ).to.deep.equal([r`\[ x = \begin{pmatrix} a & b \end{pmatrix} \]`])
    expect(texts('% $x¦$')).to.deep.equal([])
    expect(texts(r`\verb|$x¦$|`)).to.deep.equal([])
    expect(texts('te¦xt')).to.deep.equal([])
  })

  it('takes every one in a selection', function () {
    expect(
      find(
        inDocument(
          'a¦ $x$ \\(y\\)\n\\[ z \\]\n\\begin{align}\nq\n\\end{align}¦ $n$'
        )
      ).map(({ body }) => body.trim())
    ).to.deep.equal(['x', 'y', 'z', 'q'])
  })
})

describe('tidy', function () {
  it('lines up a chain of steps', function () {
    expect(
      after(
        r`\[ (a+b)^2 ¦= (a+b)(a+b) = a^2 + ab + ba + b^2 = a^2 + 2ab + b^2 \]`
      )
    ).to.equal(r`\begin{align*}
  (a+b)^2 &= (a+b)(a+b) \\
          &= a^2 + ab + ba + b^2 \\
          &= a^2 + 2ab + b^2
\end{align*}`)
  })

  it('keeps one number, the label and the comments', function () {
    expect(
      after(
        '\\begin{equation}\\label{eq:x}\n  a = b % first\n  = c\n  = d.\n¦\\end{equation}'
      )
    ).to.equal(r`\begin{equation}
  \label{eq:x}
  \begin{aligned}
    a &= b \\ % first
      &= c \\
      &= d.
  \end{aligned}
\end{equation}`)
  })

  it('reads a name in the chain as a part of it', function () {
    expect(
      tidyAt(inDocument(r`\[ p = \text{rate} = x¦ \]`)).layouts.steps
    ).to.equal(null)
    expect(
      tidyAt(inDocument(r`\[ p = x¦ \text{ if } q = 1 \]`)).layouts.steps
    ).to.equal('one_step')
  })

  it('makes real lines of \\\\ in a formula with one line', function () {
    expect(after(r`\[ a = b \\ c = d¦ \]`)).to.equal(r`\begin{align*}
  a &= b \\
  c &= d
\end{align*}`)
    expect(after(r`\[ a &= b \\ &= d¦ \]`)).to.equal(r`\begin{align*}
  a &= b \\
    &= d
\end{align*}`)
  })

  it('does not take a condition for a step', function () {
    const { layouts } = tidyAt(inDocument(r`\[ a_n = b_n, \quad n = 1,2,3 ¦\]`))
    expect(layouts.steps).to.equal('one_step')
    expect(tidyAt(inDocument(r`\[ 0 \leq x¦ < 1 \]`)).layouts.steps).to.equal(
      'one_step'
    )
  })

  it('splits what is too wide, and only that', function () {
    const wide = `\\begin{equation}\n  f(x) = ${TERMS}¦\n\\end{equation}`
    const { text, layouts } = tidyAt(inDocument(wide))
    expect(layouts.split).to.equal(null)
    const rows = bodyOf(text).split('\\\\')
    expect(rows).to.have.length(2)
    expect(bodyOf(text)).to.match(/f\(x\) &= a_/)
    expect(rows[1]).to.match(/^\n\s+&\\quad \+ a_/)
    expect(tidyAt(inDocument(wide), {}, 700).layouts.split).to.equal('fits')
    expect(
      tidyAt(inDocument(`\\[ x¦ ${TERMS.replaceAll(' + ', ' ').repeat(2)} \\]`))
        .layouts.split
    ).to.equal('no_place')
  })

  it('has room for the steps when one of them starts with much', function () {
    expect(
      after(`\\[ a = b = c \\implies ${TERMS.slice(0, 130)} = d¦ = e \\]`, {
        layout: 'steps',
      })
    ).to.match(
      /^\\begin\{align\*\}\n {2}a &= b \\\\\n {4}&= c \\\\\n {4}&\\implies a_[^&]*\\\\\n {4}&= d \\\\\n {4}&= e\n/
    )
  })

  it('has no new lines where the rest of the formula would change', function () {
    for (const body of [
      'a = b + c \\over d = e + f',
      '\\bf A = B + C = D + E',
      '\\color{red} a = b + c = d + e',
    ]) {
      const { choices, layouts } = tidyAt(
        inDocument(`\\[¦ ${body} \\]`),
        {},
        60
      )
      expect(choices.layout, body).to.equal('keep')
      expect(layouts.steps, body).to.equal('no_place')
      expect(layouts.split, body).to.equal('no_place')
    }
    expect(
      tidyAt(inDocument('\\[¦ x = {a \\over b} = c \\]'), {}, 60).layouts.steps
    ).to.equal(null)
  })

  it('uses multline when there is nothing to line up', function () {
    const { layouts, text } = tidyAt(
      inDocument(`\\begin{equation}\n  ${TERMS} = 0¦ \\tag{A}\n\\end{equation}`)
    )
    expect(layouts.split).to.equal('long_start')
    expect(bodyOf(text)).to.match(
      /^\\begin\{multline\}\n {2}\\tag\{A\}\n {2}a_[^]*\\\\\n {2}\+ a_[^]*= 0\n\\end\{multline\}$/
    )
  })

  it('splits a long row of align and keeps its number', function () {
    expect(
      after(
        `\\begin{align}\n  f(x) &= ${TERMS}¦ \\label{a}\\\\\n  &= 0\n\\end{align}`,
        { layout: 'split' }
      )
    ).to.match(
      /&= a_[^&]* \\notag \\\\\n\s+&\\quad \+ a_[^\n]* \\label\{a\} \\\\\n\s+&= 0/
    )
  })

  it('makes align of eqnarray', function () {
    expect(
      after(
        '\\begin{eqnarray}\na &=& b \\label{q} \\\\\n &=& c \\nonumber\\\\ && + d % hi\n ¦\\end{eqnarray}'
      )
    ).to.equal(r`\begin{align}
  a &= b \label{q} \\
    &= c \nonumber \\
    &\quad + d % hi
\end{align}`)
    expect(
      tidyAt(inDocument(r`\begin{eqnarray} a & b + c & d¦ \end{eqnarray}`))
        .found.outer
    ).to.equal(null)
  })

  it('takes \\[ \\] for two dollar signs', function () {
    expect(after(r`$$ x = (\frac{a}{b})^2 ¦$$`)).to.equal(
      r`\[ x = \left(\frac{a}{b}\right)^2 \]`
    )
  })

  it('moves a formula out of the line with its full stop', function () {
    expect(after('Text $a = b¦$. More', { style: 'numbered', label: 'eq:a' }))
      .to.equal(r`Text
\begin{equation}
  \label{eq:a}
  a = b.
\end{equation}
More`)
    expect(
      after(r`$x = \begin{pmatrix} 1¦ \end{pmatrix}$, so`, { style: 'display' })
    ).to.equal('\\[\n  x = \\begin{pmatrix} 1 \\end{pmatrix},\n\\]\nso')
    expect(after('$a = b¦$', { style: 'display' })).to.equal(
      '\\[\n  a = b\n\\]'
    )
  })

  it('moves a formula into the line, with the signs of the document', function () {
    const body = '\\begin{equation}\n  x = 2¦\n\\end{equation}'
    expect(after(body, { style: 'inline' })).to.equal('$x = 2$')
    expect(after(`\\(a\\)\n${body}`, { style: 'inline' })).to.contain(
      '\\(x = 2\\)'
    )
  })

  it('keeps a label and what needs it', function () {
    const { styles } = tidyAt(
      inDocument(r`\begin{equation}\label{a} x¦ \end{equation}`)
    )
    expect(styles).to.include({ inline: 'label', display: 'label' })
    expect(tidyAt(inDocument(r`\section{A $x¦$}`)).styles).to.include({
      display: 'argument',
      numbered: 'argument',
    })
  })

  it('changes only what has to change', function () {
    const before = '$ sin x +   y $'
    const edits = smallEdits(before, '$ \\sin x +   y $')
    expect(edits).to.have.length(1)
    expect(applyEdits(before, edits)).to.equal('$ \\sin x +   y $')
  })

  it('notices when something would get lost', function () {
    expect(isSame('a+b', 'a+b', 'a &+ b')).to.equal(true)
    expect(isSame('a+b', 'a+b', 'a - b')).to.equal(false)
    expect(isSame('a \\label{x}', 'a \\label{x}', 'a')).to.equal(false)
    expect(isSame('a % c\n', 'a % c\n', 'a')).to.equal(false)
    expect(isSame('a', 'a', 'a \\label{n}', 'n')).to.equal(true)
  })
})

describe('bracketEdits', function () {
  it('leaves the brackets that belong to a command or an exponent', function () {
    for (const latex of [
      '\\xrightarrow[\\sum_i x]{a}',
      '\\abs(\\frac{a}{b})',
      '(a + \\sum b \\over c)',
    ]) {
      expect(bracketEdits(latex, 'display'), latex).to.deep.equal([])
    }
    expect(
      applyEdits(
        '(x^(\\frac12)+b)',
        bracketEdits('(x^(\\frac12)+b)', 'display')
      )
    ).to.equal('\\left(x^(\\frac12)+b\\right)')
  })

  const bigger = (latex: string, place: 'display' | 'inline' = 'display') =>
    applyEdits(latex, bracketEdits(latex, place))

  it('makes brackets high around high things', function () {
    expect(bigger(r`(\frac{a}{b})^2 + (a+b)`)).to.equal(
      r`\left(\frac{a}{b}\right)^2 + (a+b)`
    )
    expect(bigger(r`[1 + (\sum_i x_i)]`)).to.equal(
      r`\left[1 + \left(\sum_i x_i\right)\right]`
    )
    expect(bigger(r`\{ \frac12 \}`)).to.equal(r`\left\{ \frac12 \right\}`)
  })

  it('leaves the others', function () {
    for (const latex of [
      r`\left(\frac{a}{b}\right)`,
      r`\bigl(\frac{a}{b}\bigr)`,
      r`x^{(\frac{a}{b})}`,
      r`(a^{\frac12})`,
      r`(\frac{a}{b} \\ + c)`,
      r`(a & \frac{a}{b})`,
      r`[0, \frac12)`,
      r`f(x)`,
    ]) {
      expect(bigger(latex), latex).to.equal(latex)
    }
    expect(bigger(r`(\frac{a}{b})`, 'inline')).to.equal(r`(\frac{a}{b})`)
  })
})
