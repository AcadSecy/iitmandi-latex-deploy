import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assembleTemplate,
  listTemplateIds,
  readTemplate,
  TEMPLATES_DIR,
} from '../../../scripts/assemble.mjs'
import {
  main,
  parseArgs,
  publishTemplate,
} from '../../../scripts/publish-templates.mjs'

function fakeServices({ status = 'success', conflict = false } = {}) {
  const calls = []
  const record =
    (name, result) =>
    async (...args) => {
      calls.push([name, ...args])
      return typeof result === 'function' ? result(...args) : result
    }
  return {
    calls,
    UserGetter: {
      promises: {
        getUserByMainEmail: record('getUserByMainEmail', email =>
          email === 'templates@iitmandi.ac.in' ? { _id: 'owner-id' } : null
        ),
      },
    },
    ProjectUploadManager: {
      promises: {
        createProjectFromZipArchiveWithName: record('createProject', {
          project: { _id: 'project-id' },
        }),
      },
    },
    ProjectOptionsHandler: {
      promises: { setCompiler: record('setCompiler') },
    },
    ProjectRootDocManager: {
      promises: { setRootDocFromName: record('setRootDocFromName') },
    },
    ProjectDeleter: { promises: { deleteProject: record('deleteProject') } },
    CompileManager: {
      promises: {
        compile: record('compile', {
          status,
          buildId: status === 'success' ? 'build-1' : undefined,
        }),
      },
    },
    TemplateGalleryManager: {
      createTemplateFromProject: record(
        'createTemplateFromProject',
        conflict
          ? { conflict: true, templateOwnerName: 'someone else' }
          : { conflict: false, templateId: 'template-id' }
      ),
    },
  }
}

// Layouts of our own, which no office of the Institute has approved
const NEUTRAL_NAMES = [
  'Internship Report',
  'Journal Paper',
  'Lecture Notes',
  'Research Proposal',
  'Statement of Purpose',
  'Weekly Progress Report',
]

describe('IIT Mandi templates', function () {
  it('has valid metadata and files for every template', function () {
    const ids = listTemplateIds()
    expect(ids).toContain('thesis')
    for (const id of ids) {
      const { metadata } = readTemplate(id)
      if (!NEUTRAL_NAMES.includes(metadata.name)) {
        expect(metadata.name).toMatch(/^IIT Mandi /)
      }
      expect(metadata.description.length).toBeLessThan(1000)
    }
  })

  it('never mentions the upstream product name in what users see', function () {
    for (const id of listTemplateIds()) {
      const { metadata } = readTemplate(id)
      expect(JSON.stringify(metadata)).not.toMatch(/overleaf/i)
    }
  })

  describe('template source checks', function () {
    const read = (...parts) =>
      fs.readFileSync(path.join(TEMPLATES_DIR, ...parts), 'utf8')
    const stripComments = text =>
      text
        .split('\n')
        .map(line => line.replace(/((?:^|[^\\])(?:\\\\)*)%.*$/, '$1'))
        .join('\n')

    it('gives unnumbered thesis chapters a hyperref anchor before adding them to the ToC', function () {
      const cls = stripComments(read('shared', 'iitmandi-thesis.cls'))
      const matches = [...cls.matchAll(/\\addcontentsline\{toc\}\{chapter\}/g)]
      expect(matches.length).toBe(3)
      for (const match of matches) {
        const before = cls.slice(Math.max(0, match.index - 40), match.index)
        expect(before).toMatch(/\\phantomsection\s*$/)
      }
    })

    it('leaves the back of the title page blank in twoside mode', function () {
      const cls = stripComments(read('shared', 'iitmandi-thesis.cls'))
      const start = cls.indexOf('\\renewcommand{\\maketitle}')
      const end = cls.indexOf('\\newcommand{\\iitm@signature}')
      expect(start).toBeGreaterThan(-1)
      expect(end).toBeGreaterThan(start)
      const maketitle = cls.slice(start, end)
      expect(maketitle).not.toContain('\\setcounter{page}{1}')
      expect(maketitle).toContain(
        '\\if@twoside\\thispagestyle{empty}\\null\\newpage\\fi'
      )
    })

    it('loads T1 fontenc only under pdfTeX and before font packages', function () {
      const cls = stripComments(read('shared', 'iitmandi-thesis.cls'))
      const iftex = cls.indexOf('\\RequirePackage{iftex}')
      const fontenc = cls.indexOf('\\RequirePackage[T1]{fontenc}')
      const ifcmfont = cls.indexOf('\\if@iitmcmfont', iftex)
      const lmodern = cls.indexOf('\\RequirePackage{lmodern}')
      const newtxtext = cls.indexOf('\\RequirePackage{newtxtext}')
      expect(iftex).toBeGreaterThan(-1)
      expect(fontenc).toBeGreaterThan(iftex)
      expect(ifcmfont).toBeGreaterThan(fontenc)
      expect(fontenc).toBeLessThan(lmodern)
      expect(fontenc).toBeLessThan(newtxtext)
      expect(cls.slice(iftex, fontenc)).toContain('\\ifPDFTeX')
      expect(cls.slice(fontenc, ifcmfont)).toContain('\\fi')
    })

    it('includes a list of tables in the project report front matter', function () {
      const report = stripComments(read('project-report', 'main.tex'))
      expect(report).toContain('\\begin{table}')
      const front = report.slice(
        report.indexOf('\\frontmatter'),
        report.indexOf('\\mainmatter')
      )
      expect(front).toContain('\\listoftables')
    })

    it('documents class options, preloaded packages, degree and cosupervisor clearly', function () {
      const thesis = read('thesis', 'main.tex')
      const report = read('project-report', 'main.tex')
      for (const tex of [thesis, report]) {
        const comments = tex
          .split('\n')
          .filter(line => line.trimStart().startsWith('%'))
          .join('\n')
        expect(comments).toMatch(/\[10pt\].*\[11pt\]/)
        expect(comments).toContain('geometry')
        expect(comments).toContain('hyperref')
        expect(comments).toContain('own options')
      }
      const reportComments = report
        .split('\n')
        .filter(line => line.trimStart().startsWith('%'))
        .join('\n')
      expect(thesis).toMatch(
        /^%.*Master of Technology \(by Research\)|^\s*\\degree\{[^}]+\}\s*%.*Master of Technology \(by Research\)/m
      )
      expect(reportComments).toContain('[cmfont]')
      expect(reportComments).toContain('\\cosupervisor')
    })

    it('ends the assignment header rule with \\par for even spacing', function () {
      const assignment = stripComments(read('assignment', 'main.tex'))
      expect(assignment).toContain(
        '\\noindent\\rule{\\textwidth}{0.8pt}\\par\n\\noindent\\textbf{Name:}'
      )
    })

    it('warns poster users about blocktitlefgcolor when switching away from Simple', function () {
      const poster = read('poster', 'main.tex')
      expect(poster).toContain('\\colorlet{blocktitlebgcolor}{iitmnavy}')
      expect(poster).toContain('\\colorlet{blocktitlefgcolor}{iitmnavy}')
      expect(poster).toMatch(/%.*Simple.*blocktitlefgcolor/)
    })

    it('keeps the presentation template safe when changing themes and shows frame subtitles', function () {
      const main = stripComments(read('presentation', 'main.tex'))
      const theme = stripComments(
        read('presentation', 'beamerthemeIITMandi.sty')
      )
      const themeColors = [...theme.matchAll(/\\definecolor\{([^}]+)\}/g)].map(
        match => match[1]
      )
      expect(themeColors).toContain('iitmnavy')
      for (const color of themeColors) {
        expect(main, color).not.toContain(`\\color{${color}}`)
      }
      expect(theme).toContain('\\insertframesubtitle')
    })

    it('says of the new reports that they are no official format', function () {
      for (const id of ['internship-report', 'research-proposal']) {
        expect(readTemplate(id).metadata.description).toContain(
          'not an officially approved format'
        )
        expect(read(id, 'main.tex')).toContain('not an officially approved')
      }
    })

    it('keeps the layout out of the text that all the journal files print', function () {
      const body = stripComments(read('journal-paper', 'body.tex'))
      expect(body).not.toMatch(/\\(?:usepackage|documentclass|maketitle)/)
      for (const file of ['main', 'ieee', 'elsevier', 'acm']) {
        const main = stripComments(read('journal-paper', `${file}.tex`))
        expect(main).toContain('\\input{body}')
        expect(main).toContain('\\input{abstract}')
      }
    })

    it('puts the newest week first in the weekly report', function () {
      const main = stripComments(read('weekly-progress', 'main.tex'))
      const weeks = [...main.matchAll(/\\input\{weeks\/week-(\d+)\}/g)].map(
        match => Number(match[1])
      )
      expect(weeks.length).toBeGreaterThan(1)
      expect(weeks).toEqual([...weeks].sort((a, b) => b - a))
      for (const week of weeks) {
        const text = read('weekly-progress', 'weeks', `week-0${week}.tex`)
        for (const part of ['From last week', 'Done', 'Planned', 'Blocked']) {
          expect(text).toContain(part)
        }
      }
    })

    it('assembles every template with balanced structure and resolving local targets', function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'templates-check-'))
      try {
        for (const id of listTemplateIds()) {
          const out = path.join(dir, id)
          const { metadata } = assembleTemplate(id, out)
          const files = fs
            .readdirSync(out, { recursive: true })
            .map(String)
            .filter(name => /\.(tex|sty|cls)$/.test(name))
          const bibFiles = fs
            .readdirSync(out, { recursive: true })
            .map(String)
            .filter(name => /\.bib$/.test(name))
          const combined = files
            .map(name =>
              stripComments(fs.readFileSync(path.join(out, name), 'utf8'))
            )
            .join('\n')

          // Brace and environment balance per source file
          for (const name of files) {
            const stripped = stripComments(
              fs.readFileSync(path.join(out, name), 'utf8')
            )
            const code = stripped.replace(/\\./g, '')
            let depth = 0
            for (const ch of code) {
              if (ch === '{') depth++
              else if (ch === '}') depth--
              expect(depth, `${id}/${name}`).toBeGreaterThanOrEqual(0)
            }
            expect(depth, `${id}/${name}`).toBe(0)
            const envStack = []
            let envCount = 0
            for (const [, kind, env] of stripped
              .replace(/\\\\/g, '')
              .matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
              if (kind === 'begin') {
                envStack.push(env)
                envCount++
              } else {
                expect(envStack.pop(), `${id}/${name}: \\end{${env}}`).toBe(env)
              }
            }
            if (name === metadata.mainFile) {
              expect(envCount, `${id}/${name}`).toBeGreaterThan(0)
            }
            expect(envStack, `${id}/${name}`).toEqual([])
          }

          // Local \input, \include, \addbibresource, \usetheme and \includegraphics targets exist
          for (const match of combined.matchAll(
            /\\(?:input|include)\{([^}]+)\}/g
          )) {
            const target = match[1].endsWith('.tex')
              ? match[1]
              : `${match[1]}.tex`
            expect(
              fs.existsSync(path.join(out, target)),
              `${id}: ${target}`
            ).toBe(true)
          }
          for (const match of combined.matchAll(
            /\\addbibresource\{([^}]+)\}/g
          )) {
            expect(
              fs.existsSync(path.join(out, match[1])),
              `${id}: ${match[1]}`
            ).toBe(true)
          }
          for (const match of combined.matchAll(/\\usetheme\{([^}]+)\}/g)) {
            const sty = `beamertheme${match[1]}.sty`
            if (fs.readdirSync(out).some(f => f.startsWith('beamertheme'))) {
              expect(fs.existsSync(path.join(out, sty)), `${id}: ${sty}`).toBe(
                true
              )
            }
          }
          for (const match of combined.matchAll(
            /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g
          )) {
            if (match[1].startsWith('\\')) continue
            const base = path.join(out, match[1])
            const exists = [
              base,
              `${base}.jpg`,
              `${base}.png`,
              `${base}.pdf`,
            ].some(p => fs.existsSync(p))
            expect(exists, `${id}: ${match[1]}`).toBe(true)
          }

          // Every \ref/\eqref matches a \label and every \cite matches a .bib entry
          const labels = new Set(
            [...combined.matchAll(/\\label\{([^}]+)\}/g)].map(m => m[1])
          )
          for (const match of combined.matchAll(/\\(?:eq)?ref\{([^}]+)\}/g)) {
            expect(labels.has(match[1]), `${id}: ref ${match[1]}`).toBe(true)
          }
          const bibKeys = new Set(
            bibFiles.flatMap(name =>
              [
                ...fs
                  .readFileSync(path.join(out, name), 'utf8')
                  .matchAll(/@\w+\{([^,\s]+),/g),
              ].map(m => m[1])
            )
          )
          for (const match of combined.matchAll(/\\cite\{([^}]+)\}/g)) {
            for (const key of match[1].split(',').map(s => s.trim())) {
              expect(bibKeys.has(key), `${id}: cite ${key}`).toBe(true)
            }
          }

          // Main file exists in assembled output
          expect(fs.existsSync(path.join(out, metadata.mainFile))).toBe(true)
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })
  })

  describe('assembleTemplate', function () {
    let dir
    beforeEach(function () {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assemble-test-'))
    })
    afterEach(function () {
      fs.rmSync(dir, { recursive: true, force: true })
    })

    it('copies the template and its shared files, without template.json', function () {
      const out = path.join(dir, 'thesis')
      assembleTemplate('thesis', out)
      expect(fs.existsSync(path.join(out, 'main.tex'))).toBe(true)
      expect(fs.existsSync(path.join(out, 'iitmandi-thesis.cls'))).toBe(true)
      expect(fs.existsSync(path.join(out, 'iitmandi-logo.jpg'))).toBe(true)
      expect(fs.existsSync(path.join(out, 'template.json'))).toBe(false)
    })
  })

  describe('parseArgs', function () {
    it('selects all templates by default', function () {
      expect(parseArgs(['--owner=a@b.c']).ids).toEqual(listTemplateIds())
    })

    it('selects the templates given with --only', function () {
      expect(parseArgs(['--only=thesis, cv']).ids).toEqual(['thesis', 'cv'])
    })

    it('rejects unknown templates', function () {
      expect(() => parseArgs(['--only=nope'])).toThrow(/unknown template/)
    })
  })

  describe('publishTemplate', function () {
    let workDir
    beforeEach(function () {
      workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-test-'))
    })
    afterEach(function () {
      fs.rmSync(workDir, { recursive: true, force: true })
    })

    it('imports, compiles and publishes the template, then deletes the project', async function () {
      const services = fakeServices()
      const message = await publishTemplate(services, {
        id: 'thesis',
        ownerId: 'owner-id',
        keepProject: false,
        workDir,
      })
      expect(message).toMatch(/published "IIT Mandi Thesis"/)
      expect(services.calls.map(call => call[0])).toEqual([
        'createProject',
        'setCompiler',
        'setRootDocFromName',
        'compile',
        'createTemplateFromProject',
        'deleteProject',
      ])
      const [, ownerId, name, zipPath] = services.calls[0]
      expect(ownerId).toBe('owner-id')
      expect(name).toBe('IIT Mandi Thesis')
      expect(fs.statSync(zipPath).size).toBeGreaterThan(1000)
      const [, publish] = services.calls[4]
      expect(publish).toMatchObject({
        projectId: 'project-id',
        userId: 'owner-id',
        templateSource: {
          name: 'IIT Mandi Thesis',
          category: '/templates/thesis',
          license: 'lppl_1.3c',
          build: 'build-1',
          override: true,
        },
      })
    })

    it('keeps the project when asked to', async function () {
      const services = fakeServices()
      await publishTemplate(services, {
        id: 'cv',
        ownerId: 'owner-id',
        keepProject: true,
        workDir,
      })
      expect(services.calls.map(call => call[0])).not.toContain('deleteProject')
    })

    it('fails without publishing when the compile fails, and still deletes the project', async function () {
      const services = fakeServices({ status: 'failure' })
      const error = await publishTemplate(services, {
        id: 'cv',
        ownerId: 'owner-id',
        keepProject: false,
        workDir,
      }).catch(err => err)
      expect(error.message).toMatch(/status "failure"/)
      const names = services.calls.map(call => call[0])
      expect(names).not.toContain('createTemplateFromProject')
      expect(names[names.length - 1]).toBe('deleteProject')
    })

    it('reports a template owned by someone else', async function () {
      const services = fakeServices({ conflict: true })
      const error = await publishTemplate(services, {
        id: 'cv',
        ownerId: 'owner-id',
        keepProject: false,
        workDir,
      }).catch(err => err)
      expect(error.message).toMatch(/belongs to someone else/)
    })
  })

  describe('main', function () {
    beforeEach(function () {
      vi.spyOn(console, 'log').mockImplementation(() => {})
      vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    it('asks for an owner', async function () {
      expect(await main([], fakeServices())).toBe(2)
    })

    it('lists the templates on a dry run without touching anything', async function () {
      const services = fakeServices()
      expect(await main(['--owner=x@y.z', '--dry-run'], services)).toBe(0)
      expect(services.calls).toEqual([])
    })

    it('fails for an unknown owner', async function () {
      expect(
        await main(['--owner=nobody@iitmandi.ac.in'], fakeServices())
      ).toBe(1)
    })

    it('publishes the selected templates', async function () {
      const services = fakeServices()
      expect(
        await main(['--owner=templates@iitmandi.ac.in', '--only=cv'], services)
      ).toBe(0)
      expect(services.calls.map(call => call[0])).toContain(
        'createTemplateFromProject'
      )
    })
  })
})
