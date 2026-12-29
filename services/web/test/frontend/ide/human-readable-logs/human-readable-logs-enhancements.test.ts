import { expect } from 'chai'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import HumanReadableLogs from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogs'
import HumanReadableLogsHints from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogsHints'
import { findPackageOptionLine } from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogsEnhancements'

const fixturePath = '../../helpers/fixtures/logs/'

async function parseFixture(fixtureName: string) {
  const filePath = join(__dirname, fixturePath, fixtureName)
  const data = await readFile(filePath, 'utf-8')
  return HumanReadableLogs.parse(data, { ignoreDuplicates: true })
}

describe('HumanReadableLogs enhancements', function () {
  describe('glossaries and nomenclature warnings (#22)', function () {
    it('shows one warning when output.gls and output.acr are missing alongside the glossaries warning', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/glossaries/glossaries.sty',
        ')',
        'No file output.gls.',
        'No file output.acr.',
        '',
        'Package glossaries Warning: No \\printglossary or \\printglossaries found.',
        "(glossaries)                Remove \\makeglossaries if you don't want any",
        '(glossaries)                glossaries.',
        '',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.warnings).to.have.length(1)
      expect(
        result.all.filter(entry => entry.level === 'warning')
      ).to.have.length(1)
      expect(result.warnings[0]).to.include({
        level: 'warning',
        ruleId: 'hint_glossary_list_left_out',
        message: 'Glossary list was left out of the PDF',
        line: null,
      })
      expect(result.warnings[0].raw).to.include('No file output.gls.')
      expect(result.warnings[0].raw).to.include('No file output.acr.')
      expect(HumanReadableLogsHints.hint_glossary_list_left_out).to.exist
    })

    it('shows one warning when only output.nls is missing (nomencl)', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/nomencl/nomencl.sty',
        ')',
        'No file output.nls.',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.warnings).to.have.length(1)
      expect(result.warnings[0]).to.include({
        level: 'warning',
        ruleId: 'hint_nomenclature_list_left_out',
        message: 'Nomenclature list was left out of the PDF',
      })
      expect(HumanReadableLogsHints.hint_nomenclature_list_left_out).to.exist
    })

    it('combines missing glossary and nomenclature files into a single warning', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        'No file output.gls.',
        'No file output.nls.',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.warnings).to.have.length(1)
      expect(result.warnings[0].ruleId).to.equal(
        'hint_glossary_and_nomenclature_left_out'
      )
      expect(HumanReadableLogsHints.hint_glossary_and_nomenclature_left_out).to
        .exist
    })

    it('replaces a lone No \\printglossary warning with the helpful rule', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '',
        'Package glossaries Warning: No \\printglossary or \\printglossaries found.',
        '',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.warnings).to.have.length(1)
      expect(result.warnings[0].ruleId).to.equal('hint_glossaries_not_printed')
      expect(result.warnings[0].message).to.equal(
        'Glossary list was left out of the PDF'
      )
      expect(HumanReadableLogsHints.hint_glossaries_not_printed).to.exist
    })

    for (const ruleId of [
      'hint_glossary_list_left_out',
      'hint_nomenclature_list_left_out',
      'hint_glossary_and_nomenclature_left_out',
      'hint_glossaries_not_printed',
    ]) {
      // server-ce/config/latexmkrc runs makeglossaries and makeindex
      it(`says in ${ruleId} that the lists are built automatically`, function () {
        const hint = renderToStaticMarkup(
          HumanReadableLogsHints[ruleId].formattedContent() as any
        )
        expect(hint).to.include('built automatically')
        expect(hint).not.to.include('not run here')
      })
    }

    it('does not warn when the glossary or nomenclature file was read', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./output.gls)',
        '(./output.nls)',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.warnings).to.have.length(0)
    })

    it('does not confuse output.glsdefs with output.gls', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./output.glsdefs)',
        'No file output.gls.',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.warnings).to.have.length(1)
      expect(result.warnings[0].ruleId).to.equal('hint_glossary_list_left_out')
    })

    it('does not warn when automake or noidx already printed the glossary', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./output.gls)',
        '',
        'Package glossaries Warning: No \\printglossary or \\printglossaries found.',
        '',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(
        result.warnings.some(
          w =>
            w.ruleId === 'hint_glossary_list_left_out' ||
            w.ruleId === 'hint_glossaries_not_printed'
        )
      ).to.equal(false)
    })
  })

  describe('Emergency stop reasons (#35)', function () {
    it('adds the abort reason for runaway-arguments.log', async function () {
      const result = await parseFixture('runaway-arguments.log')
      const emergency = result.errors.find(e =>
        e.message.startsWith('Emergency stop')
      )

      expect(emergency).to.exist
      expect(emergency?.message).to.equal(
        'Emergency stop: job aborted, no legal \\end found'
      )
      expect(emergency?.ruleId).to.equal('hint_emergency_stop_no_legal_end')
      expect(HumanReadableLogsHints.hint_emergency_stop_no_legal_end).to.exist
    })

    it('shows the preceding missing-file error and line when Emergency stop follows it', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        "! LaTeX Error: File `x.sty' not found.",
        '',
        'Type X to quit or <RETURN> to proceed,',
        'or enter new name. (Default extension: sty)',
        'l.2 \\usepackage{x}',
        '',
        '! Emergency stop.',
        '<read *>',
        '         ',
        '*** (cannot \\read from terminal in nonstop modes)',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
      const emergency = result.errors.find(e =>
        e.message.startsWith('Emergency stop')
      )

      expect(emergency).to.exist
      expect(emergency?.message).to.equal(
        "Emergency stop: File `x.sty' not found."
      )
      expect(emergency?.line).to.equal(2)
      expect(emergency?.ruleId).to.equal('hint_emergency_stop_cannot_read')
      expect(HumanReadableLogsHints.hint_emergency_stop_cannot_read).to.exist
    })

    it('still assigns a readable hint to a bare Emergency stop', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '! Emergency stop.',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors).to.have.length(1)
      expect(result.errors[0].ruleId).to.equal('hint_emergency_stop')
      expect(result.errors[0].message).to.equal('Emergency stop.')
      expect(HumanReadableLogsHints.hint_emergency_stop).to.exist
    })

    it('shows the preceding error when Emergency stop says file error in nonstop mode', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '! Undefined control sequence.',
        'l.5 \\badcmd',
        '',
        '! Emergency stop.',
        '<*> main.tex',
        '*** (job aborted, file error in nonstop mode)',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
      const emergency = result.errors.find(e =>
        e.message.startsWith('Emergency stop')
      )

      expect(emergency?.message).to.equal(
        'Emergency stop: Undefined control sequence.'
      )
      expect(emergency?.line).to.equal(5)
      expect(emergency?.ruleId).to.equal('hint_emergency_stop')
    })
  })

  describe('Wrong package and class options (#35)', function () {
    it('redirects an unknown package option from the distro .sty file to the document', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/geometry/geometry.sty',
        'Package: geometry 2020/01/02 v5.9 Page Geometry',
        '',
        "! LaTeX Error: Unknown option `bogus' for package `geometry'.",
        '',
        'See the LaTeX manual or LaTeX Companion for explanation.',
        'l.1008 \\ProcessOptions\\relax',
        '',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors).to.have.length(1)
      expect(result.errors[0]).to.include({
        file: './main.tex',
        line: null,
        ruleId: 'hint_unknown_package_option',
        message: "Unknown option 'bogus' for package 'geometry'",
      })
      expect(result.errors[0].contentDetails).to.deep.equal([
        'bogus',
        'geometry',
      ])
      expect(HumanReadableLogsHints.hint_unknown_package_option).to.exist
    })

    it('keeps the document line when the log already shows \\usepackage', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/geometry/geometry.sty',
        "! LaTeX Error: Unknown option `bogus' for package `geometry'.",
        'l.4 \\usepackage[bogus]{geometry}',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0].file).to.equal('./main.tex')
      expect(result.errors[0].line).to.equal(4)
    })

    it('redirects a keyval error inside a distro .sty file to the outer package and document', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./preamble.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/geometry/geometry.sty',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/graphics/keyval.sty',
        '! Package keyval Error: bogus undefined.',
        'l.95 \\ProcessOptions\\relax',
        ')',
        ')',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0]).to.include({
        file: './preamble.tex',
        line: null,
        ruleId: 'hint_unknown_package_option',
        message: "Unknown option 'bogus' for package 'geometry'",
      })
    })

    it('leaves a keyval error in a user document untouched', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '! Package keyval Error: bogus undefined.',
        'l.12 \\includegraphics[bogus]{photo.png}',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0].file).to.equal('./main.tex')
      expect(result.errors[0].line).to.equal(12)
      expect(result.errors[0].ruleId).to.not.equal(
        'hint_unknown_package_option'
      )
    })

    it('handles file-line-error unknown class options', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/base/article.cls',
        "/usr/local/texlive/2026/texmf-dist/tex/latex/base/article.cls:320: LaTeX Error: Unknown option `badcls' for class `article'.",
        'l.320 \\ProcessOptions\\relax',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0]).to.include({
        file: './main.tex',
        line: null,
        ruleId: 'hint_unknown_class_option',
        message: "Unknown option 'badcls' for class 'article'",
      })
      expect(HumanReadableLogsHints.hint_unknown_class_option).to.exist
    })

    it('redirects an unknown option for a local .sty file to its parent document', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./mytheme.sty',
        "! LaTeX Error: Unknown option `darkmode' for package `mytheme'.",
        'l.14 \\ProcessOptions\\relax',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0].file).to.equal('./main.tex')
      expect(result.errors[0].line).to.equal(null)
    })

    it('does not misclassify an unrelated package error mentioning an option', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/foo/foo.sty',
        "! Package foo Error: The option `bar' requires baz to be loaded first.",
        'l.20 \\foo@check',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0].ruleId).to.not.equal(
        'hint_unknown_package_option'
      )
      expect(result.errors[0].line).to.equal(20)
    })

    it('resolves \\usepackage and \\documentclass lines in source while skipping comments and \\\\', function () {
      const source = [
        '\\documentclass[draft]{article}',
        '% \\usepackage[bogus]{geometry}',
        '\\usepackage[',
        '  margin=1in,',
        '  bogus',
        ']{amsmath,geometry}',
        '\\\\usepackage[bogus]{geometry}',
      ].join('\n')

      const line = findPackageOptionLine(
        {
          ruleId: 'hint_unknown_package_option',
          line: null,
          contentDetails: ['bogus', 'geometry'],
        },
        source
      )
      expect(line).to.equal(3)

      const globalSource = [
        '\\documentclass[globalbad]{article}',
        '\\usepackage{geometry}',
      ].join('\n')
      expect(
        findPackageOptionLine(
          {
            ruleId: 'hint_unknown_package_option',
            line: null,
            contentDetails: ['globalbad', 'geometry'],
          },
          globalSource
        )
      ).to.equal(1)

      expect(
        findPackageOptionLine(
          {
            ruleId: 'hint_unknown_class_option',
            line: null,
            contentDetails: ['globalbad', 'article'],
          },
          globalSource
        )
      ).to.equal(1)
    })

    it('redirects thousands of unknown option errors without stalling', function () {
      const log =
        '(/compile/main.tex\n' +
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/foo/foo.sty\n' +
        Array.from(
          { length: 3000 },
          (_, i) =>
            `! LaTeX Error: Unknown option \`opt${i}' for package \`foo'.\n\nl.${i + 1} \\usepackage[opt${i}]{foo}\n\n`
        ).join('') +
        '))\n'
      const start = performance.now()
      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
      const elapsed = performance.now() - start

      expect(result.errors).to.have.length(3000)
      expect(result.errors[0].file).to.equal('/compile/main.tex')
      expect(result.errors[2999].file).to.equal('/compile/main.tex')
      expect(elapsed).to.be.below(2000)
    })
  })

  describe('Recursive \\input errors (#35)', function () {
    it('explains when a file includes itself', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./main.tex',
        '(./main.tex',
        '! TeX capacity exceeded, sorry [text input levels=15].',
        '\\openin ...',
        'l.3 \\input{main}',
        ')',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0]).to.include({
        file: './main.tex',
        line: 3,
        ruleId: 'hint_recursive_input',
        message: 'File includes itself: main.tex',
      })
      expect(HumanReadableLogsHints.hint_recursive_input).to.exist
    })

    it('shows the cycle when two files include each other', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '(./a.tex',
        '(./b.tex',
        '(./a.tex',
        '(./b.tex',
        '! TeX capacity exceeded, sorry [text input levels=15].',
        'l.1 \\input{a}',
        ')',
        ')',
        ')',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[0]).to.include({
        file: './b.tex',
        line: 1,
        ruleId: 'hint_recursive_input',
        message: 'Files include each other in a loop: b.tex -> a.tex -> b.tex',
      })
    })

    it('shows the cycle after a box with brackets, an image and a Lua error', function () {
      const log = [
        'This is LuaHBTeX',
        '(./main.tex',
        '(./a.tex[\\directlua]:1: no (value',
        'stack traceback:',
        '\t[\\directlua]:1: in main chunk.',
        "l.1 \\directlua{error('no (value')}",
        '            ',
        'The lua interpreter ran into a problem, so the',
        'remainder of this lua chunk will be ignored.',
        '',
        'Overfull \\hbox (466.1pt too wide) in paragraph at lines 3--4',
        '\\OT1/cmr/m/n/10 )))) (./c.tex a',
        ' []',
        '',
        'File: fig a).pdf Graphic file (type pdf)',
        '<use fig a).pdf>',
        '(./b (1).tex',
        '(./a.tex',
        '! TeX capacity exceeded, sorry [text input levels=15].',
        'l.1 \\input{b}',
        ')',
        ')',
        ')',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors[1]).to.include({
        file: './a.tex',
        ruleId: 'hint_recursive_input',
        message:
          'Files include each other in a loop: a.tex -> b (1).tex -> a.tex',
      })
    })
  })

  describe('Beamer runaway and file-ended errors', function () {
    const renderHint = (ruleId?: string) =>
      ruleId && HumanReadableLogsHints[ruleId]
        ? renderToStaticMarkup(
            HumanReadableLogsHints[ruleId].formattedContent() as any
          )
        : ''

    it('explains a missing \\end{frame} reported as a runaway argument', function () {
      for (const macro of ['\\frame', '\\beamer@collect@@body']) {
        const log = [
          'This is pdfTeX',
          '(./main.tex',
          'Runaway argument?',
          '{Slide text \\end {document}',
          `! File ended while scanning use of ${macro}.`,
          '<inserted text>',
          '                \\par',
          '<*> main.tex',
          '',
          '! Emergency stop.',
          '<*> main.tex',
          '*** (job aborted, no legal \\end found)',
          ')',
        ].join('\n')

        const [error] = HumanReadableLogs.parse(log, {
          ignoreDuplicates: true,
        }).errors

        expect(error.ruleId, macro).to.equal('hint_missing_end_frame')
        expect(error.message, macro).to.include('\\end{frame}')
        expect(renderHint(error.ruleId), macro).to.include('[fragile]')
      }
    })

    it('explains verbatim inside a Beamer frame without [fragile]', function () {
      for (const macro of ['\\@xverbatim', '\\@sxverbatim']) {
        const log = [
          'This is pdfTeX',
          '(./main.tex',
          'Runaway argument?',
          ' \\end {verbatim} \\end {frame}',
          `! File ended while scanning use of ${macro}.`,
          '<inserted text>',
          '                \\par',
          '<*> main.tex',
          ')',
        ].join('\n')

        const [error] = HumanReadableLogs.parse(log, {
          ignoreDuplicates: true,
        }).errors

        expect(error.ruleId, macro).to.equal('hint_verbatim_runaway')
        expect(error.message, macro).to.include('[fragile]')
        expect(renderHint(error.ruleId), macro).to.include('[fragile]')
      }
    })

    it('gives a hint for standalone file-ended errors and leaves \\framerate alone', function () {
      const log = [
        'This is pdfTeX',
        '(./main.tex',
        '! File ended while scanning use of \\framerate.',
        ')',
      ].join('\n')

      const [error] = HumanReadableLogs.parse(log, {
        ignoreDuplicates: true,
      }).errors

      expect(error.ruleId).to.equal('hint_file_ended_while_scanning')
      expect(renderHint(error.ruleId)).to.include('end of the file')
    })

    it('does not show the Beamer \\end{frame} hint for \\frame in a non-Beamer document', function () {
      const log = [
        'This is pdfTeX',
        '(/usr/share/texlive/texmf-dist/tex/latex/base/article.cls',
        'Document Class: article 2023/05/17 v1.4n Standard LaTeX document class',
        ')',
        '(./main.tex',
        'Runaway argument?',
        '{hello \\end {document}',
        '! File ended while scanning use of \\frame.',
        ')',
      ].join('\n')

      const [error] = HumanReadableLogs.parse(log, {
        ignoreDuplicates: true,
      }).errors

      expect(error.ruleId).to.equal('hint_runaway')
      expect(error.message).to.equal('Runaway argument?')
    })
  })
})
