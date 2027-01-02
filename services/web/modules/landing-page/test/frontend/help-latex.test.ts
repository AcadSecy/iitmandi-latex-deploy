import { expect } from 'chai'
import { writeHelpAsLatex } from '../../frontend/js/help-latex'

function write(html: string) {
  const article = document.createElement('div')
  article.innerHTML = html
  const lines = writeHelpAsLatex(article)
  const all = lines.map(line => line.text).join('\n')
  const body = all
    .split('\\begin{document}\n')[1]
    .replace('\n\\end{document}', '')
    .trim()
  return { article, lines, body }
}

describe('help page as LaTeX', function () {
  it('has a Hindi font when FreeSerif is missing', function () {
    const { lines } = write('<p>परिचय</p>')
    expect(lines.map(line => line.text).join('\n')).to.include(
      '\\IfFontExistsTF{FreeSerif.otf}\n' +
        '  {\\newfontfamily\\devanagarifont[Script=Devanagari]{FreeSerif.otf}}\n' +
        '  {\\newfontfamily\\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}}'
    )
  })

  it('writes headings, questions and links between them', function () {
    const { body } = write(
      '<h1>Help</h1><h2 id="faq">Questions</h2>' +
        '<details id="why"><summary>Why?</summary><p>See <a href="#faq">above</a>.</p></details>'
    )
    expect(body).to.equal(
      [
        '\\title{Help}',
        '\\date{}',
        '\\maketitle',
        '',
        '\\section{Questions}\\label{faq}',
        '',
        '\\subsection{Why?}\\label{why}',
        '',
        'See \\hyperref[faq]{above}.',
      ].join('\n')
    )
  })

  it('escapes what LaTeX would read as a command', function () {
    expect(write('<p>50% &amp; <code>\\a{b}_#$~^</code></p>').body).to.equal(
      '50\\% \\& \\texttt{\\textbackslash{}a\\{b\\}\\_\\#\\$\\textasciitilde{}\\textasciicircum{}}'
    )
    expect(
      write('<p><a href="https://a.in/?b=1&c=%20">x</a></p>').body
    ).to.equal('\\href{https://a.in/?b=1\\&c=\\%20}{x}')
  })

  it('keeps code blocks as they are', function () {
    expect(write('<pre><code>\\a{b}\n50%</code></pre>').body).to.equal(
      '\\begin{verbatim}\n\\a{b}\n50%\n\\end{verbatim}'
    )
  })

  it('writes a list with a picture, and knows the part of each line', function () {
    const { article, lines, body } = write(
      '<ol><li>Click <strong>New</strong>.<figure>' +
        '<img src="/img/help/new-menu.webp" alt="A menu"><figcaption>The menu.</figcaption>' +
        '</figure></li></ol>'
    )
    expect(body).to.equal(
      [
        '\\begin{enumerate}',
        '  \\item Click \\textbf{New}.',
        '  \\begin{figure}[H]',
        '    \\centering',
        '    \\screenshot{new-menu}{A menu}',
        '    \\caption{The menu.}',
        '  \\end{figure}',
        '\\end{enumerate}',
      ].join('\n')
    )
    const item = lines.find(line => line.text.includes('\\item'))
    expect(item!.element).to.equal(article.querySelector('li'))
  })

  it('leaves out the link to the top', function () {
    const { body } = write(
      '<details class="help-contents">On this page</details>' +
        '<p>Text in an unknown <mark>tag</mark></p><p class="help-back-to-top">Top</p>'
    )
    expect(body.replace(/\s+/g, ' ')).to.equal(
      '\\tableofcontents Text in an unknown tag'
    )
  })

  it('drops unsafe link schemes and survives incomplete figures', function () {
    const { body } = write(
      '<p><a href="javascript:alert(1)">click</a></p>' +
        '<figure><p>no image</p></figure>' +
        '<figure><img src="/img/a.webp" alt="Alt"></figure>'
    )
    expect(body).not.to.include('javascript:')
    expect(body).to.include('click')
    expect(body).to.include('\\screenshot{a}{Alt}')
    expect(body).to.include('\\caption{}')
  })

  it('keeps labels and link targets within their LaTeX arguments', function () {
    const { body } = write(
      '<h2 id="a}b">Notes</h2><p><a href="#a]b">see notes</a> ' +
        '<a href="mailto:student?subject={notes}">mail</a></p>' +
        '<pre>\\end{verbatim}\nexample</pre>'
    )
    expect(body).to.include('see notes')
    expect(body).not.to.include('a}b')
    expect(body).not.to.include('a]b')
    expect(body).not.to.include('\\end{verbatim}')
    expect(body).to.include('\\texttt{example}')
    expect(body).to.include(
      '\\href{mailto:student?subject=\\%7Bnotes\\%7D}{mail}'
    )
  })

  it('keeps an encoded space in a picture path out of the LaTeX file name', function () {
    const { body } = write(
      '<figure><img src="/img/help/lesson%20notes.webp" alt="A &amp; B"></figure>'
    )
    expect(body).to.include('A \\& B')
    expect(body).not.to.include('\\screenshot')
  })
})
