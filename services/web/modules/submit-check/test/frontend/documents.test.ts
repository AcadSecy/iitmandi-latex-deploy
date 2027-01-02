import { expect } from 'chai'
import { sampleThesis } from '../../../project-map/test/frontend/sample-thesis'
import {
  change,
  findAll,
  finishedThesis,
  newProject,
  old,
  project,
  template,
  templateNames,
} from './samples'

const reasons = (found: string[]) =>
  Array.from(new Set(found.map(line => line.split(':')[0])))

describe('ready to submit: whole documents', function () {
  this.timeout(20000)

  describe('the templates, as they come', function () {
    const expected: Record<string, string[]> = {
      assignment: ['Your Name', 'B25001', 'Instructor Name', 'First part of'],
      cv: ['Your Name', 'B22001', '98765 43210', 'Company Name', 'Award'],
      'formal-letter': ['Your Name', 'B25001', 'Hostel Name', 'State the'],
      'internship-report': [
        'Title of the Internship Project',
        'Your Name',
        'B25001',
        'Company Name',
        'Company Mentor',
        'Place for the certificate',
        'Describe what the company makes',
        'First goal',
        '.sample entries',
      ],
      'journal-paper': [
        'Title of the Paper',
        'Your Name',
        'Second Author',
        'keyword one',
        'Begin with one sentence',
        'Start with the problem',
        'Answer the question',
        'Say who had the idea',
      ],
      'lab-report': ['Your Name', 'B25001', 'Explain the sources of error'],
      'lecture-notes': ['Your Name', 'B25001', 'Instructor', '.sample notes'],
      poster: ['Title of the Research Poster', 'First Author', 'Keep|State'],
      presentation: ['Title of the Presentation', 'Your Name', 'Put the main'],
      'project-report': [
        'Title of the Project',
        'First Student',
        'Faculty Mentor',
        'Thank your mentor',
        'Describe what you built',
        'State what was achieved',
      ],
      'research-proposal': [
        'Title of the Project',
        'Your Name',
        'D00000',
        'Supervisor Name',
        'Say what the problem is',
        'To measure or find out',
        'Give a reason',
      ],
      'statement-of-purpose': [
        'Your Name',
        'University Name',
        'b25001',
        'Begin with the question',
      ],
      thesis: [
        'Title of the Thesis',
        'Your Full Name',
        'D00000',
        'Supervisor Name',
        'Thank your supervisor',
        'State the problem',
        'keyword one',
        'This chapter shows',
        'Summarise the contributions',
        'Derivations, data',
        'Your Name, Co-author Name',
      ],
      'weekly-progress': [
        'Title of the Project',
        'Your Name',
        'B25001',
        'Supervisor Name',
        '.sample entry',
      ],
    }

    it('knows all of them', function () {
      expect(Object.keys(expected).sort()).to.deep.equal(templateNames.sort())
    })

    for (const name of templateNames) {
      it(`finds what is left in "${name}", and nothing else`, async function () {
        const found = await findAll(template(name))
        for (const text of expected[name]) {
          expect(
            found.some(line =>
              new RegExp(`^(template|number): (${text})`).test(line)
            ),
            text
          ).to.equal(true)
        }
        // The figure and the table that are never mentioned really are not
        const others = found.filter(line => !/^(template|number):/.test(line))
        expect(others.every(line => line.startsWith('no-mention'))).to.equal(
          true
        )
        expect(others.length).to.be.at.most(1)
        expect(await findAll(template(name), { compile: old() })).to.deep.equal(
          ['pdf-old:  ()', ...found]
        )
      })
    }

    it('finds the text of the example projects', async function () {
      for (const name of ['example-project', 'example-project-sp'] as const) {
        const found = await findAll(newProject(name))
        expect(reasons(found)).to.deep.equal(['template'])
        expect(found[0]).to.equal(
          `template: Your Paper (main.tex:${name.endsWith('sp') ? 15 : 16})`
        )
        expect(found.join()).to.contain('Your abstract.')
      }
      expect(reasons(await findAll(newProject('')))).to.deep.equal([
        'template',
        'no-mention',
      ])
    })
  })

  describe('finished documents', function () {
    it('has nothing to say about a finished thesis', async function () {
      expect(await findAll(finishedThesis())).to.deep.equal([])
      expect(await findAll(finishedThesis(), { compile: old() })).to.deep.equal(
        ['pdf-old:  ()']
      )
    })

    it('has nothing to say about a long thesis', async function () {
      const files = sampleThesis({ chapters: 40, sections: 6, figures: 300 })
      const paths = new Set(files.keys())
      let text = ''
      for (let i = 1; i <= 300; i++) {
        paths.add(`figures/plot${i}.pdf`)
        // The sample leaves some of them unmentioned
        if (i % 9 === 0) text += `See \\figref{fig:${i}}.\n`
      }
      for (let c = 1; c <= 40; c++) text += `See Table~\\ref{tab:${c}}.\n`
      files.set(
        'chapters/chapter1.tex',
        files.get('chapters/chapter1.tex')! + text
      )
      const started = performance.now()
      expect(await findAll({ files, paths })).to.deep.equal([])
      expect(performance.now() - started).to.be.lessThan(4000)
    })

    it('has nothing to say about an assignment that is done', async function () {
      const done = change(template('assignment'), [
        ['main.tex', 'Your Name', 'Asha Rao'],
        ['main.tex', 'B25001', 'B25177'],
        ['main.tex', 'Instructor Name', 'Kavita Iyer'],
        ['main.tex', 'First part of the question.', 'Is 7 prime?'],
        ['main.tex', 'Second part of the question.', 'Is 8 prime?'],
        ['main.tex', 'Answer to the first part.', 'Yes.'],
        ['main.tex', /Answer to the second part[^:]*:/, 'No, see this table:'],
      ])
      expect(await findAll(done)).to.deep.equal([])
    })

    it('has nothing to say about a lab report that is done', async function () {
      const done = change(template('lab-report'), [
        ['main.tex', 'Your Name', 'Asha Rao'],
        ['main.tex', 'B25001', 'B25177'],
        ['main.tex', 'Instructor Name', 'Kavita Iyer'],
        ['main.tex', /Explain the sources.*/, 'The resistor was warm.'],
        ['main.tex', 'The measured', 'Table~\\ref{tab:observations} gives the'],
      ])
      expect(await findAll(done)).to.deep.equal([])
    })

    it('has nothing to say about slides that are done', async function () {
      const done = change(template('presentation'), [
        ['main.tex', 'Title of the Presentation', 'Rain and slopes'],
        ['main.tex', /\\subtitle.*\n/, ''],
        ['main.tex', /\[Your Name\]\{Your Name\}/, '{Asha Rao}'],
        ['main.tex', /\\item State[\s\S]*?remember\./, '\\item Slopes move.'],
        ['main.tex', 'Put the main insight here.', 'Water matters.'],
        ['main.tex', 'A short worked example.', 'Take one slope.'],
        ['main.tex', '81.2 & 12.4', '71.9 & 3.1'],
        [
          'main.tex',
          /\\item What was done[\s\S]*?comes next\./,
          '\\item Measure.',
        ],
      ])
      expect(await findAll(done)).to.deep.equal([])
    })

    it('has nothing to say about a letter and a resume', async function () {
      const letter = change(template('formal-letter'), [
        ['main.tex', 'Your Name', 'Asha Rao'],
        ['main.tex', 'B25001', 'B25177'],
        ['main.tex', /b25001@[^}]*\}\{b25001/, 'b25177@example.org}{b25177'],
        ['main.tex', 'Hostel Name', 'Parashar'],
        ['main.tex', /State the purpose[\s\S]*?the reader\./, 'May I join?'],
        ['main.tex', 'Copy of the relevant document.', 'My marks.'],
      ])
      expect(await findAll(letter)).to.deep.equal([])
      const resume = project({
        'main.tex':
          '\\documentclass{article}\\begin{document}{\\LARGE Asha Rao}\n\\section{Education}\nB.Tech.\n\\section{Skills}\nC\n\\end{document}',
      })
      expect(await findAll(resume)).to.deep.equal([])
    })
  })
})
