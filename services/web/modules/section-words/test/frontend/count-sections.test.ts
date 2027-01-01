import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { Snapshot } from 'overleaf-editor-core'
import { countWordsInFile } from '@/features/word-count-modal/utils/count-words-in-file'
import { createSegmenters } from '@/features/word-count-modal/utils/segmenters'
import type { WordCountData } from '@/features/word-count-modal/components/word-count-data'
import { countSections, sum } from '../../frontend/js/count-sections'

const WEB = path.join(__dirname, '../../../..')

function snapshotOf(files: Record<string, string>) {
  const snapshot = new ProjectSnapshot('test')
  // @ts-expect-error "snapshot" is private
  snapshot.snapshot = Snapshot.fromRaw({
    files: Object.fromEntries(
      Object.entries(files).map(([name, content]) => [name, { content }])
    ),
  })
  return snapshot
}

/** Exactly what the "Word count" window does */
function windowCount(files: Record<string, string>, root: string) {
  const data = {
    textWords: 0,
    headWords: 0,
    abstractWords: 0,
    captionWords: 0,
    footnoteWords: 0,
    otherWords: 0,
  } as WordCountData
  countWordsInFile(data, snapshotOf(files), root, '/', createSegmenters('en'))
  return {
    text: data.textWords,
    headers: data.headWords,
    abstract: data.abstractWords,
    captions: data.captionWords,
    footnotes: data.footnoteWords,
    other: data.otherWords,
  }
}

/** Counts, and checks that the sum is that of the "Word count" window */
async function count(
  files: Record<string, string> | string,
  root = 'main.tex',
  segmenters = createSegmenters('en')
) {
  if (typeof files === 'string') files = { 'main.tex': files }
  const result = await countSections(snapshotOf(files), root, segmenters)
  if (Intl.Segmenter) {
    expect(result.total).to.deep.equal(windowCount(files, root))
  }
  for (const kind of Object.keys(result.total) as 'text'[]) {
    expect(
      result.parts.reduce((all, part) => all + part.own[kind], 0),
      kind
    ).to.equal(result.total[kind])
  }
  expect(
    result.parts.filter(part => part.type === 'rest'),
    'words without a part'
  ).to.deep.equal([])
  return result
}

const rows = (result: Awaited<ReturnType<typeof count>>) =>
  result.parts.map(part => [
    part.type === 'heading' ? part.title : `(${part.type})`,
    sum(part.own),
  ])

const article = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`

describe('section words: count', function () {
  it('gives each heading the words below it', async function () {
    const result = await count(
      article(`\\title{My long title}
\\maketitle
\\begin{abstract}
Three words here.
\\end{abstract}
Before it all.
\\section{First}
one two three\\footnote{a small note}
\\subsection{Inner part}
four five
\\begin{figure}\\caption{Seen from above}\\end{figure}
\\section*{Last}
six`)
    )
    expect(rows(result)).to.deep.equal([
      ['(front)', 6],
      ['(abstract)', 3],
      ['First', 7],
      ['Inner part', 7],
      ['Last', 2],
    ])
    expect(result.parts.map(part => part.level)).to.deep.equal([1, 1, 2, 3, 2])
    expect(result.parts.map(part => part.line)).to.deep.equal([1, 5, 9, 11, 14])
    expect(result.parts[2].own).to.deep.equal({
      text: 3,
      headers: 1,
      abstract: 0,
      captions: 0,
      footnotes: 3,
      other: 0,
    })
  })

  it('follows \\input and \\include in their order', async function () {
    const result = await count({
      'main.tex': article(
        `\\input{front/abstract}
\\include{chapters/one}
still in two
\\input chapters/three.tex
\\chapter{End}
done`,
        '\\newcommand{\\course}{Data Science}\n'
      ),
      'front/abstract.tex':
        '\\begin{abstract}\nAbout \\course{}.\n\\end{abstract}\n',
      'chapters/one.tex':
        '\\chapter{One}\nhello \\course\n\\input{two}\nback again',
      'chapters/two.tex': '\\section{Two}\nsmall',
      'chapters/three.tex': '\\chapter{Three}\nalpha beta gamma',
    })
    expect(rows(result)).to.deep.equal([
      ['(abstract)', 3],
      ['One', 4],
      ['Two', 7],
      ['Three', 4],
      ['End', 2],
    ])
    expect(result.parts.map(part => part.path)).to.deep.equal([
      'front/abstract.tex',
      'chapters/one.tex',
      'chapters/two.tex',
      'chapters/three.tex',
      'main.tex',
    ])
  })

  it('counts a file that is read twice in both places', async function () {
    const result = await count({
      'main.tex': article(
        '\\section{A}\n\\input{same}\n\\section{B}\n\\input{same}\nend'
      ),
      'same.tex': 'one two',
    })
    expect(rows(result)).to.deep.equal([
      ['A', 3],
      ['B', 4],
    ])
  })

  it('stops at files that include each other', async function () {
    const result = await count({
      'main.tex': article('\\section{A}\n\\input{a}'),
      'a.tex': 'one \\input{b}',
      'b.tex': 'two \\input{a}',
    })
    expect(rows(result)).to.deep.equal([['A', 3]])
  })

  it('leaves out comments, listings and what TeXcount ignores', async function () {
    const result = await count(
      article(`\\section{A}
one % \\section{Not one}
\\begin{verbatim}
\\section{Nor this}
\\end{verbatim}
%TC:ignore
\\section{Hidden}
nobody counts this
%TC:endignore
after it
\\iffalse \\section{Off} \\fi
\\newcommand{\\mine}{\\section{Made}}
\\section{B}
\\verb|\\section{C}| two`)
    )
    expect(rows(result)).to.deep.equal([
      ['A', 2],
      ['Hidden', 2],
      ['B', 2],
    ])
  })

  it('knows the front matter of a thesis', async function () {
    const result = await count(
      article(`\\begin{acknowledgements}
Thanks to all.
\\end{acknowledgements}
\\begin{frontchapter}{Abbreviations}
DC Doctoral Committee
\\section*{More}
word
\\end{frontchapter}
loose words
\\addchap{Preface}
hello`)
    )
    expect(rows(result)).to.deep.equal([
      ['(front)', 2],
      ['(acknowledgements)', 3],
      ['Abbreviations', 3],
      ['More', 2],
      ['Preface', 2],
    ])
  })

  it('counts Hindi words and titles with formatting', async function () {
    const result = await count(
      article(
        '\\section{परिचय और \\emph{लक्ष्य}}\nयह एक छोटा वाक्य है।\n\\section{A \\& B: 50\\%}\nwell-known fact'
      )
    )
    expect(rows(result)).to.deep.equal([
      ['परिचय और लक्ष्य', 8],
      ['A & B: 50%', 5],
    ])
  })

  it('agrees on places where words could join', async function () {
    await count(
      article(
        'end.\n\\section{Title}Text\\section{Next}%\nword\\subsection{x}y{\\bf z}\n\\begin{abstract}Go\\end{abstract}on'
      )
    )
    await count(article('a%TC:ignore\nno%TC:endignore\nb\\input{none}c'))
    await count('\\section{No document}text\n\nmore')
    await count('')
    await count(article(''))
  })

  it('survives broken LaTeX with the right total', async function () {
    for (const body of [
      '\\section{Open\nwords here\n\\section{Next}\nmore',
      '\\begin{abstract}\nno end\n\\section{A}\nword',
      'a } b \\section{A} { c \\section{B} d',
      '\\begin{itemize}\\item a \\section{In a list} b',
      '\\begin{tabular}{ll} a & \\input{x} %TC:endignore\n b \\end{tabular} $x \\section{M}$ c',
      '\\section',
      '\\section{}\\input{}\\include',
    ]) {
      const files = { 'main.tex': article(body), 'x.tex': '\\section{X} y' }
      const result = await countSections(
        snapshotOf(files),
        'main.tex',
        createSegmenters('en')
      )
      expect(result.total, body).to.deep.equal(windowCount(files, 'main.tex'))
      const words = result.parts.reduce((all, part) => all + sum(part.own), 0)
      expect(words, body).to.equal(sum(result.total))
    }
  })

  it('works without Intl.Segmenter', async function () {
    const { Segmenter } = Intl
    // @ts-expect-error older browsers do not have it
    delete Intl.Segmenter
    try {
      const plain = createSegmenters('en')
      const result = await count(
        article("\\section{It's}\none 2 three\n\\section{B}\nfour"),
        'main.tex',
        plain
      )
      expect(rows(result)).to.deep.equal([
        ["It's", 3],
        ['B', 2],
      ])
    } finally {
      Object.assign(Intl, { Segmenter })
    }
  })

  it('agrees with the window for every template and sample', async function () {
    const read = (folder: string) => {
      const files: Record<string, string> = {}
      for (const name of readdirSync(folder, { recursive: true }) as string[]) {
        if (/\.(?:tex|cls|sty|bib)$/.test(name)) {
          files[name] = readFileSync(path.join(folder, name), 'utf-8')
        }
      }
      return files
    }
    const templates = path.join(WEB, 'modules/iitmandi-templates/templates')
    for (const name of readdirSync(templates)) {
      const files = read(path.join(templates, name))
      if (files['main.tex']) await count(files)
    }
    const samples = path.join(WEB, 'app/templates/project_files')
    await count(read(samples))
    await count(read(path.join(samples, 'example-project')))
    const tests = read(
      path.join(WEB, 'test/frontend/features/word-count-modal/utils')
    )
    for (const name of Object.keys(tests)) await count(tests, name)
    const project = read(
      path.join(WEB, '../../doc/testing/fixtures/project-health-49')
    )
    await count(project)
  })

  it('names the parts of the thesis template', async function () {
    const folder = path.join(WEB, 'modules/iitmandi-templates/templates/thesis')
    const files: Record<string, string> = {}
    for (const name of readdirSync(folder, { recursive: true }) as string[]) {
      if (name.endsWith('.tex')) {
        files[name] = readFileSync(path.join(folder, name), 'utf-8')
      }
    }
    const result = await count(files)
    expect(
      result.parts.map(part => part.title || `(${part.type})`)
    ).to.include.members([
      '(front)',
      '(acknowledgements)',
      '(abstract)',
      'Abbreviations',
      'Introduction',
      'List of Publications',
      'Journal articles',
    ])
  })

  it('is quick enough for a large project', async function () {
    const files: Record<string, string> = {}
    const line = 'The quick brown fox \\emph{jumps} over $x^2$ lazy dogs.\n'
    let main = ''
    for (let i = 0; i < 300; i++) {
      files[`c${i}.tex`] = `\\chapter{Chapter ${i}}\n${line.repeat(24)}`
      main += `\\include{c${i}}\n`
    }
    files['main.tex'] = article(main)
    const started = performance.now()
    const result = await count(files)
    expect(performance.now() - started).to.be.lessThan(9000)
    expect(result.parts).to.have.length(300)
  })
})
