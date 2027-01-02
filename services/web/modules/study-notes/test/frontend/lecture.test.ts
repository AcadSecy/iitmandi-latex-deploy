import { expect } from 'chai'
import {
  Course,
  courseFile,
  DEFAULT_NAMES,
  inputChange,
  lectureFile,
  lecturePath,
  longDate,
  readCourse,
  titleTex,
} from '../../frontend/js/lecture'

const WORDS = { lecture: 'Lecture', headings: [] }
const course = (body: string, more: Record<string, string> = {}, cls = '') =>
  readCourse(
    new Map([
      [
        'main.tex',
        `${cls || '\\documentclass{article}'}\n\\begin{document}\n${body}\n\\end{document}\n`,
      ],
      ...Object.entries(more),
    ]),
    'main.tex'
  )!
const add = (text: string, { names, next }: Course, number = next) => {
  const change = inputChange(text, names, number, lecturePath(names, number))
  return (
    change && text.slice(0, change.from) + change.insert + text.slice(change.to)
  )
}
const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`

describe('course notes: a new lecture', function () {
  describe('reading the course', function () {
    it('finds the names, the next number and how a lecture begins', function () {
      const found = course(
        '\\input{lectures/lecture-01}\n\\input{lectures/lecture-06}\n% \\input{lectures/lecture-09}',
        {
          'lectures/lecture-01.tex': '\\section{One}',
          'lectures/lecture-06.tex': '% x\n\\chapter{Six}',
        }
      )
      expect(found.names).to.deep.equal(DEFAULT_NAMES)
      expect(found.next).to.equal(7)
      expect(found.opening).to.deep.equal({
        type: 'heading',
        command: 'chapter',
      })
      expect(found.lectures.map(({ path }) => path)).to.deep.equal([
        'lectures/lecture-01.tex',
        'lectures/lecture-06.tex',
      ])
    })

    it('keeps the names that the project has', function () {
      const found = course('\\include{lec3.tex}\n\\include{lec4.tex}', {
        'lec3.tex': '',
        'lec4.tex': '\\lecture{4}{Mon 04 Jan 2027}{Rings}',
      })
      expect(found.names).to.deep.equal({
        folder: '',
        prefix: 'lec',
        digits: 1,
      })
      expect(found.opening).to.deep.equal({
        type: 'own',
        order: ['number', 'date', 'title'],
      })
      expect(
        add(doc('\\include{lec3.tex}\n\\include{lec4.tex}'), found)
      ).to.equal(
        doc('\\include{lec3.tex}\n\\include{lec4.tex}\n\\include{lec5.tex}')
      )
      expect(
        lectureFile(found, 5, '5 January 2027', 'Ideals', WORDS)
      ).to.include('\\lecture{5}{5 January 2027}{Ideals}\n')
    })

    it('goes past a file that is there but not in the document', function () {
      expect(
        course('\\input{lectures/lecture-01}', {
          'lectures/lecture-01.tex': '',
          'lectures/lecture-02.tex': '',
        }).next
      ).to.equal(3)
    })

    it('finds the lectures in a file that the main file reads', function () {
      const found = course('\\input{all}', {
        'all.tex': '\\input{lectures/lec1}\n\\input{lectures/lec2}\n',
      })
      expect(found.host).to.equal('all.tex')
      expect(found.next).to.equal(3)
    })

    it('begins with the usual names, and is not misled by chapters', function () {
      const found = course('\\input{chapters/chapter1}', {
        'chapters/chapter1.tex': '',
      })
      expect(found.names).to.deep.equal(DEFAULT_NAMES)
      expect(found.next).to.equal(1)
      expect(
        course('', {}, '\\documentclass[12pt]{report}').opening
      ).to.deep.equal({ type: 'heading', command: 'chapter' })
      expect(course('', {}, '\\documentclass{beamer}').opening.type).to.equal(
        'slides'
      )
    })

    it('is nothing without a main file', function () {
      expect(readCourse(new Map([['a.tex', 'Hi']]), 'a.tex')).to.equal(null)
      expect(readCourse(new Map(), null)).to.equal(null)
    })
  })

  describe('the line in the document', function () {
    const names = DEFAULT_NAMES
    const at = (text: string, number: number) =>
      add(text, { names } as Course, number)

    it('goes after the lecture before it, in the same way', function () {
      const before =
        '\\input{lectures/lecture-01} % sets\n\n  \\input{lectures/lecture-03}'
      expect(at(doc(`${before}\n\nThe end.`), 2)).to.equal(
        doc(
          '\\input{lectures/lecture-01} % sets\n\n\\input{lectures/lecture-02}\n\n  \\input{lectures/lecture-03}\n\nThe end.'
        )
      )
      expect(at(doc(before), 4)).to.equal(
        doc(`${before}\n\n  \\input{lectures/lecture-04}`)
      )
      expect(at(doc('\\input{lectures/lecture-05}'), 2)).to.equal(
        doc('\\input{lectures/lecture-02}\n\\input{lectures/lecture-05}')
      )
    })

    it('goes before the references, the appendix or the end', function () {
      expect(at(doc('Hi.'), 1)).to.equal(
        doc('Hi.\n\n\\input{lectures/lecture-01}\n')
      )
      expect(
        at(doc('Hi.\n\n\\bibliographystyle{plain}\n\\bibliography{refs}'), 1)
      ).to.include(
        'Hi.\n\n\\input{lectures/lecture-01}\n\n\\bibliographystyle{plain}'
      )
    })

    it('does not go after the end of a document on one line', function () {
      const text =
        '\\documentclass{article}\\begin{document}\\input{lectures/lecture-01}\\end{document}'
      expect(at(text, 2)).to.equal(
        '\\documentclass{article}\\begin{document}\\input{lectures/lecture-01}\n\\input{lectures/lecture-02}\n\\end{document}'
      )
      expect(
        at('\\documentclass{article}\\begin{document}Hi\\end{document}', 1)
      ).to.match(/Hi\n\n\\input\{lectures\/lecture-01\}\n\n\\end/)
    })

    it('is not written twice, nor without a place for it', function () {
      expect(at(doc('\\input{./lectures/lecture-02.tex}'), 2)).to.equal(null)
      expect(at('\\documentclass{article}\n\\begin{document}\nHi', 1)).to.equal(
        null
      )
    })

    it('works in a file without a document of its own', function () {
      expect(at('\\input{lectures/lecture-01}\n', 2)).to.equal(
        '\\input{lectures/lecture-01}\n\\input{lectures/lecture-02}\n'
      )
      expect(at('', 1)).to.equal('\\input{lectures/lecture-01}\n')
    })
  })

  describe('the file', function () {
    it('has the number, the date and the title', function () {
      expect(
        lectureFile(
          course('\\input{lectures/lecture-06}'),
          7,
          longDate('2027-01-05'),
          titleTex('Groups & 50% of $G/H$', null)!,
          WORDS
        )
      ).to.equal(
        [
          '% Lecture 7, 5 January 2027',
          '\\section{Groups \\& 50\\% of $G/H$}',
          '\\label{lec:07}',
          '\\noindent\\emph{Lecture 7, 5 January 2027}\\par\\medskip',
          '',
          '',
        ].join('\n')
      )
    })

    it('needs neither a title nor a date', function () {
      const text = lectureFile(course(''), 1, '', '', WORDS)
      expect(text).to.equal(
        '% Lecture 1\n\\section{Lecture 1}\n\\label{lec:01}\n\n'
      )
      expect(longDate('')).to.equal('')
      expect(longDate('2027-13-45')).to.equal('')
    })

    it('refuses a title with an open formula, and sets Hindi as the project does', function () {
      expect(titleTex('The $x^{2$ rule', null)).to.equal(null)
      expect(
        titleTex('समूह और वलय, part 1', {
          wrap: { open: '\\texthindi{', close: '}' },
        })
      ).to.equal('\\texthindi{समूह और वलय}, part 1')
    })
  })

  it('begins a course document that reads its first lecture', function () {
    const code = courseFile(
      { title: 'Algebra & Co', teacher: 'Prof. Rao', author: 'Asha' },
      'lectures/lecture-01.tex',
      { by: teacher => `Lectures by ${teacher}` }
    )
    expect(code).to.include('\\title{Algebra \\& Co}')
    expect(code).to.include('\\author{Asha \\\\ \\small Lectures by Prof. Rao}')
    expect(code).not.to.include('polyglossia')
    const found = readCourse(new Map([['course.tex', code]]), 'course.tex')!
    expect(found.next).to.equal(2)
    expect(
      courseFile({ title: 'गणित', teacher: '', author: '' }, 'a', {
        by: name => name,
      })
    ).to.include('\\title{\\texthindi{गणित}}')
    expect(
      courseFile(
        { title: 'Algebra', teacher: '', author: '' },
        'a',
        { by: name => name },
        'समूह'
      )
    ).to.include('polyglossia')
  })
})
