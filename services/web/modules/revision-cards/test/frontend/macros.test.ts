import { expect } from 'chai'
import {
  collectMacros,
  forPreview,
  neededMacros,
  writeOutShortcuts,
} from '../../frontend/js/macros'
import { readNotes } from '../../frontend/js/notes-reader'

describe('revision cards: macros of the project', function () {
  it('reads every way to define a command', function () {
    const macros = collectMacros(
      [
        '\\newcommand{\\R}{\\mathbb{R}}',
        '\\newcommand\\Z{\\mathbb{Z}}',
        '\\renewcommand*{\\vec}[1]{\\mathbf{#1}}',
        '\\newcommand{\\pd}[2][x]{\\frac{\\partial #2}{\\partial #1}}',
        '\\DeclareMathOperator*{\\argmin}{arg\\,min}',
        '\\DeclarePairedDelimiter{\\abs}{\\lvert}{\\rvert}',
        '\\NewDocumentCommand{\\ev}{O{X} m}{E_{#1}[#2]}',
        '\\def\\half#1{\\frac{#1}{2}}',
        '\\let\\eps\\varepsilon',
      ].join('\n')
    )
    expect(
      macros.map(({ name, args, optional }) => [name, args, optional])
    ).to.deep.equal([
      ['R', 0, null],
      ['Z', 0, null],
      ['vec', 1, null],
      ['pd', 2, 'x'],
      ['argmin', 0, null],
      ['abs', 2, ''],
      ['ev', 2, 'X'],
      ['half', 1, null],
      ['eps', 0, null],
    ])
    expect(macros[2].renews).to.equal(true)
    const all = macros.map(({ name }) => `\\${name}`).join('')
    expect(forPreview(all, macros).definitions).to.deep.equal([
      '\\newcommand{\\R}{\\mathbb{R}}',
      '\\newcommand{\\Z}{\\mathbb{Z}}',
      '\\newcommand{\\Ownvec}[1]{\\mathbf{#1}}',
      '\\newcommand{\\pd}[2][x]{\\frac{\\partial #2}{\\partial #1}}',
      '\\newcommand{\\argmin}{\\operatorname*{arg\\,min}}',
      '\\newcommand{\\abs}[2][]{#1\\lvert #2 #1\\rvert}',
      '\\newcommand{\\ev}[2][X]{E_{#1}[#2]}',
      '\\newcommand{\\half}[1]{\\frac{#1}{2}}',
      '\\let\\eps\\varepsilon',
    ])
  })

  it('reads paired delimiters with a body', function () {
    const macros = collectMacros(
      '\\DeclarePairedDelimiterX\\inp[2]{\\langle}{\\rangle}{#1\\delimsize\\vert #2}'
    )
    expect(forPreview('\\inp*{x}{y}', macros)).to.deep.equal({
      tex: '\\inp{x}{y}',
      definitions: [
        '\\newcommand{\\inp}[3][]{#1\\langle #2#1\\vert #3 #1\\rangle}',
      ],
    })
  })

  it('fills in internal macros for the preview', function () {
    const macros = collectMacros(
      '\\newcommand{\\@h}{\\tfrac12}\\newcommand{\\half}{\\@h x}'
    )
    expect(forPreview('\\half', macros).definitions).to.deep.equal([
      '\\newcommand{\\half}{{\\tfrac12} x}',
    ])
  })

  it('leaves commands of the preview alone that the project renews', function () {
    const macros = collectMacros(
      '\\let\\oldvec\\vec\\renewcommand{\\vec}[1]{\\mathbf{#1}}\\newcommand{\\u}{\\vec{u}}\\let\\bold\\vec'
    )
    expect(
      forPreview('\\oldvec{a}+\\vec{b}+\\u+\\bold c+\\vector\\\\vec', macros)
    ).to.deep.equal({
      tex: '\\oldvec{a}+\\Ownvec{b}+\\u+\\bold c+\\vector\\\\vec',
      definitions: [
        '\\let\\oldvec\\vec',
        '\\newcommand{\\Ownvec}[1]{\\mathbf{#1}}',
        '\\newcommand{\\u}{\\Ownvec{u}}',
        '\\let\\bold\\Ownvec',
      ],
    })
  })

  it('takes the star of a pair of brackets off for the preview', function () {
    const macros = collectMacros(
      '\\DeclarePairedDelimiter{\\abs}{\\lvert}{\\rvert}'
    )
    expect(forPreview('\\abs*{x}', macros).tex).to.equal('\\abs{x}')
    expect(forPreview('\\begin{dcases}a\\end{dcases}', []).tex).to.equal(
      '\\begin{cases}a\\end{cases}'
    )
  })

  it('skips what it cannot read', function () {
    expect(
      collectMacros(
        '\\newcommand{\\open}{never closed \\def\\x#1.#2{a} \\newcommand'
      )
    ).to.deep.equal([])
  })

  it('takes the macros that a formula needs, with theirs', function () {
    const macros = collectMacros(
      '\\newcommand{\\F}{\\mathbb{F}}\\newcommand{\\Fq}{\\F_q}\\newcommand{\\no}{}'
    )
    expect(
      neededMacros('x\\in\\Fq^n', macros).map(({ name }) => name)
    ).to.deep.equal(['F', 'Fq'])
    expect(neededMacros('\\Fqx', macros)).to.deep.equal([])
  })

  it('writes \\be and \\ee out and still knows the lines', function () {
    const text =
      '\\newcommand{\\be}{\\begin{equation}}\\def\\ee{\\end{equation}}\n\\begin{document}\n\\be\nx=1\n\\ee\n\\beta end'
    const [document] = readNotes(new Map([['a.tex', text]]), 'a.tex')
    const { source } = writeOutShortcuts(document, collectMacros(text))
    expect(source.code).to.include('\\begin{equation} \nx=1\n\\end{equation} ')
    expect(source.code).to.include('\\beta end')
    expect(source.locate(source.code.indexOf('x=1')).line).to.equal(4)
    expect(source.locate(source.code.indexOf('beta')).line).to.equal(6)
  })

  it('does not fill in definitions that grow without end', function () {
    const lines = Array.from(
      { length: 40 },
      (_, i) =>
        `\\def\\a@${String.fromCharCode(65 + (i % 26))}${i > 25 ? 'x' : ''}{${i ? `\\a@${String.fromCharCode(65 + ((i - 1) % 26))}${i > 26 ? 'x' : ''}`.repeat(2) : 'x'}}`
    )
    const macros = collectMacros(
      `\\makeatletter\n${lines.join('\n')}\n\\def\\big{\\a@Nx}\n\\makeatother`
    )
    const { definitions, tex } = forPreview('\\big', macros)
    expect(definitions.join('').length + tex.length).to.be.lessThan(200_000)
  })
})
