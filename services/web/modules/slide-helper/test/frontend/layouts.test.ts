import { expect } from 'chai'
import {
  emptyFields,
  Fields,
  LAYOUTS,
  pointsOf,
  shownFields,
  shownRows,
  slideCode,
  termsOf,
} from '../../frontend/js/layouts'
import { equationTex } from '../../frontend/js/equation'
import { withHindi } from '../../frontend/js/hindi'

const fields = (more: Partial<Fields>): Fields => ({
  ...emptyFields(),
  ...more,
})

describe('slide layouts: LaTeX', function () {
  it('writes a whole slide for every layout, also with empty fields', function () {
    for (const layout of LAYOUTS) {
      const { code, problems } = slideCode(layout, emptyFields())
      expect(problems, layout).to.deep.equal([])
      expect(code.match(/\\begin\{frame\}/g), layout).to.have.length(1)
      expect(code.endsWith('\n\\end{frame}'), layout).to.equal(true)
      for (const line of code.split('\n')) expect(line.length).to.be.below(101)
      const open = [...code.matchAll(/\\begin\{([^}]+)\}/g)].map(m => m[1])
      const closed = [...code.matchAll(/\\end\{([^}]+)\}/g)].map(m => m[1])
      expect(open.sort()).to.deep.equal(closed.sort())
    }
  })

  it('escapes words and keeps formulas', function () {
    const { code } = slideCode(
      'points',
      fields({ title: 'A & B: 50%', points: 'a_b\n- $x^2$\n- [2] c\n#1 <2>' })
    )
    expect(code).to.equal(
      [
        '\\begin{frame}{A \\& B: 50\\%}',
        '  \\begin{itemize}',
        '    \\item a\\_b',
        '      \\begin{itemize}',
        '        \\item $x^2$',
        '        \\item{} [2] c',
        '      \\end{itemize}',
        '    \\item \\#1 \\textless{}2\\textgreater{}',
        '  \\end{itemize}',
        '\\end{frame}',
      ].join('\n')
    )
  })

  it('reads points below points', function () {
    expect(pointsOf('one\n  two\n- three\n\n* four\nfive')).to.deep.equal([
      { text: 'one', level: 0 },
      { text: 'two', level: 1 },
      { text: 'three', level: 1 },
      { text: 'four', level: 1 },
      { text: 'five', level: 0 },
    ])
    expect(pointsOf('- one\n- two')[0].level).to.equal(0)
  })

  it('shows an example only while nothing is written in an optional field', function () {
    expect(shownFields('thanks', emptyFields()).name).to.equal('Your name')
    expect(shownFields('thanks', fields({ email: 'a@b.in' })).name).to.equal('')
    expect(shownFields('points', emptyFields()).title).not.to.equal('')
    const titled = shownFields('columns', fields({ title: 'Mine' }))
    expect(titled.title).to.equal('Mine')
    expect(titled.leftHeading).not.to.equal('')
    expect(
      shownFields('columns', fields({ left: 'one' })).leftHeading
    ).to.equal('')
    expect(shownFields('picture', emptyFields()).title).to.equal('')
  })

  it('makes a table without the empty rows and columns', function () {
    const rows = [
      ['', 'Ours', '', ''],
      ['', '', '', ''],
      ['[1]', '95%', '$2 \\pm 1$', ''],
    ]
    expect(shownRows(rows)).to.deep.equal([
      ['', 'Ours', ''],
      ['[1]', '95%', '$2 \\pm 1$'],
    ])
    const { code, needs } = slideCode('table', fields({ rows }))
    expect(needs.packages).to.deep.equal([{ name: 'booktabs' }])
    expect(code).to.include('\\begin{tabular}{lcc}')
    expect(code).to.include('    & \\textbf{Ours} & \\\\\n    \\midrule')
    // [1] after \\ would be a length
    expect(code).to.include('    {}[1] & 95\\% & $2 \\pm 1$ \\\\')
  })

  it('takes the $ signs off an equation and reads its letters', function () {
    const { code, problems } = slideCode(
      'equation',
      fields({
        equation: '$$E = mc^2$$',
        terms: 'E = energy\n$m$: mass\nwords',
      })
    )
    expect(problems).to.deep.equal([])
    expect(code).to.include('  \\[\n    E = mc^2\n  \\]')
    expect(code).to.include('\\item[$E$] energy')
    expect(code).to.include('\\item[$m$] mass')
    expect(code).to.include('\\item words')
    expect(termsOf('\\alpha = an angle')[0]).to.deep.equal({
      sign: '\\alpha',
      meaning: 'an angle',
    })
  })

  it('leaves program code as it is', function () {
    const code = 'x = "50%" # {\n\tif x_1 & 2:\n'
    const result = slideCode('code', fields({ code }))
    expect(result.code).to.include('\\begin{frame}[fragile]')
    expect(result.code).to.include(
      '\nx = "50%" # {\n    if x_1 & 2:\n\\end{lst'
    )
    expect(result.needs.packages).to.deep.equal([{ name: 'listings' }])
    const accents = slideCode('code', fields({ code: 'print(“é”)' }))
    expect(accents.code).to.include('\\begin{verbatim}\nprint("é")\n')
    expect(accents.needs.packages).to.equal(undefined)
  })

  it('names what cannot be written', function () {
    const problem = (layout: (typeof LAYOUTS)[number], more: Partial<Fields>) =>
      slideCode(layout, fields(more)).problems[0]
    expect(problem('points', { points: 'costs $5' })).to.deep.equal({
      field: 'points',
      problem: 'dollar',
    })
    expect(problem('code', { code: '\\end{frame}' })?.problem).to.equal('end')
    expect(problem('code', { code: 'a ≤ b' })?.problem).to.equal('letters')
    expect(problem('points', { points: '\\verb|x|' })?.problem).to.equal(
      'verbatim'
    )
    expect(
      problem('statement', { statement: '\\end{frame}' })?.problem
    ).to.equal('structure')
    expect(problem('equation', { equation: '\\frac{1' })?.problem).to.equal(
      'braces'
    )
    expect(problem('thanks', { email: 'me at home' })?.problem).to.equal(
      'address'
    )
  })

  it('makes links that LaTeX can read', function () {
    const { code } = slideCode(
      'thanks',
      fields({ email: 'a_b@x.in', link: 'x.in/a%20b#c' })
    )
    expect(code).to.include('\\href{mailto:a_b@x.in}{\\texttt{a\\_b@x.in}}')
    expect(code).to.include('\\href{https://x.in/a\\%20b\\#c}')
  })

  it('leaves the slide of a section to a theme that makes it', function () {
    const title = fields({ section: 'Results' })
    expect(
      slideCode('section', title, { hasSectionSlides: true }).code
    ).to.equal('\\section{Results}')
    expect(slideCode('section', title).code).to.match(
      /^\\section\{Results\}\n\\begin\{frame\}/
    )
  })

  it('uses the chosen picture', function () {
    const { code } = slideCode('picture', fields({ picture: 'img/a b.png' }))
    expect(code).to.include('keepaspectratio]{img/a b.png}')
    expect(code).not.to.include('example-image')
  })
})

describe('slide helper: equations and Hindi', function () {
  it('takes an equation out of whatever stands around it', function () {
    expect(equationTex('$$E = mc^2$$')).to.equal('E = mc^2')
    expect(
      equationTex('\\begin{equation}\\label{eq:a} x \\end{equation}')
    ).to.equal('x')
    expect(
      equationTex('\\begin{align*}a &= b \\\\ c &= d\\end{align*}')
    ).to.equal('\\begin{aligned}\na &= b \\\\ c &= d\n\\end{aligned}')
  })

  it('gives rows an environment, and only once', function () {
    expect(equationTex('a &= b \\\\ c &= d')).to.match(/^\\begin\{aligned\}/)
    expect(equationTex('a = b \\\\ c')).to.match(/^\\begin\{gathered\}/)
    for (const tex of [
      'A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
      '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}',
      'x = \\text{A \\& B}',
      '\\begin{align} no end',
    ])
      expect(equationTex(tex)).to.equal(tex)
  })

  it('keeps a star at the start of a row', function () {
    const { code } = slideCode('table', {
      ...emptyFields(),
      rows: [
        ['', 'A'],
        ['x', '1'],
        ['*y', '2'],
      ],
    })
    expect(code).to.include('{}*y & 2')
  })

  it('prints Hindi as the document does', function () {
    const code = '\\texthindi{नमस्ते} x'
    expect(withHindi('x', '').lines).to.deep.equal([])
    expect(withHindi(code, '\\documentclass{beamer}').lines).to.include(
      '\\usepackage{polyglossia}'
    )
    expect(
      withHindi(
        code,
        '\\usepackage{fontspec}\n\\newfontfamily\\dev[Script=Devanagari]{Noto Sans Devanagari}'
      )
    ).to.deep.equal({ code: '{\\dev नमस्ते} x', lines: [] })
  })
})
