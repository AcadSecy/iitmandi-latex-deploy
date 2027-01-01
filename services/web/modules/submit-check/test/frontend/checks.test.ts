import { expect } from 'chai'
import { maskLatex } from '../../frontend/js/document-text'
import {
  findLeftovers,
  findPrintedNotes,
  noteInComment,
} from '../../frontend/js/leftovers'
import { findFindings, summarise } from '../../frontend/js/findings'
import { toLimit, tidy } from '../../frontend/js/remembered'
import { compiled, findAll, noLimits, old, project, read } from './samples'

const article = (
  body: string,
  head = '\\title{Rain}\\author{Asha Rao}\\date{May}'
) =>
  project(
    {
      'main.tex': `\\documentclass{article}\n${head}\n\\begin{document}\n\\maketitle\n${body}\n\\end{document}`,
    },
    ['figures/Map.PNG', 'plot.pdf']
  )
const inBody = (body: string, head?: string) =>
  findAll(article(body, head), { compile: old() }).then(found => found.slice(1))

describe('ready to submit: the checks', function () {
  it('ends a comment at its own newline after unfinished inline code', function () {
    const source =
      '\\lstinline[language=TeX, % option\n mathescape=true]|unfinished\nNext'
    const { comments } = maskLatex(source)
    expect(comments.map(comment => comment.text)).to.deep.equal([' option'])
  })

  it('keeps a comment after inline verbatim with a brace delimiter', function () {
    const { comments } = maskLatex('\\verb{% example{% comment\nNext')
    expect(comments.map(comment => comment.text)).to.deep.equal([' comment'])
  })

  describe('leftover text', function () {
    const texts = (text: string) => findLeftovers(text).map(item => item.text)

    it('finds fields, also over two lines', function () {
      expect(texts('\\author{Your\n Full Name}')).to.deep.equal([
        'Your Full Name',
      ])
      expect(texts('\\title{Title}')).to.deep.equal(['Title'])
      expect(texts('\\newcommand{\\myname}{Name}')).to.deep.equal(['Name'])
      expect(texts('at [Your department] in')).to.deep.equal([
        '[Your department]',
      ])
      expect(texts('Dear <your name>,')).to.deep.equal(['<your name>'])
      expect(texts('Insert your abstract here.')).to.deep.equal([
        'Insert your abstract here',
      ])
    })

    it('finds filler', function () {
      expect(texts('\\lipsum[1-3]')).to.deep.equal(['\\lipsum'])
      expect(texts('\\blindtext \\Blindtext')).to.have.length(2)
      expect(texts('Lorem ipsum dolor sit')).to.deep.equal([
        'Lorem ipsum dolor',
      ])
      expect(
        texts('\\includegraphics[width=2cm]{example-image-a}')
      ).to.deep.equal(['example-image-a'])
    })

    it('leaves ordinary sentences alone', function () {
      for (const text of [
        'Write your name on the form and keep the title of the thesis short.',
        'Title of the Thesis: \\textbf{Rain}',
        '\\begin{tabular}{ll} {Title} & {Author} \\end{tabular}',
        'The author insert the key here. You can see it. \\textbf{Results}',
        'Roll number B250012 and B25177',
        '\\command[Your idea is fine]{x}',
        '\\section{Abstract} Your abstract idea',
        'We thank your department.',
      ]) {
        expect(texts(text), text).to.deep.equal([])
      }
    })

    it('tells the roll number of the template from other numbers', function () {
      expect(findLeftovers('\\rollnumber{B25001}')[0].kind).to.equal('number')
    })

    it('shows a sentence to its end', function () {
      expect(
        texts(
          'State the problem, why it matters, what you did and what you found, in about\none page. The'
        )
      ).to.deep.equal([
        'State the problem, why it matters, what you did and what you found, in about one page',
      ])
    })
  })

  describe('notes to oneself', function () {
    it('reads comments', function () {
      expect(noteInComment('% TODO: add the units')).to.equal(
        'TODO: add the units'
      )
      expect(noteInComment(' fixme: here')).to.equal('fixme: here')
      expect(noteInComment(' XXX check this')).to.equal('XXX check this')
      for (const text of [
        ' what to do here',
        ' todo list of the group',
        ' XXXXXXXX',
        ' shirts XXXL',
        ' \\todo{x}',
        ' mastodo: x',
      ]) {
        expect(noteInComment(text), text).to.equal(null)
      }
    })

    it('reads commands and words that are printed', function () {
      const found = findPrintedNotes(
        '\\todo[inline]{TODO add {units}} \\missingfigure{map} \\textbf{TODO} \\ref{TODO} \\cite[p.~1]{TODO-key} (TBD) \\listoftodos'
      )
      expect(found.map(note => [note.kind, note.text])).to.deep.equal([
        ['todo', 'TODO add {units}'],
        ['missing-figure', 'map'],
        ['todo', found[2].text],
        ['todo', found[3].text],
        ['list', ''],
      ])
      expect(found[2].text).to.match(/^TODO/)
      expect(found[3].text).to.match(/^TBD/)
      expect(findPrintedNotes('\\todototoc \\autodo TODOS')).to.deep.equal([])
    })

    it('lists them with their place', async function () {
      expect(
        await inBody('One % TODO: cite\n\\todo{Ask Meera}\nTwo')
      ).to.deep.equal([
        'comment: TODO: cite (main.tex:5)',
        'todo: Ask Meera (main.tex:6)',
      ])
    })
  })

  it('finds references without a label and sources without an entry', async function () {
    const files = article(
      'See \\ref{fig:no} and \\ref{fig:no}, \\cite{gone} and \\cite{rao}. Figure~?? too.\n\\bibliography{refs}'
    )
    files.files.set('refs.bib', '@book{rao, title={Rain}}')
    const { findings } = findFindings(await read(files), old(), noLimits)
    expect(
      findings.slice(1).map(f => [f.reason, f.quote, f.values.times])
    ).to.deep.equal([
      ['reference', 'fig:no', 2],
      ['citation', 'gone', 1],
      ['typed-question', 'Figure ??', undefined],
    ])
  })

  it('finds labels used twice, and says where the first is', async function () {
    const text = article(
      '\\section{A}\\label{a} a\n\\section{B}\\label{a} b\n\\newcommand{\\f}{\\label{a}}'
    )
    const { findings } = findFindings(await read(text), old(), noLimits)
    expect(findings).to.have.length(2)
    expect(findings[1]).to.deep.include({
      reason: 'label-twice',
      quote: 'a',
      place: { path: 'main.tex', line: 6 },
      values: { file: 'main.tex', line: 5 },
    })
  })

  it('finds figures and tables that nobody is told about', async function () {
    const figure = (inside: string) =>
      `\\begin{figure}\\includegraphics{plot}${inside}\\end{figure}\n`
    expect(
      await inBody(
        '\\section{A}\n' +
          figure('\\caption{One}\\label{one}') +
          figure('\\label{two}') +
          figure('\\caption{Three}') +
          figure('') +
          figure('\\caption{Five}\\label{five}') +
          'See \\ref{five}.\n\\begin{table}\\begin{tabular}{l}a\\end{tabular}\\end{table}\n'
      )
    ).to.deep.equal([
      'no-mention: One (main.tex:6)',
      'no-caption-mention: two (main.tex:7)',
      'no-label: Three (main.tex:8)',
      'no-caption: plot (main.tex:9)',
      'no-caption:  (main.tex:12)',
    ])
  })

  it('accepts a number typed by hand, own commands and ranges', async function () {
    const figure = (label: string) =>
      `\\begin{figure}\\includegraphics{plot}\\caption{C}${label}\\end{figure}\n`
    expect(
      await inBody(`\\section{A} See Fig.~1.\n${figure('')}`)
    ).to.deep.equal([])
    expect(
      await inBody(`\\section{A} \\seethis{a}\n${figure('\\label{a}')}`)
    ).to.deep.equal([])
    expect(
      await inBody(
        `\\section{A} Figures \\ref{a} to~\\ref{c}.\n${figure('\\label{a}')}${figure('\\label{b}')}${figure('\\label{c}')}`
      )
    ).to.deep.equal([])
  })

  it('finds empty sections, but no heading that goes straight on', async function () {
    expect(
      await inBody(
        '\\section{One}\\label{x}\n\\subsection{Two}\ntext\n\\section{Three \\emph{now}}\n% nothing\n\\newpage\n\\section{Four}\n\\input{table.txt}\n\\section*{Five}\n\\printbibliography\n\\section{Six}\n\\vspace{1cm}'
      )
    ).to.deep.equal([
      'empty-section: Three now (main.tex:8)',
      'empty-section: Six (main.tex:15)',
    ])
  })

  it('finds settings for drafts', async function () {
    const found = (head: string, body = 'x') =>
      inBody(body, `\\title{R}\\author{A}\n${head}`)
    expect(
      await found('\\includeonly{a}', '\\include{a}\\include{b}')
    ).to.deep.equal([
      'includeonly: \\includeonly{a} (main.tex:3)',
      'part: a (main.tex:6)',
      'part: b (main.tex:6)',
    ])
    expect(await found('\\includeonly{a}', '\\include{a}')).to.deep.equal([
      'part: a (main.tex:6)',
    ])
    expect(await found('\\usepackage[draft]{graphicx}')).to.deep.equal([
      'draft: \\usepackage[draft]{graphicx} (main.tex:3)',
    ])
    expect(await found('\\usepackage{draftwatermark}')).to.have.length(1)
    expect(await found('\\usepackage{showkeys}')).to.have.length(1)
    expect(
      await found('\\usepackage[showframe,margin=1in]{geometry}')
    ).to.have.length(1)
    expect(await found('\\overfullrule=5pt')).to.have.length(1)
    for (const head of [
      '% \\includeonly{a}',
      '\\usepackage[draft=false]{hyperref}',
      '\\usepackage[draft]{microtype}',
      '\\usepackage[final]{showkeys}',
      '\\overfullrule=0pt',
      '\\usepackage{graphicx}',
    ]) {
      expect(await found(head), head).to.deep.equal([])
    }
    const draft = project({
      'main.tex':
        '\\documentclass[12pt, draft]{article}\\begin{document}x\\end{document}',
    })
    expect(await findAll(draft)).to.deep.equal([
      'draft: \\documentclass[12pt, draft]{article} (main.tex:1)',
    ])
  })

  it('finds pictures that are not there', async function () {
    const text = article(
      '\\includegraphics{plot} \\includegraphics{figures/map.png}\n\\includegraphics[width=1cm]{gone.jpg}\n\\includegraphics{\\name}\\includegraphics{"plot"}\\includepdf[pages=-]{plot.pdf}'
    )
    const { findings } = findFindings(await read(text), old(), noLimits)
    expect(
      findings.slice(1).map(f => [f.reason, f.quote, f.values.file])
    ).to.deep.equal([
      ['picture-case', 'figures/map.png', 'figures/Map.PNG'],
      ['picture', 'gone.jpg', ''],
    ])
    // LaTeX knows more places than the project: only what it misses counts
    expect(await findAll(text)).to.deep.equal([])
    const rawLog =
      "! LaTeX Error: File `gone.jpg' not found.\nOutput written on output.pdf (1 page, 1 bytes)."
    expect(
      await findAll(text, { compile: compiled({ rawLog }) })
    ).to.deep.equal(['picture: gone.jpg (main.tex:6)'])
  })

  it('keeps \\graphicspath and \\svgpath separate', async function () {
    const text = project(
      {
        'main.tex':
          '\\documentclass{article}\\usepackage{graphicx}\\usepackage{svg}\\graphicspath{{figs/}}\\svgpath{{svgs/}}\\begin{document}\\includegraphics{photo}\\includesvg{icon}\\includegraphics{onlysvg}\\end{document}',
      },
      ['figs/photo.png', 'svgs/icon.svg', 'svgs/onlysvg.png']
    )
    const report = await read(text)
    expect(report.missingPictures.map(item => item.text)).to.deep.equal([
      'onlysvg',
    ])
  })

  it('handles crafted 1 MB inputs without hanging', async function () {
    // half a second here, ten seconds and more before; a busy machine is slower
    this.timeout(90_000)
    const size = 1024 * 1024
    const wrap = (body: string) =>
      `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`
    const crafted = [
      wrap('\\begin{verbatim} a '.repeat(size / 19)),
      wrap('\\iffalse a '.repeat(size / 11)),
      wrap('\\def\\a '.repeat(size / 7)),
      wrap('\\newcommand{\\a}{b} '.repeat(size / 19)),
      wrap('\\[ a '.repeat(size / 5)),
      wrap('\\todo{a '.repeat(size / 8)),
      wrap('TODO '.repeat(size / 5)),
      wrap('\\url{a '.repeat(size / 7)),
      wrap('\\lstinline{a '.repeat(size / 13)),
    ]
    for (const content of crafted) {
      const start = performance.now()
      await read(project({ 'main.tex': content }))
      expect(performance.now() - start).to.be.lessThan(8000)
    }
  })

  it('looks at the title page', async function () {
    expect(await inBody('x', '')).to.deep.equal([
      'no-title:  (main.tex:4)',
      'no-author:  (main.tex:4)',
    ])
    expect(await inBody('x', '\\title{ }\\author{A \\and B}')).to.deep.equal([
      'no-title:  (main.tex:2)',
    ])
    const own = project({
      'main.tex':
        '\\documentclass{ourclass}\\begin{document}\\maketitle x\\end{document}',
    })
    expect(await findAll(own)).to.deep.equal([])
    const report = await read(
      article('x', '\\title{Rain \\\\ and snow}\\author{A\\thanks{x} \\and B}')
    )
    expect(report.title?.text).to.equal('Rain and snow')
    expect(report.author).to.equal('A, B')
    expect(report.date).to.equal('today')
  })

  describe('the abstract', function () {
    const words = async (body: string) =>
      (await read(article(body))).abstract?.words

    it('counts its words', async function () {
      expect(
        await words(
          '\\begin{abstract}\nWe show $a+b$ in \\emph{two} steps \\cite{x}.\\vspace{1cm}\n\\textbf{Keywords:} a, b\n\\end{abstract}'
        )
      ).to.equal(6)
      expect(await words('\\abstract{One two}')).to.equal(2)
      expect(
        await words('\\section*{Abstract} One two three \\section{A} x')
      ).to.equal(3)
      expect(
        await words(
          '\\begin{frontchapter}{सारांश} यह एक हिन्दी है \\end{frontchapter}'
        )
      ).to.equal(4)
      expect(await words('\\textbf{Abstract} One')).to.equal(-1)
      expect(await words('x')).to.equal(undefined)
    })

    it('keeps to the limit of the student', async function () {
      const text = article('\\begin{abstract}One two three\\end{abstract} x')
      const limited = (abstract: number) =>
        findAll(text, { limits: { pages: null, abstract } })
      expect(await limited(3)).to.deep.equal([])
      expect(await limited(2)).to.deep.equal(['long-abstract:  (main.tex:5)'])
      expect(
        await findAll(article('x'), { limits: { pages: null, abstract: 9 } })
      ).to.deep.equal(['no-abstract:  ()'])
      expect(
        await findAll(article('\\begin{abstract}\n\\end{abstract} x'))
      ).to.deep.equal(['empty-abstract:  (main.tex:5)'])
    })

    it('misses it in a report with chapters only', async function () {
      const long = 'word '.repeat(400)
      const text = (name: string) =>
        project({
          'main.tex': `\\documentclass{${name}}\\title{T}\\author{A}\\begin{document}\\maketitle\\chapter{A}${long}\\end{document}`,
        })
      expect(await findAll(text('report'))).to.deep.equal(['no-abstract:  ()'])
      expect(await findAll(text('book'))).to.deep.equal([])
      expect(await findAll(article(`\\section{A}${long}`))).to.deep.equal([])
    })
  })

  describe('the result', function () {
    it('has one id for each thing, whatever moves above it', async function () {
      const first = await read(article('% TODO a\n% TODO a\n\\todo{b}'))
      const later = await read(article('New\n\n% TODO a\n% TODO a\n\\todo{b}'))
      const ids = (report: typeof first) =>
        findFindings(report, compiled(), noLimits).findings.map(f => f.id)
      expect(new Set(ids(first)).size).to.equal(3)
      expect(ids(later)).to.deep.equal(ids(first))
    })

    it('counts what is clear, what is left and what has to wait', async function () {
      const report = await read(article('\\todo{b} and Lorem ipsum'))
      const result = findFindings(report, compiled(), noLimits)
      expect(result.states).to.deep.include({
        pages: 'off',
        figures: 'off',
        abstract: 'off',
        pdf: 'clear',
        notes: 'look',
      })
      const before = summarise(result, new Set())
      expect(before).to.deep.include({ done: 8, total: 10, waiting: false })
      const after = summarise(
        result,
        new Set(result.findings.map(finding => finding.id))
      )
      expect(after).to.deep.include({ done: 10, total: 10, open: [] })
      expect(after.fine).to.have.length(2)

      const making = findFindings(report, compiled({ compiling: true }), {
        pages: 5,
        abstract: null,
      })
      expect(making.states).to.deep.include({
        pdf: 'wait',
        wide: 'wait',
        pages: 'wait',
      })
      expect(summarise(making, new Set()).waiting).to.equal(true)
    })

    it('cannot tick off an old PDF', async function () {
      const report = await read(article('x'))
      const result = findFindings(report, old(), noLimits)
      const ids = new Set(result.findings.map(finding => finding.id))
      expect(summarise(result, ids).open).to.have.length(1)
    })

    it('knows when there is nothing to check yet', async function () {
      expect((await read(article(''))).isEmpty).to.equal(true)
      expect((await read(article('x'))).isEmpty).to.equal(false)
    })
  })

  describe('what is remembered', function () {
    it('takes whole numbers as limits', function () {
      expect(toLimit('80')).to.equal(80)
      for (const value of ['', '0', -3, 'x', null, undefined, 1e9, NaN]) {
        expect(toLimit(value)).to.equal(null)
      }
    })

    it('repairs what is damaged', function () {
      const nothing = {
        fine: [],
        limits: { pages: null, abstract: null },
        last: null,
      }
      for (const value of [
        null,
        3,
        'x',
        [],
        { fine: 3, limits: 4, last: -1 },
      ]) {
        expect(tidy(value)).to.deep.equal(nothing)
      }
      expect(
        tidy({ fine: ['a', 2], limits: { pages: 7 }, last: 2 })
      ).to.deep.equal({
        fine: ['a'],
        limits: { pages: 7, abstract: null },
        last: 2,
      })
    })
  })
})
