import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { countWordsInFile } from '@/features/word-count-modal/utils/count-words-in-file'
import { WordCountData } from '@/features/word-count-modal/components/word-count-data'
import { createSegmenters } from '@/features/word-count-modal/utils/segmenters'
import { expect } from 'chai'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { Snapshot } from 'overleaf-editor-core'

describe('word-count', function () {
  beforeEach(async function () {
    this.data = {
      encode: '',
      textWords: 0,
      headWords: 0,
      outside: 0,
      headers: 0,
      elements: 0,
      mathInline: 0,
      mathDisplay: 0,
      errors: 0,
      messages: '',
      textCharacters: 0,
      headCharacters: 0,
      captionWords: 0,
      captionCharacters: 0,
      footnoteWords: 0,
      footnoteCharacters: 0,
      abstractWords: 0,
      abstractCharacters: 0,
      otherWords: 0,
      otherCharacters: 0,
    } satisfies WordCountData

    const files = {
      'word-count.tex': {
        content: await readFile(
          path.join(__dirname, 'word-count.tex'),
          'utf-8'
        ),
      },
      'word-count-with-ignored-sections.tex': {
        content: await readFile(
          path.join(__dirname, 'word-count-with-ignored-sections.tex'),
          'utf-8'
        ),
      },
      'extra-words.tex': {
        content: await readFile(
          path.join(__dirname, 'extra-words.tex'),
          'utf-8'
        ),
      },
      'subfolder/extra-words.tex': {
        content: await readFile(
          path.join(__dirname, 'extra-words.tex'),
          'utf-8'
        ),
      },
    }

    const projectSnapshot = new ProjectSnapshot('test')
    // @ts-expect-error ignoring that "snapshot" is private
    projectSnapshot.snapshot = Snapshot.fromRaw({ files })
    this.projectSnapshot = projectSnapshot

    this.segmenters = createSegmenters('en_US')
  })

  it('produces correct counts', function () {
    countWordsInFile(
      this.data,
      this.projectSnapshot,
      'word-count.tex',
      '/',
      this.segmenters
    )

    expect(this.data).to.deep.include({
      abstractCharacters: 8,
      abstractWords: 2,
      captionCharacters: 16,
      captionWords: 4,
      footnoteCharacters: 8,
      footnoteWords: 2,
      headCharacters: 305,
      headWords: 53,
      otherCharacters: 10,
      otherWords: 2,
      textCharacters: 249,
      textWords: 56,
    })
  })

  it('skips ignored sections', function () {
    countWordsInFile(
      this.data,
      this.projectSnapshot,
      'word-count-with-ignored-sections.tex',
      '/',
      this.segmenters
    )

    expect(this.data).to.deep.include({
      abstractCharacters: 0,
      abstractWords: 0,
      captionCharacters: 0,
      captionWords: 0,
      footnoteCharacters: 0,
      footnoteWords: 0,
      headCharacters: 0,
      headWords: 0,
      otherCharacters: 0,
      otherWords: 0,
      textCharacters: 10,
      textWords: 3,
    })
  })

  describe('counts the words that the PDF shows', function () {
    const count = (
      body: string,
      content = `\\begin{document}\n${body}\n\\end{document}\n`
    ) => {
      const data: any = { headers: 0, mathInline: 0, mathDisplay: 0 }
      for (const part of [
        'text',
        'head',
        'caption',
        'footnote',
        'abstract',
        'other',
      ]) {
        data[`${part}Words`] = 0
        data[`${part}Characters`] = 0
      }
      countWordsInFile(
        data,
        {
          locateFile: (path: string) => path,
          getDocContents: () => content,
        } as any,
        'main.tex',
        '/',
        createSegmenters('en-US')
      )
      return data
    }
    const words = (body: string) => count(body).textWords

    it('without lengths, colours, counters and other settings', function () {
      expect(words('one\\vspace{2cm} two \\hspace*{1em} three')).to.equal(3)
      expect(
        words('\\setlength{\\parindent}{0pt}\\setcounter{page}{3}one')
      ).to.equal(1)
      expect(
        words('\\textcolor[rgb]{1,0,0}{one} {\\color{blue} two}')
      ).to.equal(2)
      expect(words('\\raisebox{2pt}{one} \\resizebox{3cm}{!}{two}')).to.equal(2)
      expect(words('\\multirow{2}{*}{one} \\cmidrule(lr){1-2} two')).to.equal(2)
      expect(words('\\bibitem{rao20} one \\phantom{two}')).to.equal(1)
      expect(
        words(
          '\\vspace{1cm} (see note) \\hspace{1em} (two) {\\color{red} [ok]}'
        )
      ).to.equal(4)
    })

    it('without drawings and text that is switched off', function () {
      expect(
        words(
          'one \\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture} two'
        )
      ).to.equal(2)
      expect(
        words(
          '% \\begin{tikzpicture}\nreal prose\n\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}'
        )
      ).to.equal(2)
      expect(
        words(
          'one \\begin{tikzpicture}\\node{\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}};\\draw (0,0);\\end{tikzpicture} two'
        )
      ).to.equal(2)
      expect(words('one \\iffalse two \\else three \\fi')).to.equal(2)
      expect(words('one \\iffalse % \\fi\nhidden\\fi two')).to.equal(2)
      expect(
        words('one \\iffalse % \\iftrue\nhidden\\fi two \\iftrue three\\fi')
      ).to.equal(3)
      expect(
        words('one \\iffalse $a \\iff b$ \\ifdef{\\x}{y}{z}\\fi two')
      ).to.equal(2)
    })

    it('with the text of links and the labels of a list', function () {
      expect(words('see \\href{https://a.b/c}{the site} now')).to.equal(4)
      expect(
        words('\\begin{description}\\item[Term] meaning\\end{description}')
      ).to.equal(2)
    })

    it('with a word that holds formatting, an accent or a comment as one', function () {
      expect(words('inter\\textbf{nal}ly good')).to.equal(2)
      expect(words('na\\"{\\i}ve \\\'{E}cole')).to.equal(2)
      expect(words('some%\n  thing')).to.equal(1)
      expect(words('some% comment\r\n  thing')).to.equal(1)
      expect(words('\\textbf{one} {two}\\textit{three }four')).to.equal(3)
    })

    it('once, also in a file that holds only the abstract', function () {
      const abstract = '\\begin{abstract}\none two\n\\end{abstract}\n'
      expect(count('', abstract).abstractWords).to.equal(2)
      expect(
        count('', `\\begin{document}${abstract}\\end{document}`).abstractWords
      ).to.equal(2)
    })

    it('with repeated spaces and indents as one character', function () {
      expect(count('ab   cd\n    ef').textCharacters).to.equal(8)
    })

    it('with hyphenated words in Hindi, Arabic, Urdu and English as one each', function () {
      expect(words('a-b-c माता-पिता بھائی-بہن ال-كتاب')).to.equal(4)
    })

    it('keeps Hindi, Arabic and Urdu words whole without Intl.Segmenter', function () {
      const originalSegmenter = Intl.Segmenter
      Object.defineProperty(Intl, 'Segmenter', {
        value: undefined,
        configurable: true,
        writable: true,
      })
      try {
        const data: any = { headers: 0, mathInline: 0, mathDisplay: 0 }
        for (const part of [
          'text',
          'head',
          'caption',
          'footnote',
          'abstract',
          'other',
        ]) {
          data[`${part}Words`] = 0
          data[`${part}Characters`] = 0
        }
        const content =
          '\\begin{document}\nहिंदी क्\u200dष كِتَابُ الطَّالِبِ بے\u200cشک کتاب\u200cخانه\n\\end{document}\n'
        countWordsInFile(
          data,
          {
            locateFile: (filePath: string) => filePath,
            getDocContents: () => content,
          } as any,
          'main.tex',
          '/',
          createSegmenters('hi-IN')
        )
        expect(data.textWords).to.equal(6)
      } finally {
        Object.defineProperty(Intl, 'Segmenter', {
          value: originalSegmenter,
          configurable: true,
          writable: true,
        })
      }
    })
  })
})
