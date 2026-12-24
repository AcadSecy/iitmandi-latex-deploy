import { expect } from 'chai'
import { convertHtmlStringToLatex } from '../../../../../../frontend/js/features/source-editor/extensions/visual/paste-html'

const convert = (html: string) => convertHtmlStringToLatex(html, 0)?.trim()

describe('pasted HTML as LaTeX', function () {
  it('escapes every special character, also next to one another', function () {
    expect(
      convert('<p>100%% a{} &amp;&amp; \\% x^2 ~ p&lt;0.05 a|b</p>')
    ).to.equal(
      '100\\%\\% a\\{\\} \\&\\& \\textbackslash{}\\% x\\textasciicircum{}2 \\textasciitilde{} p\\textless{}0.05 a\\textbar{}b'
    )
  })

  it('writes signs that pdfLaTeX has no character for', function () {
    expect(convert('<p>−5 ≤ x, CO₂</p>')).to.equal('$-$5 $\\leq$ x, CO$_{2}$')
  })

  it('keeps the lines of a mail apart', function () {
    expect(convert('<div>one</div><div>two</div>')).to.equal('one\n\ntwo')
    expect(convert('<p>one</p>two<p>three</p>')).to.equal('one\n\ntwo\n\nthree')
    expect(convert('<ul><li>a<br>b</li><li>c</li></ul>')).to.include('a\n\nb')
  })

  it('closes formatting at the end of a paragraph', function () {
    expect(convert('<b><p>one</p><p>two</p></b>')).to.equal(
      '\\textbf{one}\n\n\\textbf{two}'
    )
    expect(convert('<p><i>one<br>two</i> three</p>')).to.equal(
      '\\textit{one}\n\n\\textit{two} three'
    )
    expect(
      convert('<div style="font-weight: bold"><p>one</p><p>two</p></div>')
    ).to.equal('\\textbf{one}\n\n\\textbf{two}')
    expect(convert('<b><ul><li>one</li><li>two</li></ul></b>')).to.match(
      /\\item \\textbf\{one\}\s+\\item \\textbf\{two\}/
    )
    expect(convert('<h1>one<br>two</h1>')).to.equal('\\section{one two}')
  })

  it('writes a table cell as one paragraph', function () {
    const cell = (html: string) =>
      /\n(.*) & last/.exec(
        convert(`<table><tr><td>${html}</td><td>last</td></tr></table>`)!
      )?.[1]
    expect(cell('one<br>two')).to.equal('one two')
    expect(cell('<div>one</div><div>two</div>')).to.equal('one two')
    expect(cell('<ul><li>one</li><li>two</li></ul>')).to.match(
      /^ *• one • two *$/
    )
    expect(cell('<table><tr><td>one</td><td>two</td></tr></table>')).to.match(
      /^ *one two *$/
    )
  })

  it('protects a bracket or a star after \\item and \\\\', function () {
    expect(convert('<ul><li>[x] one</li><li>two</li></ul>')).to.include(
      '\\item {}[x] one'
    )
    expect(
      convert('<table><tr><td>a</td></tr><tr><td>*b</td></tr></table>')
    ).to.include('\n{}*b \\\\')
  })

  it('writes code so that it can be read back', function () {
    expect(convert('<p>a <code>x|y_1</code></p>')).to.equal('a \\verb!x|y_1!')
    // \verb is not allowed in the argument of a command
    expect(convert('<h2>Use <code>a_b</code></h2>')).to.equal(
      '\\subsection{Use \\texttt{a\\_b}}'
    )
    // only code: the plain text is pasted
    expect(convert('<pre>@article{a,\n  title={B}\n}</pre>')).to.equal(
      undefined
    )
  })

  it('drops links to a place in the page they were copied from', function () {
    expect(convert('<p>a<sup><a href="#note1">1</a></sup></p>')).to.equal(
      'a\\textsuperscript{1}'
    )
  })

  it('writes a formula once, as the LaTeX it came from', function () {
    const mathml = (latex: string) =>
      `<math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">${latex}</annotation></semantics></math>`
    expect(
      convert(
        `<p>so <span class="katex"><span class="katex-mathml">${mathml('x_1^2')}</span><span class="katex-html">x12</span></span> ok</p>`
      )
    ).to.equal('so \\(x_1^2\\) ok')
    expect(
      convert(
        `<span class="katex-display"><span class="katex">${mathml('a = b')}</span></span>`
      )
    ).to.equal('\\[a = b\\]')
    expect(
      convert(
        `<p>is <span class="mwe-math-element"><span style="display: none">${mathml('{\\displaystyle E=mc^{2}}')}</span><img src="e.svg" alt="E"></span></p>`
      )
    ).to.equal('is \\(E=mc^{2}\\)')
  })
})
