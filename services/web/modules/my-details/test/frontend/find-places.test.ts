import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import {
  clearDetails,
  loadDetails,
  needsOtherFont,
  noDetails,
  saveDetails,
  splitCourse,
  splitDepartment,
  splitProgramme,
  type Details,
} from '../../frontend/js/details'
import {
  documentFiles,
  fillIn,
  findPlaces,
  plain,
  toLatex,
} from '../../frontend/js/find-places'

const WEB = path.join(__dirname, '../../../..')
const TEMPLATES = path.join(WEB, 'modules/iitmandi-templates/templates')
const SAMPLES = path.join(WEB, 'app/templates/project_files')
const template = (name: string, file = 'main.tex') =>
  readFileSync(path.join(TEMPLATES, name, file), 'utf-8')

const asha: Details = {
  name: 'Asha Rao',
  roll: 'B23042',
  programme: 'M.Sc (Chemistry)',
  department: 'School of Chemical Sciences (SCS)',
  supervisor: 'Dr. R. Mehta',
  email: 'b23042@students.iitmandi.ac.in',
  course: 'CY 210: Physical Chemistry',
}

/** What is offered, as [command, before, after] with "x" for a tick */
const offered = (source: string, details = asha) =>
  findPlaces(source, details).places.map(place => [
    place.ticked ? 'x' : place.state === 'other' ? 'other' : '-',
    place.command,
    place.before,
    place.after,
  ])

function fill(source: string, details = asha) {
  const ticked = findPlaces(source, details).places.filter(p => p.ticked)
  const changes = fillIn(source, details, ticked)!
  let text = source
  for (const { from, to, insert } of [...changes].reverse()) {
    text = text.slice(0, from) + insert + text.slice(to)
  }
  return text
}

describe('my details: places in the templates', function () {
  it('assignment', function () {
    expect(offered(template('assignment'))).to.deep.equal([
      ['x', '\\coursecode', 'IC 152', 'CY 210'],
      ['x', '\\coursename', 'Computing and Data Science', 'Physical Chemistry'],
      ['x', '\\studentname', 'Your Name', 'Asha Rao'],
      ['x', '\\rollnumber', 'B25001', 'B23042'],
      ['-', '\\instructor', 'Dr.\\ Instructor Name', 'Dr.\\ R. Mehta'],
    ])
  })

  it('lab report', function () {
    expect(
      offered(template('lab-report')).map(row => row.slice(0, 3))
    ).to.deep.equal([
      ['x', '\\coursecode', 'IC 161P'],
      ['x', '\\coursename', 'Applied Electronics Lab'],
      ['x', '\\studentname', 'Your Name'],
      ['x', '\\rollnumber', 'B25001'],
      ['-', '\\instructor', 'Dr.\\ Instructor Name'],
    ])
  })

  it('thesis', function () {
    expect(offered(template('thesis'))).to.deep.equal([
      ['x', '\\author', 'Your Full Name', 'Asha Rao'],
      ['x', '\\enrolment', 'D00000', 'B23042'],
      ['x', '\\degree', 'Doctor of Philosophy', 'M.Sc'],
      ['x', '\\discipline', 'Computer Science and Engineering', 'Chemistry'],
      [
        'x',
        '\\school',
        'School of Computing and Electrical Engineering',
        'School of Chemical Sciences',
      ],
      ['x', '\\supervisor', 'Dr.\\ Supervisor Name', 'Dr.\\ R. Mehta'],
    ])
    const filled = fill(template('thesis'))
    expect(filled).to.include('\\school[SCS]{School of Chemical Sciences}')
    expect(filled).to.include(
      '\\supervisor{Dr.\\ R. Mehta}{Associate Professor}'
    )
    // What is commented out stays
    expect(filled).to.include('% \\cosupervisor{Dr.\\ Co-supervisor Name}')
    expect(
      offered(template('thesis', 'frontmatter/publications.tex'))
    ).to.deep.equal([
      ['x', '', 'Your Name', 'Asha Rao'],
      ['x', '', 'Your Name', 'Asha Rao'],
    ])
  })

  it('leaves out a short name that does not fit', function () {
    expect(
      fill(template('thesis'), { ...asha, department: 'School of Management' })
    ).to.include('\\school{School of Management}')
  })

  it('project report', function () {
    expect(offered(template('project-report'))).to.deep.equal([
      ['x', '\\author', 'First Student', 'Asha Rao'],
      ['x', '\\author', 'B21001', 'B23042'],
      [
        'x',
        '\\course',
        'DP 301P: Design Practicum',
        'CY 210: Physical Chemistry',
      ],
      [
        'x',
        '\\school',
        'School of Computing and Electrical Engineering',
        'School of Chemical Sciences',
      ],
      ['x', '\\supervisor', 'Dr.\\ Faculty Mentor', 'Dr.\\ R. Mehta'],
    ])
    expect(fill(template('project-report'))).to.include(
      '\\author{Asha Rao (B23042)\\\\ Second Student (B21002)\\\\ Third'
    )
  })

  it('formal letter', function () {
    expect(offered(template('formal-letter'))).to.deep.equal([
      ['x', '\\sendername', 'Your Name', 'Asha Rao'],
      ['x', '', 'B25001', 'B23042'],
      [
        'x',
        '',
        'B.Tech (Computer Science and Engineering)',
        'M.Sc (Chemistry)',
      ],
      [
        'x',
        '',
        'b25001@students.iitmandi.ac.in',
        'b23042@students.iitmandi.ac.in',
      ],
    ])
    const filled = fill(template('formal-letter'))
    expect(filled).to.include('Roll number B23042, M.Sc (Chemistry)\\\\')
    expect(filled).to.include(
      '\\href{mailto:b23042@students.iitmandi.ac.in}{b23042@students.iitmandi.ac.in}}'
    )
  })

  it('presentation', function () {
    const filled = fill(template('presentation'))
    expect(filled).to.include('\\author[Asha Rao]{Asha Rao}')
    expect(filled).to.include(
      '\\institute{School of Chemical Sciences\\\\ Indian Institute'
    )
    expect(
      fill(template('presentation'), { ...asha, name: 'A [B] C' })
    ).to.include('\\author[{A [B] C}]{A [B] C}')
  })

  it('poster', function () {
    const filled = fill(template('poster'))
    expect(filled).to.include(
      '\\author{Asha Rao, Second Author and Dr.\\ R. Mehta}'
    )
    expect(filled).to.include(
      '\\institute{School of Chemical Sciences, Indian Institute'
    )
  })

  it('CV', function () {
    const filled = fill(template('cv'))
    expect(filled).to.include('{\\LARGE\\bfseries Asha Rao}\\\\[2pt]')
    expect(filled).to.include(
      '\n  M.Sc (Chemistry) \\textbar\\ Roll number B23042\\\\'
    )
    expect(filled).to.include(
      '\\href{mailto:b23042@students.iitmandi.ac.in}{b23042@'
    )
    expect(filled).to.include('{Guide: Dr.\\ R. Mehta}')
  })

  it('example projects and blank projects', function () {
    for (const name of ['example-project', 'example-project-sp']) {
      const source = readFileSync(path.join(SAMPLES, name, 'main.tex'), 'utf-8')
      expect(offered(source)).to.deep.equal([
        ['x', '\\author', 'You', 'Asha Rao'],
      ])
    }
    for (const name of ['main.tex', 'mainbasic.tex']) {
      // As the server writes it, with the name of the account
      const source = readFileSync(path.join(SAMPLES, name), 'utf-8')
        .replace('<%= user.first_name %> <%= user.last_name %>', 'asha r')
        .replace(/<%[^]*?%>/g, '')
      expect(offered(source), name).to.deep.equal([
        ['other', '\\author', 'asha r', 'Asha Rao'],
      ])
      expect(
        findPlaces(source, { ...asha, name: 'Asha R' }),
        name
      ).to.deep.equal({ places: [], filled: 1 })
    }
  })

  it('finds nothing in a template that was filled in', function () {
    for (const name of readdirSync(TEMPLATES)) {
      if (name === 'shared') continue
      const filled = fill(template(name))
      expect(
        findPlaces(filled, asha).places.filter(p => p.ticked),
        name
      ).to.deep.equal([])
      // only the details are new
      expect(filled.split('\n')).to.have.length(
        template(name).split('\n').length
      )
    }
  })

  it('offers nothing in the other files of the templates', function () {
    const files = (
      readdirSync(TEMPLATES, { recursive: true }) as string[]
    ).filter(name => /\.(?:tex|cls|sty|bib)$/.test(name))
    const other = files.filter(
      name => !name.endsWith('main.tex') && !name.endsWith('publications.tex')
    )
    expect(other).to.have.length.greaterThan(8)
    for (const name of other) {
      // the same front page again, for the class of a publisher
      if (/^journal-paper\/(?:ieee|elsevier|acm)\.tex$/.test(name)) continue
      const source = readFileSync(path.join(TEMPLATES, name), 'utf-8')
      expect(offered(source), name).to.deep.equal([])
    }
  })
})

describe('my details: places', function () {
  it('shows a placeholder without the detail, but does not tick it', function () {
    expect(
      offered('\\newcommand{\\rollnumber}{B25001}', noDetails())
    ).to.deep.equal([['-', '\\rollnumber', 'B25001', null]])
    // a programme without a branch says nothing about the branch
    expect(
      offered('\\discipline{Computer Science and Engineering}', {
        ...noDetails(),
        programme: 'PhD',
      })
    ).to.deep.equal([
      ['-', '\\discipline', 'Computer Science and Engineering', null],
    ])
  })

  it('shows what somebody wrote, but does not tick it', function () {
    expect(
      offered('\\newcommand{\\studentname}{Ravi}\n\\author{}')
    ).to.deep.equal([
      ['other', '\\studentname', 'Ravi', 'Asha Rao'],
      ['x', '\\author', '', 'Asha Rao'],
    ])
    expect(offered('\\studentname{Ravi}', noDetails())).to.deep.equal([])
  })

  it('leaves ordinary text and hidden text alone', function () {
    for (const text of [
      'Write Your Name and B25001 on top. You can ask the Author.',
      '% \\author{Your Name}',
      '\\verb|\\author{Your Name}| and \\begin{verbatim}\n\\author{Your Name}\n\\end{verbatim}',
      '\\begin{lstlisting}\n\\newcommand{\\studentname}{Your Name}\n\\end{lstlisting}',
      '\\end{document}\n\\author{Your Name}',
      '\\newcommand{\\student}{Your Name}',
      '\\newcommand{\\studentname}[1]{Your Name}',
      '\\renewcommand{\\author}[1]{\\def\\@author{#1}}',
      '\\author{#1}',
      '\\author{\\studentname}',
      '\\author{Ravi\\\\ Meena}',
      '\\author{\\IEEEauthorblockN{Given Name Surname}}',
      '\\authorname{Your Name}',
      '\\author',
      '\\author{Your Name',
      '\\section{Course}\\course',
    ]) {
      expect(offered(text), text).to.deep.equal([])
    }
    expect(offered('50\\% \\author{Your Name}')).to.have.length(1)
  })

  it('sees that a detail is there already', function () {
    for (const text of [
      '\\author{Asha Rao}',
      '\\author{Asha~Rao}',
      '\\author{Asha Rao (B23042)}',
      '\\supervisor{Dr.\\ R. Mehta}{Professor}',
    ]) {
      expect(findPlaces(text, asha), text).to.deep.equal({
        places: [],
        filled: 1,
      })
    }
  })

  it('reads every way to define a command', function () {
    for (const start of [
      '\\newcommand{\\studentname}',
      '\\newcommand*{\\studentname}',
      '\\newcommand\\studentname',
      '\\renewcommand { \\studentname } ',
      '\\providecommand{\\StudentName}',
      '\\def\\studentname',
    ]) {
      expect(fill(`${start}{Your Name}`), start).to.equal(`${start}{Asha Rao}`)
    }
  })

  it('escapes what LaTeX would read', function () {
    const odd = {
      ...asha,
      name: "O'Neil & Sons",
      roll: '50%_x',
      supervisor: 'Prof. {A} \\ #1 ~^$',
    }
    expect(fill('\\author{You}\n\\enrolment{D00000}', odd)).to.equal(
      "\\author{O'Neil \\& Sons}\n\\enrolment{50\\%\\_x}"
    )
    expect(toLatex(odd.supervisor)).to.equal(
      'Prof.\\ \\{A\\} \\textbackslash{} \\#1 \\textasciitilde{}\\textasciicircum{}\\$'
    )
    // and it knows its own text again
    for (const value of [odd.name, odd.roll, odd.supervisor, 'आशा राव']) {
      expect(plain(toLatex(value))).to.equal(value)
      const source = `\\author{${toLatex(value)}}`
      expect(findPlaces(source, { ...asha, name: value }).filled).to.equal(1)
    }
  })

  it('works on the text as it is when it is filled in', function () {
    const source = '\\author{You}\n\\enrolment{D00000}'
    const { places } = findPlaces(source, asha)
    expect(places.map(place => place.line)).to.deep.equal([1, 2])
    const longer = `% a new line\n\n${source}`
    expect(fillIn(longer, asha, places)).to.deep.equal([
      { from: 22, to: 25, insert: 'Asha Rao' },
      { from: 38, to: 44, insert: 'B23042' },
    ])
    // somebody else was quicker
    expect(
      fillIn('\\author{Ravi}\n\\enrolment{D00000}', asha, places)
    ).to.equal(null)
    expect(fillIn(source, { ...asha, name: 'Ravi' }, places)).to.equal(null)
  })

  it('is quick with long and broken text', function () {
    const started = performance.now()
    findPlaces('\\author{'.repeat(20000), asha)
    findPlaces('\\begin{verbatim}'.repeat(3000), asha)
    findPlaces(`${'word \\emph{x} % c\n'.repeat(40000)}\\author{You}`, asha)
    expect(performance.now() - started).to.be.lessThan(3000)
  })

  it('follows the files of a document', function () {
    const project: Record<string, string> = {
      'main.tex': '\\input{a}\n% \\input{no}\n\\include{b} \\input c.tex',
      'a.tex': '\\input{main}',
      'b.tex': 'B',
      'c.tex': 'C',
      'no.tex': 'no',
    }
    const files = documentFiles(
      'main.tex',
      name => project[name] ?? null,
      name =>
        name in project ? name : `${name}.tex` in project ? `${name}.tex` : null
    )
    expect([...files.keys()]).to.deep.equal([
      'main.tex',
      'a.tex',
      'b.tex',
      'c.tex',
    ])
  })
})

describe('my details: details', function () {
  afterEach(function () {
    localStorage.clear()
  })

  it('takes a programme, a course and a department apart', function () {
    expect(splitProgramme('B.Tech (CSE)')).to.deep.equal({
      degree: 'B.Tech',
      discipline: 'CSE',
    })
    expect(splitProgramme('M.Tech in VLSI')).to.deep.equal({
      degree: 'M.Tech',
      discipline: 'VLSI',
    })
    expect(splitProgramme('B.Tech, Civil Engineering').discipline).to.equal(
      'Civil Engineering'
    )
    expect(splitProgramme('Master of Science (by Research)')).to.deep.equal({
      degree: 'Master of Science (by Research)',
      discipline: '',
    })
    expect(splitCourse('IC 152: Computing and Data Science')).to.deep.equal({
      code: 'IC 152',
      name: 'Computing and Data Science',
    })
    expect(splitCourse('DP301P Design Practicum')).to.deep.equal({
      code: 'DP301P',
      name: 'Design Practicum',
    })
    expect(splitCourse('IC 152')).to.deep.equal({ code: 'IC 152', name: '' })
    expect(splitCourse('Design Practicum')).to.deep.equal({
      code: '',
      name: 'Design Practicum',
    })
    expect(splitDepartment('School of Engineering (SE)')).to.deep.equal({
      name: 'School of Engineering',
      short: 'SE',
    })
  })

  it('stores them for each account apart', function () {
    expect(loadDetails('u1')).to.equal(null)
    expect(saveDetails('u1', asha)).to.equal(true)
    expect(loadDetails('u1')).to.deep.equal(asha)
    expect(loadDetails('u2')).to.equal(null)
    clearDetails('u1')
    expect(loadDetails('u1')).to.equal(null)
    expect(localStorage).to.have.length(0)
  })

  it('survives damaged storage', function () {
    for (const text of ['{', '5', 'null', '[]', '{"name":7}', '{"name":" "}']) {
      localStorage.setItem('my-details:u', text)
      expect(loadDetails('u'), text).to.equal(null)
    }
    localStorage.setItem('my-details:u', '{"name":"A\\n B","roll":{}}')
    expect(loadDetails('u')).to.deep.equal({ ...noDetails(), name: 'A B' })
  })

  it('knows which letters need another font', function () {
    expect(needsOtherFont('आशा')).to.equal(true)
    expect(needsOtherFont('José Müller & Co. 50%')).to.equal(false)
  })

  it('takes no temperature or angle for a degree', function () {
    const details = { ...noDetails(), programme: 'B.Tech (Civil Engineering)' }
    for (const text of [
      'Heated to 30\\degree{} C and $45\\degree{}$',
      '\\begin{document}\n30\\degree{C}, 30\n\\degree{} C\n\\end{document}',
    ]) {
      expect(findPlaces(text, details).places, text).to.deep.equal([])
    }
    const thesis = '\\degree{}\n\\begin{document}\n30\\degree{}\n'
    expect(
      findPlaces(thesis, details).places.map(({ from, insert }) => [
        from,
        insert,
      ])
    ).to.deep.equal([[8, 'B.Tech']])
    expect(
      findPlaces('\\degree{Doctor of Philosophy}', details).places
    ).to.have.length(1)
  })

  it('ignores \\lstinline with braces or options and never emits overlapping places', function () {
    for (const text of [
      '\\lstinline{\\newcommand{\\studentname}{Your Name}}',
      '\\lstinline[language=TeX]{\\newcommand{\\studentname}{Your Name}}',
      '\\lstinline[language=TeX]|\\author{Your Name}|',
    ]) {
      expect(offered(text), text).to.deep.equal([])
    }
    const { places } = findPlaces(
      '\\newcommand{\\authorname}{Roll number B25001}\n\\author{Roll number B25001}',
      asha
    )
    for (let i = 1; i < places.length; i++) {
      expect(places[i].from).to.be.at.least(places[i - 1].to)
    }
  })

  it('refuses to fill when a duplicate placeholder was added elsewhere', function () {
    const before = '\\newcommand{\\studentname}{Your Name}'
    const { places } = findPlaces(before, asha)
    const after = `${before}\n${before}`
    expect(fillIn(after, asha, places, places)).to.equal(null)
  })

  it('offers a known roll number inside an otherwise unrecognised author', function () {
    const source = '\\author{Roll number B25001}'
    const { places } = findPlaces(source, asha)
    const chosen = places.filter(place => place.ticked)
    expect(chosen.map(place => place.detail)).to.deep.equal(['roll'])
    expect(fillIn(source, asha, chosen, places)).to.deep.equal([
      {
        from: source.indexOf('B25001'),
        to: source.indexOf('}'),
        insert: asha.roll,
      },
    ])
  })

  it('keeps an optional author name changed after the place was shown', function () {
    const before = '\\author[Your Name]{Your Name}'
    const { places } = findPlaces(before, asha)
    const chosen = places.filter(place => place.ticked)
    expect(chosen).to.have.length(1)
    expect(fillIn(before, asha, chosen, places)).not.to.equal(null)
    const after = '\\author[Author]{Your Name}'
    expect(fillIn(after, asha, chosen, places)).to.equal(null)
  })

  it('fills a long author placeholder without replacing a supplied short name', function () {
    const source = '\\author[Lab Group]{Your Name}'
    expect(fill(source)).to.equal('\\author[Lab Group]{Asha Rao}')
  })

  it('keeps comments in and between author arguments', function () {
    const between = '\\author[Your Name]% note for later\n{Your Name}'
    expect(fill(between)).to.equal(
      '\\author[Your Name]% note for later\n{Asha Rao}'
    )
    const inside = '\\author{Your % note for later\nName}'
    expect(fill(inside)).to.equal(inside)
  })
})
