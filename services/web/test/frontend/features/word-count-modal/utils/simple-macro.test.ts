import { expect } from 'chai'
import { countWordsInFile } from '@/features/word-count-modal/utils/count-words-in-file'
import { createSegmenters } from '@/features/word-count-modal/utils/segmenters'
import { WordCountData } from '@/features/word-count-modal/components/word-count-data'

const count = (files: Record<string, string>) => {
  const data = new Proxy({} as Record<string, number>, {
    get: (target, key: string) => target[key] ?? 0,
  }) as unknown as WordCountData
  countWordsInFile(
    data,
    {
      locateFile: name => (name in files ? name : null),
      getDocContents: name => files[name] ?? null,
    },
    'main.tex',
    '/',
    createSegmenters('en-US')
  )
  return { text: data.textWords, headings: data.headWords }
}

describe('word count of commands that only print text', function () {
  it('counts the text they print, each time', function () {
    expect(
      count({
        'main.tex': `\\newcommand{\\course}{Data Science}
\\newcommand{\\teacher}{Dr.\\ A. Kumar}
\\begin{document}
\\section{On \\course}
Welcome to \\course, by \\teacher. We like \\course.
\\end{document}`,
      })
    ).to.deep.equal({ text: 12, headings: 3 })
  })

  it('counts them in files that are included later', function () {
    expect(
      count({
        'main.tex': `\\def\\course{Data Science}
\\begin{document}
\\input{one.tex}
\\end{document}`,
        'one.tex': 'Welcome to \\course.',
      }).text
    ).to.equal(4)
  })

  it('leaves commands that take arguments or do more than print', function () {
    expect(
      count({
        'main.tex': `\\newcommand{\\hi}[1]{Hello #1}
\\newcommand{\\line}{\\vspace{2cm}}
\\begin{document}
\\hi{World} \\line one
\\end{document}`,
      }).text
    ).to.equal(2)
  })

  it('stops expanding a simple macro after it is redefined with arguments or markup', function () {
    expect(
      count({
        'main.tex': `\\newcommand{\\course}{Data Science}
\\renewcommand{\\course}[1]{Course #1}
\\begin{document}
\\course{CS101}
\\end{document}`,
      }).text
    ).to.equal(1)
    expect(
      count({
        'main.tex': `\\newcommand{\\course}{Data Science}
\\renewcommand{\\course}{\\textbf{New}}
\\begin{document}
\\course one
\\end{document}`,
      }).text
    ).to.equal(1)
  })

  it('counts the last and the first word of two arguments as two', function () {
    expect(
      count({
        'main.tex': `\\begin{document}
\\block{Key result}{It is faster.} The {G}\\textbf{od}el number
\\end{document}`,
      }).text
    ).to.equal(8)
  })
})
