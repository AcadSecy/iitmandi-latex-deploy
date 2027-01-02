import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { Code, isLiteral, placeCode } from '../../frontend/js/place-code'

/** The text after the change, with ¦ at the cursor; «» hold a selection */
function put(marked: string, code: Partial<Code> = {}, started?: string) {
  const plain = marked.replace(/[¦«»]/g, '')
  const at = marked.replace(/[«»]/g, '').indexOf('¦')
  const from = marked.indexOf('«')
  const to = marked.indexOf('»') - 1
  const state = EditorState.create({
    doc: plain,
    selection: from >= 0 ? { anchor: from, head: to } : { anchor: at },
    extensions: [LaTeXLanguage],
  })
  const { changes, cursor } = placeCode(
    state,
    { text: 'XX', packages: [{ name: 'siunitx' }], isInline: true, ...code },
    started ?? (from >= 0 ? state.sliceDoc(from, to) : '')
  )
  const text = state.update({ changes }).state.doc.toString()
  return `${text.slice(0, cursor)}¦${text.slice(cursor)}`
}
const main = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`
const loaded = (body: string, line = '\\usepackage{siunitx}') =>
  `\\documentclass{article}\n${line}\n\\begin{document}\n${body}\n\\end{document}\n`

describe('putting code at the cursor', function () {
  it('goes into the sentence', function () {
    expect(put(main('It is ¦ long.'))).to.equal(loaded('It is XX¦ long.'))
  })

  it('goes into formulas, headings and cells', function () {
    expect(put(main('$v = ¦$'))).to.equal(loaded('$v = XX¦$'))
    expect(put(main('\\section{At ¦}'))).to.equal(loaded('\\section{At XX¦}'))
    const table = (cell: string) =>
      `\\begin{tabular}{ll}\na & ${cell} \\\\\n\\end{tabular}`
    expect(put(main(table('¦')))).to.equal(loaded(table('XX¦')))
  })

  it('takes the place of the selected text', function () {
    expect(put(main('It is «5 mm» long.'))).to.equal(loaded('It is XX¦ long.'))
    expect(put(main('«H2 -> H»'), { isInline: false })).to.equal(loaded('XX¦'))
    expect(put(main('a «H2 -> H» b'), { isInline: false })).to.equal(
      loaded('a \nXX¦\n b')
    )
  })

  it('takes the place of a part of a formula, and not of half a one', function () {
    for (const ce of ['\\ce{A -> B}', '\\ce{A ->[80\\,$^{\\circ}$C] B}']) {
      const equation = (inside: string) =>
        main(
          `\\begin{equation}\n    ${inside}\n    \\label{x}\n\\end{equation}`
        )
      expect(put(equation(`«${ce}»`), { packages: [] })).to.equal(
        equation('XX¦')
      )
    }
    expect(put(main('$v = «5 m/s»$'), { packages: [] })).to.equal(
      main('$v = XX¦$')
    )
    // the dollar sign of a formula stays
    expect(put(main('at «$v = 5» m$'), { packages: [] })).to.equal(
      main('at $v = 5XX¦ m$')
    )
  })

  it('leaves a selection that has changed since', function () {
    expect(put(main('It is «5 mm» long.'), {}, '6 mm')).to.equal(
      loaded('It is 5 mmXX¦ long.')
    )
  })

  it('leaves comments, verbatim and the preamble', function () {
    expect(put(main('a % b ¦ c'))).to.equal(loaded('a % b  c\nXX¦'))
    for (const name of ['verbatim', 'BVerbatim']) {
      const literal = `\\begin{${name}}\na ¦ b\n\\end{${name}}`
      expect(put(main(literal))).to.equal(
        loaded(`${literal.replace('¦', '')}\nXX¦`)
      )
    }
    expect(put(`¦${main('a')}`)).to.contain('\\begin{document}\nXX¦\na')
    expect(put(`${main('a')}¦`)).to.contain('a\nXX¦\n\\end{document}')
  })

  it('keeps inline quantities out of a listing with options', function () {
    const listing = '\\lstinline[language=TeX]|a ¦b|'
    expect(put(main(listing))).to.equal(
      loaded(`${listing.replace('¦', '')}\nXX¦`)
    )
  })

  it('puts a block on lines of its own, after a formula', function () {
    expect(put(main('a ¦ b'), { isInline: false })).to.equal(
      loaded('a \nXX¦\n b')
    )
    expect(put(main('$a ¦ b$'), { isInline: false })).to.equal(
      loaded('$a  b$\nXX¦')
    )
  })

  it('loads packages with their options, once', function () {
    const mhchem = [{ name: 'mhchem', options: 'version=4' }]
    expect(put(main('¦'), { packages: mhchem })).to.equal(
      loaded('XX¦', '\\usepackage[version=4]{mhchem}')
    )
    const old = loaded('¦', '\\usepackage[version=3]{mhchem}')
    expect(put(old, { packages: mhchem })).to.equal(old.replace('¦', 'XX¦'))
    expect(
      put(main('¦'), { packages: [{ name: 'amsmath' }, { name: 'siunitx' }] })
    ).to.equal(loaded('XX¦', '\\usepackage{amsmath}\n\\usepackage{siunitx}'))
  })

  it('writes in a file without a preamble', function () {
    expect(put('A chapter ¦.')).to.equal('A chapter XX¦.')
  })

  it('knows text that is printed as it stands', function () {
    const at = (marked: string) =>
      isLiteral(marked.replace('¦', ''), marked.indexOf('¦'))
    expect(at('a \\verb|x ¦ y| b')).to.equal(true)
    expect(at('a \\verb|x y| ¦ b')).to.equal(false)
    expect(at('50\\% ¦')).to.equal(false)
    expect(at('% a\n¦')).to.equal(false)
    expect(at('\\begin{lstlisting}\n% x\n¦\n\\end{lstlisting}')).to.equal(true)
    expect(at('\\begin{lstlisting}\n\\end{lstlisting}\n¦')).to.equal(false)
  })

  it('does not replace across \\begin{document} when the selection starts inside it', function () {
    const out = put(
      '\\documentclass{article}\n\\begin{docu«ment}\nHello»\n\\end{document}\n',
      { isInline: false }
    )
    expect(out).to.include('\\begin{document}\nHello\nXX¦\n\\end{document}')
  })
})
