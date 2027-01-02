import { expect } from 'chai'
import { readDocument, type DocumentMap } from '../../frontend/js/read-document'
import { plainText } from '../../frontend/js/latex-scan'
import { scanBib, shortAuthors } from '../../frontend/js/bib-scan'
import { chapterRows, findInsights } from '../../frontend/js/map-insights'
import { sampleThesis } from './sample-thesis'

const inBody = (body: string, preamble = '', type = 'article') =>
  `\\documentclass{${type}}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`

const read = (files: Record<string, string> | string, root = 'main.tex') =>
  readDocument(
    new Map(
      Object.entries(typeof files === 'string' ? { 'main.tex': files } : files)
    ),
    root
  )
const find = (map: DocumentMap, label: string) =>
  map.nodes.find(node => node.labels.includes(label))!
const kinds = (map: DocumentMap, kind: string) =>
  map.nodes.filter(node => node.kind === kind)
const arrows = (map: DocumentMap, kind: string) => {
  const name = (id: string) => {
    const node = map.nodes.find(n => n.id === id)!
    return node.labels[0] ?? node.title
  }
  return map.edges
    .filter(edge => edge.kind === kind)
    .map(edge => `${name(edge.from)}>${name(edge.to)}`)
}

describe('project map: reading the document', function () {
  it('keeps headings after a verbatim percent when an earlier group is unclosed', async function () {
    const map = await read(
      inBody('\\section{' + 'a'.repeat(1100) + '\n\\verb|%| \\section{Visible}')
    )
    expect(kinds(map, 'section').map(node => node.title)).to.deep.equal([
      'Visible',
    ])
  })

  it('keeps a heading after inline verbatim with a brace delimiter', async function () {
    const map = await read(inBody('\\verb{% example{ \\section{Visible}'))
    expect(kinds(map, 'section').map(node => node.title)).to.deep.equal([
      'Visible',
    ])
  })

  it('finds headings with their numbers, words and places', async function () {
    const map = await read(
      inBody(
        `One two three.
\\chapter{First}
Four five $x + y$ six.
\\section{Inside}
seven eight % not these words
\\chapter*{Thanks}
nine
\\chapter{Second}
\\section[Short]{A \\textbf{bold} title}
\\appendix
\\chapter{More}`,
        '',
        'report'
      )
    )
    expect(
      kinds(map, 'section').map(n => [n.number, n.title, n.words, n.allWords])
    ).to.deep.equal([
      ['1', 'First', 3, 5],
      ['1.1', 'Inside', 2, 2],
      ['', 'Thanks', 1, 1],
      ['2', 'Second', 0, 0],
      ['2.1', 'A bold title', 0, 0],
      ['A', 'More', 0, 0],
    ])
    expect(map.nodes[0].words).to.equal(3)
    expect(map.nodes[0].allWords).to.equal(9)
    expect(map.chapters).to.have.length(4)
    expect(kinds(map, 'section')[1].place).to.deep.equal({
      path: 'main.tex',
      line: 7,
    })
  })

  it('takes the highest headings as chapters when there is no chapter', async function () {
    const map = await read(
      inBody('\\section{A}\\subsection{B}\\subsection{C}\\section{D}')
    )
    expect(map.chapters).to.have.length(2)
    expect(kinds(map, 'section').map(n => n.number)).to.deep.equal([
      '1',
      '1.1',
      '1.2',
      '2',
    ])
  })

  it('gives no numbers where the class prints other ones', async function () {
    const map = await read(inBody('\\section{A}', '', 'IEEEtran'))
    expect(kinds(map, 'section')[0].number).to.equal('')
  })

  it('follows \\input, \\include, \\import and subfiles', async function () {
    const map = await read(
      {
        'thesis/main.tex': inBody(
          `\\include{chapters/one}\\input chapters/two
\\import{parts/}{three}\\subfile{four.tex}`,
          '',
          'report'
        ),
        'thesis/chapters/one.tex': '\\chapter{One}\\input{chapters/deep}',
        'thesis/chapters/deep.tex': '\\section{Deep}',
        'thesis/chapters/two.tex': '\\chapter{Two}',
        'thesis/parts/three.tex': '\\chapter{Three}',
        'thesis/four.tex':
          '\\documentclass[main.tex]{subfiles}\nnot text\n\\begin{document}\n\\chapter{Four} some words\n\\end{document}\nrubbish',
        'thesis/old.tex': '\\chapter{Old}',
      },
      'thesis/main.tex'
    )
    expect(kinds(map, 'section').map(n => n.title)).to.deep.equal([
      'One',
      'Deep',
      'Two',
      'Three',
      'Four',
    ])
    expect(kinds(map, 'section')[4].words).to.equal(2)
    expect(map.unusedFiles).to.deep.equal(['thesis/old.tex'])
  })

  it('takes slides and the boxes of a poster as headings', async function () {
    const slides = await read(
      inBody(
        `\\section{Method}\\begin{frame}[label=how]{How} we did it\\end{frame}
\\begin{frame}\\frametitle{Why} so\\end{frame}\\begin{frame}only words\\end{frame}\\ref{how}`,
        '',
        'beamer'
      )
    )
    expect(kinds(slides, 'section').map(n => [n.title, n.words])).to.eql([
      ['Method', 0],
      ['How', 3],
      ['Why', 3],
    ])
    expect(slides.missingReferences).to.deep.equal([])
    const poster = await read(
      inBody('\\block{Aim}{Three more words}\\block{Result}{One}')
    )
    expect(poster.chapters).to.have.length(2)
    expect(kinds(poster, 'section')[0].words).to.equal(3)
  })

  it('survives files that include each other', async function () {
    const map = await read({
      'main.tex': inBody('\\section{A}\\input{b}'),
      'b.tex': '\\section{B}\\input{main}\\input{b}',
    })
    expect(kinds(map, 'section')).to.have.length(2)
  })

  it('finds floats, their captions, images and what refers to them', async function () {
    const map = await read(
      inBody(`\\section{S}\\label{s}
\\begin{figure*}
  \\begin{subfigure}{.5\\textwidth}\\includegraphics[width=1cm]{a}\\caption{Left}\\label{f:a}\\end{subfigure}
  \\includegraphics{b.png}
  \\caption[Short]{Both \\emph{sides} of $x_1$, from \\cite{k}}
  \\label{f}
\\end{figure*}
\\begin{longtable}{ll}\\caption{Long}\\label{t}\\\\ a & b\\end{longtable}
\\begin{table}\\caption{Never}\\end{table}
\\cref{f,t} and \\hyperref[f:a]{this} and \\autoref{s}`)
    )
    const [figure] = kinds(map, 'figure')
    expect(kinds(map, 'figure')).to.have.length(1)
    expect(figure.images).to.deep.equal(['a', 'b.png'])
    expect(figure.labels).to.deep.equal(['f:a', 'f'])
    // the name of the whole figure, not of its first part
    expect([figure.number, figure.title]).to.deep.equal([
      '1',
      'Both sides of x_1, from',
    ])
    expect(figure.mentions).to.equal(2)
    expect(kinds(map, 'table').map(n => [n.number, n.title])).to.deep.equal([
      ['1', 'Long'],
      ['2', 'Never'],
    ])
    expect(arrows(map, 'refers')).to.deep.equal(['s>f:a', 's>t'])
    expect(arrows(map, 'cites')).to.deep.equal(['f:a>k'])
    expect(findInsights(map).unmentioned.map(n => n.title)).to.deep.equal([
      'Never',
    ])
  })

  it('finds labelled formulas, one for each label', async function () {
    const map = await read(
      inBody(`\\section{S}
\\begin{equation}\\label{one} E = mc^2 \\end{equation}
\\begin{align}
  a &= b \\label{two} \\\\
  c &= d \\nonumber \\\\
  e &= f \\label{three}
\\end{align}
\\begin{equation} no = label \\end{equation}
\\eqref{three}`)
    )
    expect(kinds(map, 'equation').map(n => n.source)).to.deep.equal([
      'E = mc^2',
      'a &= b',
      'e &= f',
    ])
    expect(find(map, 'three').mentions).to.equal(1)
    expect(map.nodes[0].allWords).to.equal(0)
  })

  it('knows the theorems that the project defines', async function () {
    const map = await read(
      inBody(
        `\\begin{lem}[Zorn]\\label{z} words \\ref{x} \\end{lem}
\\begin{satz}{Big one}{big}text\\end{satz}\\begin{claim}[label=c, name=Small]x\\end{claim}
\\begin{definition}\\label{x}y\\end{definition} \\ref{thm:big}\\ref{c}`,
        `\\newtheorem{lem}{Lemma}[section]
\\newtcbtheorem{satz}{Theorem}{colback=red}{thm}
\\declaretheorem[name=Claim]{claim}`
      )
    )
    expect(
      kinds(map, 'theorem').map(n => [n.kindName, n.title, n.labels[0]])
    ).to.deep.equal([
      ['Lemma', 'Zorn', 'z'],
      ['Theorem', 'Big one', 'thm:big'],
      ['Claim', 'Small', 'c'],
      ['Definition', '', 'x'],
    ])
    expect(arrows(map, 'refers')).to.include('z>x')
    expect(map.missingReferences).to.deep.equal([])
  })

  it('reads through macros that hide references and formulas', async function () {
    const map = await read({
      'main.tex': inBody(
        `\\section{S}\\label{s}\\be a=b \\label{e}\\ee words \\eq{e} \\by{k} \\fig{pic}{Nice}{f}`,
        '\\input{macros}'
      ),
      'macros.tex': `\\newcommand{\\eq}[1]{Eq.~(\\ref{#1})}
\\def\\be{\\begin{equation}}\\def\\ee{\\end{equation}}
\\newcommand\\by[2][]{\\citep[#1]{#2}}
\\newcommand{\\fig}[3]{\\begin{figure}\\includegraphics{#1}\\caption{#2}\\label{#3}\\end{figure}}`,
    })
    expect(find(map, 'e').mentions).to.equal(1)
    expect(find(map, 'e').source).to.equal('a=b')
    expect(find(map, 'f').title).to.equal('Nice')
    expect(find(map, 'f').images).to.deep.equal(['pic'])
    expect(kinds(map, 'paper').map(n => n.title)).to.deep.equal(['k'])
    expect(map.unusedFiles).to.deep.equal([])
  })

  it('does not read comments, verbatim text and what is switched off', async function () {
    const map = await read(
      inBody(`\\section{S}
% \\section{Comment} \\ref{no}
100\\% \\label{yes}
\\begin{verbatim}
\\section{Shown} \\ref{no} $
\\end{verbatim}
\\verb|\\ref{no}| \\lstinline{\\ref{no}}
\\iffalse \\section{Off} \\ifodd1 a \\fi \\ref{no} \\fi
\\begin{comment}\\section{C}\\end{comment}
\\begin{lstlisting}[caption={Code}, label=lst]
\\ref{no}
\\end{lstlisting}
\\ref{yes} \\ref{lst}`)
    )
    expect(kinds(map, 'section').map(n => n.title)).to.deep.equal(['S'])
    expect(map.missingReferences).to.deep.equal([])
    expect(kinds(map, 'listing')[0].title).to.equal('Code')
  })

  it('keeps going through broken LaTeX', async function () {
    const map = await read(
      inBody(`\\section{Fine}
a price of $5 and no more

next words here
\\begin{equation} x = \\label{e
\\section{Unclosed
\\begin{figure} \\caption{Open
\\section{Later}\\label{l}
\\end{itemize} \\ref{l} \\cite{ \\ref{} \\cite{,}`)
    )
    expect(kinds(map, 'section').map(n => n.title)).to.deep.equal([
      'Fine',
      'Later',
    ])
    expect(kinds(map, 'section')[0].words).to.be.greaterThan(5)
    for (const source of [
      '',
      '\\',
      '{',
      '\\begin{',
      '%',
      '$',
      '\\verb',
      '\\input',
      '\\cites(',
      '\\def',
      '\\newcommand',
      '\\begin{document',
    ]) {
      await read(source)
      await read(inBody(source))
    }
  })

  it('reads the bibliography and finds keys without an entry', async function () {
    const map = await read({
      'main.tex': inBody(
        `\\section{S}\\citep[see][p.~2]{a,B}\\textcite{a}\\cites[1]{a}[2]{gone}\\nocite{quiet}
\\ref{nowhere}

\\ref{nowhere}\\bibliography{refs}`
      ),
      'refs.bib': `@article{a, author={Rao, Asha}, year=2020, title={One}}
@book{b, author="Dev Negi and Van der Berg, Jan", title="Two", date={2019-03}}
@misc{quiet, title={Q}} @comment{x, y} @misc{spare, title={S}}`,
      'other.bib': '@misc{gone, title={In a file that is not used}}',
    })
    expect(
      kinds(map, 'paper').map(n => [n.authors, n.year, n.mentions, n.source])
    ).to.deep.equal([
      ['Rao', '2020', 3, ''],
      ['Negi and Van der Berg', '2019', 1, ''],
      ['', '', 1, 'missing'],
    ])
    expect(map.uncited.map(({ entry }) => entry.key)).to.deep.equal([])
    expect(map.missingCitations.map(m => m.key)).to.deep.equal(['gone'])
    expect(map.missingReferences).to.have.length(1)
    expect(map.missingReferences[0].places.map(p => p.line)).to.deep.equal([
      5, 7,
    ])
  })

  it('lists entries that are never cited, unless all are asked for', async function () {
    const bib = '@misc{a, title={A}}\n@misc{b, title={B}}'
    const one = await read({ 'main.tex': inBody('\\cite{a}'), 'x.bib': bib })
    expect(one.uncited.map(({ entry }) => entry.key)).to.deep.equal(['b'])
    const all = await read({
      'main.tex': inBody('\\cite{a}\\nocite{*}'),
      'x.bib': bib,
    })
    expect(all.uncited).to.deep.equal([])
  })

  it('reads a bibliography that is written by hand', async function () {
    const map = await read(
      inBody(`\\cite{k}\\begin{thebibliography}{9}
\\bibitem{k} A. Rao, \\newblock \\emph{Slopes}, 1999.
\\bibitem[X]{l} B
\\end{thebibliography}`)
    )
    expect(kinds(map, 'paper')[0].year).to.equal('1999')
    expect(kinds(map, 'paper')[0].title).to.equal('A. Rao, Slopes, 1999.')
    expect(map.uncited).to.have.length(1)
  })

  it('makes no claim about references when labels come from elsewhere', async function () {
    const map = await read(
      inBody('\\ref{other:x}', '\\externaldocument{other}')
    )
    expect(map.missingReferences).to.deep.equal([])
  })

  it('finds the main file by itself, or reads the parts', async function () {
    const map = await readDocument(
      new Map([
        ['notes/x.tex', inBody('\\section{No}')],
        ['thesis.tex', inBody('\\section{Yes}')],
      ]),
      null
    )
    expect(map.rootPath).to.equal('thesis.tex')
    const parts = await readDocument(
      new Map([
        ['ch10.tex', '\\chapter{Ten}'],
        ['ch2.tex', '\\chapter{Two}\\input{sub}'],
        ['sub.tex', '\\section{Sub}'],
      ]),
      null
    )
    expect(kinds(parts, 'section').map(n => n.title)).to.deep.equal([
      'Two',
      'Sub',
      'Ten',
    ])
  })

  it('handles an empty project', async function () {
    for (const map of [
      await readDocument(new Map(), null),
      await read(''),
      await read(inBody('')),
    ]) {
      expect(map.nodes).to.have.length(1)
      expect(map.chapters).to.deep.equal([])
      expect(findInsights(map).empty).to.deep.equal([])
      expect(chapterRows(map)).to.deep.equal([])
    }
  })

  it('reads a thesis of 8 chapters, 60 figures and 150 papers quickly', async function () {
    const files = sampleThesis({ spareFiles: 290 })
    const start = performance.now()
    const map = await readDocument(files, 'main.tex')
    const time = performance.now() - start
    expect(map.title).to.equal('Landslides in the Western Himalaya')
    expect(map.chapters).to.have.length(8)
    expect(kinds(map, 'figure')).to.have.length(60)
    expect(kinds(map, 'paper').length).to.be.greaterThan(100)
    expect(map.unusedFiles).to.have.length(290)
    expect(map.missingReferences).to.deep.equal([])
    const insights = findInsights(map)
    expect(insights.unmentioned).to.have.length(6)
    expect(insights.long.map(({ node }) => node.title)).to.include('Results')
    expect(insights.short.map(({ node }) => node.title)).to.include(
      'Conclusions and future work'
    )
    expect(insights.uncited.map(({ entry }) => entry.key)).to.include(
      'neverread'
    )
    const rows = chapterRows(map)
    expect(rows.reduce((sum, row) => sum + row.figures, 0)).to.equal(60)
    expect(rows[0].equations).to.equal(3)
    expect(rows[0].citations).to.be.greaterThan(10)
    expect(time).to.be.lessThan(1500)
  })
})

describe('project map: text helpers', function () {
  it('writes LaTeX as plain text', function () {
    expect(plainText('Caf\\\'e \\& M\\"{o}ssbauer~effect--now')).to.equal(
      'Café & Mössbauer effect–now'
    )
    expect(plainText('The $\\alpha$ phase\\label{x} of \\textit{Fe}')).to.equal(
      'The α phase of Fe'
    )
    expect(plainText('\\texorpdfstring{$H_2$}{H2} storage')).to.equal(
      'H2 storage'
    )
  })

  it('shortens the names of authors', function () {
    expect(shortAuthors('Rao, Asha')).to.equal('Rao')
    expect(shortAuthors('Asha Rao and Dev Negi')).to.equal('Rao and Negi')
    expect(shortAuthors('A Rao and B Negi and C Bose')).to.equal('Rao et al.')
    expect(shortAuthors('Rao, A and others')).to.equal('Rao et al.')
    expect(shortAuthors('{World Health Organization}')).to.equal(
      'World Health Organization'
    )
    expect(shortAuthors('Ludwig van Beethoven')).to.equal('van Beethoven')
  })

  it('reads .bib files with mistakes in them', function () {
    const entries = scanBib(`% someone@mail.com
@article{one, title={Open {brace}, year=2001
@inproceedings{two,
  title = "With " # jan # {parts},
  author = {A, B},
  year = {in press},
}
@misc(three, title={Round})`)
    expect(entries.map(e => e.key)).to.deep.equal(['one', 'two', 'three'])
    expect(entries[1].authors).to.equal('A')
    expect(entries[1].year).to.equal('in press')
    expect(entries[2].title).to.equal('Round')
  })

  it('bounds repeated diamond includes and stops when aborted', async function () {
    const files = new Map<string, string>()
    const depth = 16
    files.set(
      'main.tex',
      '\\documentclass{article}\\begin{document}\\input{n0a}\\input{n0b}\\end{document}'
    )
    for (let i = 0; i < depth; i++) {
      const body = `\\section{L${i}}\\input{n${i + 1}a}\\input{n${i + 1}b}`
      files.set(`n${i}a.tex`, body)
      files.set(`n${i}b.tex`, body)
    }
    files.set(`n${depth}a.tex`, '\\section{Leaf}')
    files.set(`n${depth}b.tex`, '\\section{Leaf}')
    const map = await readDocument(files, 'main.tex')
    expect(map.nodes.length).to.be.at.most(2005)

    const controller = new AbortController()
    controller.abort()
    let rejected = false
    try {
      await readDocument(files, 'main.tex', () => {}, controller.signal)
    } catch (error) {
      rejected = (error as Error).name === 'AbortError'
    }
    expect(rejected).to.be.true
  })

  it('computes insights quickly for many chapters', function () {
    const nodes = Array.from({ length: 12000 }, (_, i) => ({
      id: `section:${i}`,
      kind: 'section' as const,
      level: 1,
      number: String(i + 1),
      title: `Chapter ${i + 1}`,
      kindName: '',
      labels: [],
      place: { path: 'main.tex', line: i + 1 },
      words: 0,
      allWords: 0,
      parent: 'document:0',
      chapter: `section:${i}`,
      images: [],
      source: '',
      hasCaption: false,
      authors: '',
      year: '',
      mentions: 0,
      firstMention: null,
    }))
    const start = Date.now()
    const insights = findInsights({
      rootPath: 'main.tex',
      title: '',
      nodes,
      edges: [],
      chapters: nodes.map(node => node.id),
      uncited: [],
      missingReferences: [],
      missingCitations: [],
      unusedFiles: [],
      fileCount: 1,
    })
    expect(Date.now() - start).to.be.lessThan(200)
    expect(insights.empty).to.have.length(12000)
  })
})
