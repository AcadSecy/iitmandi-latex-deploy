import { expect } from 'chai'
import {
  BoxInput,
  counterToShare,
  freeLabel,
  losesFloat,
  planBox,
  preambleFor,
  trimmed,
  usualNumbering,
  wrapChanges,
  wrapProblem,
} from '../../frontend/js/box-code'
import { KindId, KINDS, kindOf } from '../../frontend/js/kinds'
import {
  documentTexts,
  isInFrame,
  readBoxes,
} from '../../frontend/js/project-boxes'
import { previewPieces } from '../../frontend/js/preview-text'
import type { TextChange } from '../../../page-setup/frontend/js/preamble'

const main = (preamble = '', body = 'Text', documentClass = 'article') =>
  `\\documentclass{${documentClass}}\n${preamble && `${preamble}\n`}\\begin{document}\n${body}\n\\end{document}\n`
const read = (text: string, files: Record<string, string> = {}) =>
  readBoxes(
    text,
    documentTexts(
      new Map([...Object.entries(files), ['main.tex', text]]),
      'main.tex'
    )
  )
const input = (id: KindId, more: Partial<BoxInput> = {}): BoxInput => ({
  kind: kindOf(id),
  title: '',
  body: 'Some text.',
  numbering: 'own',
  label: '',
  needsFrame: false,
  ...more,
})
const apply = (doc: string, changes: TextChange[]) =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )
const put = (text: string, id: KindId, more: Partial<BoxInput> = {}) => {
  const plan = planBox(input(id, more), read(text))
  const at = text.indexOf('Text')
  return apply(
    text,
    wrapChanges(text, at, at + 4, plan.code, preambleFor(text, plan)).changes
  )
}

describe('boxes and theorems: LaTeX', function () {
  it('makes a theorem with all that it needs', function () {
    expect(put(main(), 'theorem', { title: 'Pythagoras' })).to.equal(
      main(
        '\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}',
        '\\begin{theorem}[Pythagoras]\nSome text.\n\\end{theorem}'
      )
    )
  })

  it('never defines anything twice', function () {
    for (const { id } of KINDS) {
      let text = main('', 'Text\n\nText')
      text = put(text, id)
      const first = text
      text = put(text, id)
      const preamble = (text: string) =>
        text.slice(0, text.indexOf('\\begin{document}'))
      expect(preamble(text), id).to.equal(preamble(first))
      expect(text.match(/Some text/g), id).to.have.length(2)
    }
    // all kinds one after the other
    let all = main('', KINDS.map(() => 'Text').join('\n\n'))
    for (const { id } of KINDS) all = put(all, id)
    const made = [
      ...all.matchAll(/\\new(?:theorem|tcolorbox)\*?\{(\w+)\}/g),
    ].map(match => match[1])
    expect(new Set(made).size).to.equal(made.length)
    expect(all.match(/\\usepackage\{amsthm\}/g)).to.have.length(1)
    expect(all.match(/\\usepackage\{tcolorbox\}/g)).to.have.length(1)
    expect(all.match(/\\tcbuselibrary/g)).to.have.length(1)
  })

  const existing: [string, string, KindId, string][] = [
    ['another name', '\\newtheorem{thm}{Theorem}', 'theorem', 'thm'],
    [
      'a name of its own',
      '\\newtheorem{satz1}{Theorem}[section]',
      'theorem',
      'satz1',
    ],
    [
      'a shared counter',
      '\\newtheorem{t}{Theorem}\\newtheorem{lem}[t]{Lemma}',
      'lemma',
      'lem',
    ],
    ['no number', '\\newtheorem*{defn}{Definition}', 'definition', 'defn'],
    [
      'thmtools',
      '\\usepackage{thmtools}\n\\declaretheorem[name=Theorem]{thm}',
      'theorem',
      'thm',
    ],
    ['thmtools without a name', '\\declaretheorem{lemma}', 'lemma', 'lemma'],
    [
      'mdframed',
      '\\newmdtheoremenv[linecolor=red]{ex}{Example}',
      'example',
      'ex',
    ],
    [
      'an environment',
      '\\newenvironment{example}{\\textbf{Example}}{}',
      'example',
      'example',
    ],
    ['amsthm', '\\usepackage{amsmath,amsthm}', 'proof', 'proof'],
    [
      'a box',
      '\\newtcolorbox{warningbox}[1][Attention]{title=#1}',
      'warning-box',
      'warningbox',
    ],
  ]
  for (const [what, preamble, id, env] of existing) {
    it(`uses what the project has: ${what}`, function () {
      const plan = planBox(input(id), read(main(preamble)))
      expect(plan).to.include({ env, isReused: true })
      expect(plan.definitions).to.deep.equal([])
      expect(plan.packages).to.deep.equal([])
      expect(plan.code).to.equal(`\\begin{${env}}\nSome text.\n\\end{${env}}`)
    })
  }

  it('finds definitions in other files of the document, and only there', function () {
    const text = main('\\input{setup/preamble}\n\\usepackage{mystyle}')
    const plan = (files: Record<string, string>) =>
      planBox(input('theorem'), read(text, files))
    expect(
      plan({ 'setup/preamble.tex': '\\newtheorem{thm}{Theorem}' }).env
    ).to.equal('thm')
    expect(plan({ 'mystyle.sty': '\\newtheorem{thm}{Theorem}' }).env).to.equal(
      'thm'
    )
    expect(plan({ 'old.tex': '\\newtheorem{thm}{Theorem}' }).env).to.equal(
      'theorem'
    )
    expect(
      planBox(input('theorem'), read(main('% \\newtheorem{thm}{Theorem}'))).env
    ).to.equal('theorem')
  })

  it('takes another name when the usual one means something else', function () {
    const project = read(
      main(
        '\\newtcolorbox{warningbox}[2]{title=#1}\n\\newtheorem{example}{Beispiel}'
      )
    )
    expect(planBox(input('warning-box'), project).definitions[1]).to.contain(
      '{warningboxa}'
    )
    expect(planBox(input('example'), project).env).to.equal('examplea')
  })

  it('takes another name when a command or a counter has the usual one', function () {
    for (const taken of [
      '\\newcommand{\\example}{x}',
      '\\newcommand\\example{x}',
      '\\def\\example{x}',
      '\\newcounter{example}',
    ]) {
      expect(put(main(taken), 'example'), taken).to.contain(
        '\\newtheorem{examplea}{Example}'
      )
    }
  })

  it('keeps a bracket at the start of the text out of the title', function () {
    const body = '[0, 1] is closed.'
    expect(planBox(input('theorem', { body }), read(main())).code).to.contain(
      '\\begin{theorem}\n{}[0, 1]'
    )
    expect(
      planBox(input('theorem', { body, title: 'A' }), read(main())).code
    ).to.contain('\\begin{theorem}[A]\n[0, 1]')
  })

  it('knows that a coloured box loses figures and margin notes', function () {
    const project = read(main())
    const loses = (id: KindId, text: string) =>
      losesFloat(kindOf(id), text, project)
    const figure = '\\begin{figure}[ht]\na\n\\end{figure}'
    expect(loses('tip-box', figure)).to.equal(true)
    expect(loses('tip-box', '\\begin{table*}a\\end{table*}')).to.equal(true)
    expect(loses('tip-box', 'a\\todo{b}')).to.equal(true)
    expect(loses('theorem', figure)).to.equal(false)
    expect(loses('tip-box', figure.replace('ht', 'H'))).to.equal(false)
    expect(loses('tip-box', `% ${figure.split('\n')[0]}`)).to.equal(false)
    expect(loses('tip-box', 'a\\todo[inline]{b}')).to.equal(false)
    expect(
      losesFloat(kindOf('tip-box'), figure, read(main('', 'Text', 'beamer')))
    ).to.equal(false)
  })

  it('writes boxes of \\newtcbtheorem in their way', function () {
    const project = read(
      main('\\newtcbtheorem{theo}{Theorem}{colback=green!5}{th}')
    )
    expect(
      planBox(input('theorem', { title: 'Gauss' }), project).code
    ).to.equal('\\begin{theo}{Gauss}{}\nSome text.\n\\end{theo}')
  })

  it('counts as the student likes', function () {
    const line = (numbering: BoxInput['numbering'], text = main()) =>
      planBox(input('lemma', { numbering }), read(text)).definitions.at(-1)
    expect(line('own')).to.equal('\\newtheorem{lemma}{Lemma}')
    expect(line('section')).to.equal('\\newtheorem{lemma}{Lemma}[section]')
    expect(line('section', main('', '\\chapter{A}', 'report'))).to.equal(
      '\\newtheorem{lemma}{Lemma}[chapter]'
    )
    expect(line('none')).to.equal('\\newtheorem*{lemma}{Lemma}')
    const shared = main('\\newtheorem{a}{Axiom}\n\\newtheorem{thm}[a]{Theorem}')
    expect(line('shared', shared)).to.equal('\\newtheorem{lemma}[a]{Lemma}')
    expect(counterToShare(read(shared))!.name).to.equal('thm')
    expect(usualNumbering(read(shared))).to.equal('shared')
    expect(usualNumbering(read(main('', '\\section{A}')))).to.equal('section')
    expect(usualNumbering(read(main()))).to.equal('own')
  })

  it('sets the style, and sets it back for the next', function () {
    const first = put(main('', 'Text\nText'), 'definition')
    expect(first).to.contain(
      '\\theoremstyle{definition}\n\\newtheorem{definition}{Definition}\n\\begin{document}'
    )
    expect(put(first, 'theorem')).to.contain(
      '\\theoremstyle{plain}\n\\newtheorem{theorem}{Theorem}'
    )
    const other = planBox(
      input('definition'),
      read(main('\\usepackage{ntheorem}'))
    )
    expect(other.packages).to.deep.equal([])
    expect(other.definitions).to.deep.equal([
      '\\newtheorem{definition}{Definition}',
    ])
  })

  it('uses the blocks of beamer', function () {
    const project = read(main('', 'x', 'beamer'))
    expect(planBox(input('theorem', { title: 'A' }), project).code).to.equal(
      '\\begin{theorem}[A]\nSome text.\n\\end{theorem}'
    )
    expect(planBox(input('warning-box'), project)).to.deep.include({
      code: '\\begin{alertblock}{Warning}\nSome text.\n\\end{alertblock}',
      packages: [],
      definitions: [],
    })
    expect(planBox(input('remark', { title: 'B' }), project).code).to.equal(
      '\\begin{block}{B}\nSome text.\n\\end{block}'
    )
    expect(
      planBox(input('tip-box', { needsFrame: true }), project).code
    ).to.match(/^\\begin\{frame\}\n[^]*\\end\{frame\}$/)
    const slides = main('', '\\begin{frame}\nA\n\\end{frame}\nB', 'beamer')
    expect(isInFrame(slides, slides.indexOf('A'))).to.equal(true)
    expect(isInFrame(slides, slides.indexOf('\nB'))).to.equal(false)
  })

  it('escapes the title and keeps its math', function () {
    const code = (title: string) =>
      planBox(input('tip-box', { title }), read(main())).code.split('\n')[0]
    expect(code('50% & more_a')).to.equal('\\begin{tipbox}[50\\% \\& more\\_a]')
    expect(code('For $a_1^2$')).to.equal('\\begin{tipbox}[For $a_1^2$]')
    expect(code('A [b]')).to.equal('\\begin{tipbox}[{A [b]}]')
    expect(code('सूत्र')).to.equal('\\begin{tipbox}[सूत्र]')
  })

  it('writes labels', function () {
    const kind = kindOf('theorem')
    expect(
      freeLabel(kind, 'Gauß & Café $x$ one two three', new Set())
    ).to.equal('thm:gau-cafe-one-two')
    expect(freeLabel(kind, '', new Set(['thm:name']))).to.equal('thm:name-2')
    expect(
      planBox(input('theorem', { label: 'thm:a' }), read(main())).code
    ).to.contain('\\begin{theorem}\\label{thm:a}\n')
    expect(
      planBox(input('tip-box', { label: 'x' }), read(main())).code
    ).to.not.contain('\\label')
  })

  it('leaves room to write', function () {
    expect(planBox(input('proof', { body: '  ' }), read(main())).code).to.equal(
      '\\begin{proof}\n% write here\n\\end{proof}'
    )
  })
})

describe('boxes and theorems: around a selection', function () {
  const problem = (marked: string) => {
    const from = marked.indexOf('«')
    const to = marked.indexOf('»') - 1
    return wrapProblem(marked.replace(/[«»]/g, ''), from, to)
  }

  it('goes around whole pieces of text', function () {
    for (const text of [
      '«A whole sentence.»',
      'Before «some $x$ and \\textbf{b}» after',
      '«\\begin{itemize}\n\\item a\n\\end{itemize}»',
      '\\begin{itemize}\n\\item «text»\n\\end{itemize}',
      '«\\[ x \\]»',
      '«\\begin{equation}\nx\n\\end{equation}»',
      '«\\verb|{| and \\{ and 50\\%»',
      '«\\begin{verbatim}\n}{$\n\\end{verbatim}»',
    ]) {
      expect(problem(main('', text)), text).to.equal(null)
      expect(problem(text), text).to.equal(null)
    }
  })

  it('refuses what would break', function () {
    const cases: [string, string][] = [
      ['a «$x» + y$', 'cut'],
      ['\\textbf{a «b} c»', 'cut'],
      ['«\\begin{itemize}\n\\item a»\n\\end{itemize}', 'cut'],
      ['\\begin{itemize}\n«\\item a»\n\\end{itemize}', 'cut'],
      ['$a «+ b» c$', 'place'],
      ['\\footnote{a «b» c}', 'place'],
      ['% a «b» c', 'place'],
      ['\\begin{verbatim}\n«b»\n\\end{verbatim}', 'place'],
      ['\\begin{tabular}{l}\n«b»\n\\end{tabular}', 'place'],
      ['«\\chapter{A}»', 'heading'],
    ]
    for (const [text, expected] of cases) {
      expect(problem(main('', text)), text).to.equal(expected)
    }
    expect(
      problem(
        '\\documentclass{article}\n«%a\n»\\begin{document}\n\\end{document}'
      )
    ).to.equal('preamble')
  })

  it('puts the box on lines of its own', function () {
    const doc = 'One two three'
    const { changes, cursor } = wrapChanges(doc, 4, 7, 'X\ntwo\nY', [])
    const text = apply(doc, changes)
    expect(text).to.equal('One \nX\ntwo\nY\n three')
    expect(text.slice(0, cursor)).to.equal('One \nX\ntwo\nY')
    expect(trimmed('  ab \n', 0, 6)).to.deep.equal({ from: 2, to: 4 })
    expect(trimmed('  ', 0, 2)).to.deep.equal({ from: 0, to: 0 })
  })

  it('uses only letters when more than 26 names are taken', function () {
    const taken = Array.from(
      { length: 27 },
      (_, i) =>
        `\\newcommand{\\theorem${i === 0 ? '' : String.fromCharCode(97 + i - 1)}}{}`
    ).join('\n')
    const doc = `\\documentclass{article}\n${taken}\n\\begin{document}\nHi\n\\end{document}\n`
    const plan = planBox(
      {
        kind: kindOf('theorem'),
        title: 'T',
        body: 'X',
        numbering: 'own',
        label: 'thm:x',
        needsFrame: false,
      },
      readBoxes(doc, [doc])
    )
    expect(plan.env).to.match(/^[a-z]+$/)
    expect(plan.env).to.equal('theoremaa')
  })

  it('keeps preamble changes before \\begin{document} on a single-line document', function () {
    const doc = '\\documentclass{article}\\begin{document}Hello\\end{document}'
    const changes = preambleFor(doc, {
      packages: ['amsthm'],
      definitions: ['\\newtheorem{theorem}{Theorem}'],
    })
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(changes).to.have.length(1)
    expect(changes[0].to).to.be.at.most(bodyStart)
  })
})

describe('boxes and theorems: preview', function () {
  it('reads text, math and lists', function () {
    expect(
      previewPieces(
        'Let $x$ be \\textbf{big} % no\n50\\% \\[ y \\label{a} \\]\n\nNext\\begin{itemize}\\item a\\end{itemize}'
      )
    ).to.deep.equal([
      { type: 'text', text: 'Let ' },
      { type: 'math', tex: 'x', isDisplay: false },
      { type: 'text', text: ' be ' },
      { type: 'text', text: 'big', look: 'bold' },
      { type: 'text', text: ' 50% ' },
      { type: 'math', tex: 'y', isDisplay: true },
      { type: 'paragraph' },
      { type: 'text', text: 'Next ' },
      { type: 'item' },
      { type: 'text', text: ' a ' },
    ])
  })

  it('does not fail with broken text', function () {
    for (const text of [
      '$',
      '\\[',
      '\\',
      '}{',
      '\\begin{align}',
      '\\item',
      '',
    ]) {
      expect(() => previewPieces(text)).to.not.throw()
    }
  })

  it('keeps preamble changes before \\begin{document} on a single-line document', function () {
    const doc =
      '\\documentclass{article}\\begin{document}Hello world\\end{document}\n'
    const changes = preambleFor(doc, {
      packages: ['amsthm'],
      definitions: ['\\newtheorem{thm}{Theorem}'],
    })
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(changes.length).to.be.greaterThan(0)
    expect(changes.every(change => change.to <= bodyStart)).to.equal(true)
  })
})
