import { expect } from 'chai'
import {
  checkPreamble,
  ctanPage,
  duplicateRange,
  packageInfo,
  readPreamble,
  seemsUnused,
  textToSearch,
} from '../../frontend/js/preamble-lines'

const main = (preamble: string, body = 'Hello') =>
  `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`
const notes = (preamble: string, body?: string, documentClass = 'article') => {
  const text = main(preamble, body).replace('article', documentClass)
  return checkPreamble(
    readPreamble(text),
    textToSearch(new Map([['main.tex', text]]))
  ).flatMap(({ notes, source }) =>
    notes.map(({ key, isProblem }) =>
      [source, key.replace('explain_latex_', ''), isProblem].join(' ')
    )
  )
}
const load = (...names: string[]) =>
  names.map(name => `\\usepackage{${name}}`).join('\n')

describe('explain this LaTeX: the preamble', function () {
  it('reads every line in order', function () {
    const text = `% my file
% second
\\documentclass[12pt]{article} % why
\\usepackage[margin=2cm]{geometry}

\\usepackage{amsmath, amssymb}
\\newcommand{\\R}{\\mathbb{R}}
\\setlength{\\parindent}{0pt} \\parskip=6pt
\\def\\x#1{\\textbf{#1}}
\\let\\phi\\varphi
\\hypersetup{
  colorlinks=true
}
\\title{A}
\\begin{document}
\\section{No}
`
    expect(
      readPreamble(text).map(({ line, source }) => [line, source])
    ).to.deep.equal([
      [1, '% my file\n% second'],
      [3, '\\documentclass[12pt]{article}'],
      [4, '\\usepackage[margin=2cm]{geometry}'],
      [6, '\\usepackage{amsmath, amssymb}'],
      [7, '\\newcommand{\\R}{\\mathbb{R}}'],
      [8, '\\setlength{\\parindent}{0pt}'],
      [8, '\\parskip=6pt'],
      [9, '\\def\\x#1{\\textbf{#1}}'],
      [10, '\\let\\phi\\varphi'],
      [11, '\\hypersetup{\n  colorlinks=true\n}'],
      [14, '\\title{A}'],
    ])
    const [, , geometry, ams] = readPreamble(text)
    expect(geometry).to.include({ options: 'margin=2cm' })
    expect(ams.packages).to.deep.equal(['amsmath', 'amssymb'])
  })

  it('survives broken and strange preambles', function () {
    for (const text of [
      '',
      '\\usepackage{',
      '\\usepackage[a{b}',
      '\\def',
      '\\let\\a',
      '}}}',
      '{ unfinished',
      'text $x$ & ~ \\\\',
      '\\makeatletter\n\\@ifpackageloaded{x}{}{}\n\\makeatother',
      '\\usepackage{%\n amsmath, % maths\n bm}',
    ]) {
      expect(() => checkPreamble(readPreamble(text), ''), text).to.not.throw()
    }
    expect(
      readPreamble('\\usepackage{%\n amsmath, % maths\n bm}')[0].packages
    ).to.deep.equal(['amsmath', 'bm'])
  })

  it('finds lines that stand twice', function () {
    const used = '\\includegraphics{a}'
    expect(notes(load('graphicx', 'graphicx'), used)).to.deep.equal([
      '\\usepackage{graphicx} duplicate false',
    ])
    expect(
      notes('\\usepackage{graphicx}\n\\usepackage[draft]{graphicx}', used)
    ).to.deep.equal(['\\usepackage[draft]{graphicx} again_options true'])
    expect(
      notes('\\usepackage[draft]{graphicx}\n\\usepackage{graphicx}', used)
    ).to.deep.equal(['\\usepackage{graphicx} again false'])
  })

  it('speaks of an option clash only when LaTeX does', function () {
    const again = (first: string, second: string, name: string) =>
      notes(
        `\\usepackage[${first}]{${name}}\n\\usepackage[${second}]{${name}}`,
        '\\textcolor{red}{a}'
      ).map(note => note.replace(/.* (\S+ \S+)$/, '$1'))
    expect(again('a4paper, margin=2cm', 'a4paper', 'geometry')).to.deep.equal([
      'again false',
    ])
    expect(again('margin=2cm', 'left=3cm', 'geometry')).to.deep.equal([
      'again_options true',
    ])
    // these take the new options, so the line is needed
    expect(again('dvipsnames', 'table', 'xcolor')).to.deep.equal([])
    expect(again('T1', 'T2A', 'fontenc')).to.deep.equal([])
  })

  it('does not call a line with options useless', function () {
    const beamer = (line: string) => notes(line, 'a', 'beamer')
    expect(beamer('\\usepackage[table]{xcolor}')).to.deep.equal([])
    expect(beamer('\\usepackage[hidelinks]{hyperref}')).to.deep.equal([
      '\\usepackage[hidelinks]{hyperref} loaded_options true',
    ])
    expect(
      notes('\\usepackage[hyphens]{url}\n\\usepackage{hyperref}', '\\url{a}')
    ).to.deep.equal([])
    expect(
      notes('\\usepackage{hyperref}\n\\usepackage[hyphens]{url}', '\\url{a}')
    ).to.deep.equal(['\\usepackage[hyphens]{url} loaded_options true'])
    expect(notes('\\usepackage[compact]{titlesec}')).to.deep.equal([])
    expect(notes('\\usepackage[doublespacing]{setspace}')).to.deep.equal([])
  })

  it('leaves the two branches of an \\if alone', function () {
    const text = main(
      '\\ifxetex\n\\usepackage{polyglossia}\n\\usepackage{bm}\n\\else\n\\usepackage{babel}\n\\usepackage{bm}\n\\fi'
    )
    const lines = checkPreamble(readPreamble(text), text)
    expect(lines.flatMap(({ notes }) => notes)).to.deep.equal([])
    expect(lines.some(({ isDuplicate }) => isDuplicate)).to.equal(false)
    expect(
      notes(`\\newif\\ifdraft\n${load('bm', 'bm')}`, '$\\bm a$')
    ).to.have.length(1)
  })

  it('finds packages that clash', function () {
    expect(notes(load('cite', 'biblatex'), '\\cite{a}')).to.deep.equal([
      '\\usepackage{biblatex} clash true',
    ])
    expect(notes(load('siunitx', 'physics'), '\\qty{1}{\\m}')).to.deep.equal([
      '\\usepackage{physics} clash true',
    ])
    expect(notes(load('subfig', 'subcaption'), '\\subfloat{a}')).to.deep.equal([
      '\\usepackage{subcaption} same_job false',
    ])
    expect(notes(load('enumitem'), '\\setlist{nosep}', 'beamer')).to.deep.equal(
      ['\\usepackage{enumitem} class_clash true']
    )
  })

  it('finds a wrong order', function () {
    expect(notes(load('cleveref', 'hyperref'), '\\cref{a}')).to.deep.equal([
      '\\usepackage{cleveref} order true',
    ])
    expect(notes(load('hyperref', 'cleveref'), '\\cref{a}')).to.deep.equal([])
    expect(
      notes(load('hyperref', 'graphicx'), '\\includegraphics{a}')
    ).to.deep.equal(['\\usepackage{hyperref} hyperref_late false'])
    expect(notes('\\usepackage{hyperref,cleveref}', '\\cref{a}')).to.deep.equal(
      []
    )
    expect(notes('\\usepackage{cleveref,hyperref}', '\\cref{a}')).to.deep.equal(
      ['\\usepackage{cleveref,hyperref} order true']
    )
  })

  it('says what seems not to be used, and only when it can know', function () {
    expect(notes(load('booktabs', 'microtype', 'mypackage'))).to.deep.equal([
      '\\usepackage{booktabs} unused false',
    ])
    expect(notes(load('booktabs'), '\\toprule')).to.deep.equal([])
    expect(notes(load('booktabs'), '% \\toprule')).to.have.length(1)
    const text = main(load('booktabs'))
    expect(checkPreamble(readPreamble(text), null)[1].notes).to.deep.equal([])
    // used in a command of one's own
    expect(
      notes(`${load('amsmath')}\n\\newcommand{\\f}{\\dfrac12}`)
    ).to.deep.equal([])
  })

  const uses: [string, string][] = [
    ['amsmath', '\\begin{align*}a\\end{align*}'],
    ['amsmath', '\\tfrac12'],
    ['float', '\\begin{figure}[H]'],
    ['float', '\\begin{table}[!H]'],
    ['cleveref', '\\Cref{a}'],
    ['cleveref', '\\crefrange{a}{b}'],
    ['siunitx', '\\begin{tabular}{l S[table-format=1.2]}'],
    ['enumitem', '\\begin{enumerate}[label=(a)]'],
    ['fancyhdr', '\\pagestyle{fancy}'],
    ['caption', '\\caption*{a}'],
    ['lastpage', '\\pageref{LastPage}'],
    ['array', '\\begin{tabular}{>{\\bfseries}l}'],
    ['xcolor', '\\rowcolors{2}{a}{b}'],
    ['circuitikz', '\\draw (0,0) to[R] (1,0);'],
    ['fontawesome5', '\\faGithub'],
    ['subcaption', '\\begin{subfigure}[b]{1cm}'],
    ['tikz', '\\begin{tikzcd}'],
    ['multicol', '\\begin{multicols*}{2}'],
  ]
  for (const [name, text] of uses) {
    it(`sees ${name} in ${text}`, function () {
      expect(seemsUnused(name, '', text)).to.equal(false)
      expect(seemsUnused(name, '', 'Plain text, 10 percent.')).to.equal(true)
    })
  }

  it('can look for every package of the list', function () {
    for (const name of packageInfo.keys()) {
      expect(() => seemsUnused(name, '', 'a'), name).to.not.throw()
      expect(seemsUnused(name, '', 'Plain text.'), name).to.not.equal(false)
    }
    // a prefix is another command
    expect(seemsUnused('booktabs', '', '\\toprules')).to.equal(true)
  })

  it('knows what a class or another package loads', function () {
    expect(
      notes(load('graphicx'), '\\includegraphics{a}', 'beamer')
    ).to.deep.equal(['\\usepackage{graphicx} loaded_already false'])
    expect(notes(load('mathtools', 'amsmath'), '$x$')).to.deep.equal([
      '\\usepackage{amsmath} loaded_already false',
    ])
  })

  it('points to CTAN only for real packages', function () {
    expect(ctanPage('tikz')).to.equal('ctan.org/pkg/pgf')
    expect(ctanPage('geometry')).to.equal('ctan.org/pkg/geometry')
    expect(ctanPage('yquant')).to.equal('ctan.org/pkg/yquant')
    expect(ctanPage('my-own-package')).to.equal(null)
    expect(ctanPage('')).to.equal(null)
    expect(ctanPage('constructor')).to.equal(null)
  })

  it('removes only an exact second line that stands alone', function () {
    const text = main('\\usepackage{bm}\nA\n  \\usepackage{bm}\n% end')
    const line = readPreamble(text).filter(
      ({ name }) => name === 'usepackage'
    )[1]
    const range = duplicateRange(text, line)!
    expect(text.slice(0, range.from) + text.slice(range.to)).to.equal(
      main('\\usepackage{bm}\nA\n% end')
    )
    // others typed above it meanwhile
    const moved = `% new\n${text}`
    expect(duplicateRange(moved, line)!.from).to.equal(range.from + 6)
    // the first one is gone: the line is needed now
    expect(duplicateRange(text.replace('\\usepackage{bm}', ''), line)).to.equal(
      null
    )
    for (const shared of [
      '\\usepackage{bm}\n\\usepackage{bm} % why',
      '\\usepackage{bm}\n\\usepackage{bm}\\usepackage{tikz}',
    ]) {
      const text = main(shared)
      const line = readPreamble(text).filter(
        ({ packages }) => packages[0] === 'bm'
      )[1]
      expect(duplicateRange(text, line), shared).to.equal(null)
    }
  })

  it('strips repeated unclosed package options quickly', function () {
    const start = performance.now()
    expect(
      textToSearch(new Map([['main.tex', '\\usepackage['.repeat(40_000)]]))
    ).to.have.length.greaterThan(0)
    expect(performance.now() - start).to.be.below(1000)
  })
})
