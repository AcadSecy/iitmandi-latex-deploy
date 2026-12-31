import { expect } from 'chai'
import HumanReadableLogs from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogs'
import HumanReadableLogsHints from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogsHints'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { some } from 'lodash'
import { renderToStaticMarkup } from 'react-dom/server'

const fixturePath = '../../helpers/fixtures/logs/'

async function parse(fixtureName) {
  const filePath = join(__dirname, fixturePath, fixtureName)
  const data = await readFile(filePath, 'utf-8', 'r')
  return HumanReadableLogs.parse(data)
}

describe('HumanReadableLogs', function () {
  describe('Missing image', function () {
    before(async function () {
      this.result = await parse('missing-image-xelatex.log')
    })

    it('lists the missing file with its line first', function () {
      expect(this.result.errors[0]).to.include({
        level: 'error',
        line: 6,
        file: './main.tex',
        ruleId: 'hint_file_not_found',
        message:
          "File `assets/deliberately-missing.png' not found on input line 6.",
      })
    })

    it('drops the errors that follow from the missing file', function () {
      expect(this.result.errors).to.have.length(1)
      expect(this.result.warnings).to.have.length(0)
    })
  })

  describe('Letters pdfLaTeX cannot print', function () {
    const unicodeError = (char, code, line) => ({
      line,
      file: './main.tex',
      level: 'error',
      message: `LaTeX Error: Unicode character ${char} (U+${code})`,
      content: '',
      raw: '',
    })

    it('groups them by line and leaves other errors alone', function () {
      const errors = [
        unicodeError('ह', '0939', 8),
        unicodeError('न', '0928', 8),
        unicodeError('द', '0926', 8),
        unicodeError('म', '092E', 8),
        unicodeError('ह', '0939', 8),
        unicodeError('क', '0915', 9),
        {
          ...unicodeError('', '', 11),
          message: "LaTeX Error: File `missing-figure' not found.",
        },
      ]
      const result = HumanReadableLogs.parse(
        {
          errors,
          warnings: [],
          typesetting: [],
          all: errors,
          files: [],
        },
        {}
      )

      expect(result.errors.map(error => error.message)).to.deep.equal([
        'LaTeX Error: Unicode characters ह, न, द and 1 more are not set up for use with LaTeX',
        'LaTeX Error: Unicode character क (U+0915)',
        "LaTeX Error: File `missing-figure' not found.",
      ])
      expect(result.errors[0].ruleId).to.equal('hint_unicode_character')
    })

    it('gives the XeLaTeX/LuaLaTeX hint when a rupee sign or math symbol shares a line with Hindi', function () {
      const errors = [
        unicodeError('₹', '20B9', 7),
        unicodeError('न', '0928', 7),
        unicodeError('α', '03B1', 8),
        unicodeError('ह', '0939', 8),
        unicodeError('₹', '20B9', 9),
      ]
      const result = HumanReadableLogs.parse(
        {
          errors,
          warnings: [],
          typesetting: [],
          all: errors,
          files: [],
        },
        {}
      )

      expect(result.errors.map(error => error.ruleId)).to.deep.equal([
        'hint_unicode_character',
        'hint_unicode_character',
        'hint_rupee_sign',
      ])
    })
  })

  // The compile-failure-* logs are real TeX Live 2026 logs, compiled with the
  // latexmk arguments CLSI uses.
  describe('Missing image after an unrelated error (XeLaTeX)', function () {
    before(async function () {
      this.result = await parse('compile-failure-png-unrelated-xelatex.log')
    })

    it('keeps the earlier unrelated error first and in place', function () {
      expect(
        this.result.errors.map(error => [error.line, error.message])
      ).to.deep.equal([
        [4, 'Undefined control sequence.'],
        [6, "File `assets/missing.png' not found on input line 6."],
      ])
    })
  })

  describe('Missing included PDF (XeLaTeX)', function () {
    it('lists the missing file with its line as the only error', async function () {
      const result = await parse('compile-failure-pdf-missing-xelatex.log')
      expect(result.errors).to.have.length(1)
      expect(result.errors[0]).to.include({
        line: 6,
        ruleId: 'hint_file_not_found',
        message: "File `assets/missing.pdf' not found on input line 6.",
      })
    })
  })

  describe('Missing included PDF (pdfLaTeX)', function () {
    it('keeps the error pdfLaTeX already reports first', async function () {
      const result = await parse('compile-failure-pdf-missing-pdf.log')
      expect(result.errors).to.have.length(1)
      expect(result.errors[0]).to.include({
        line: 6,
        ruleId: 'hint_file_not_found',
        message:
          "Package pdftex.def Error: File `assets/missing.pdf' not found: using draft setting.",
      })
    })
  })

  describe('Corrupt included PDF', function () {
    it('keeps the errors XeLaTeX reports for the unreadable file', async function () {
      const result = await parse('compile-failure-pdf-corrupt-xelatex.log')
      expect(
        result.errors.map(error => [error.line, error.message])
      ).to.deep.equal([
        [6, 'The picture assets/bad.pdf cannot be read'],
        [6, 'The picture assets/bad.pdf cannot be read'],
      ])
    })

    it('names the file in the fatal pdfLaTeX error', async function () {
      const result = await parse('compile-failure-pdf-corrupt-pdf.log')
      expect(result.errors.map(error => error.message)).to.deep.equal([
        'The picture ./assets/bad.pdf cannot be read',
      ])
    })

    it('names the file in the fatal LuaLaTeX error', async function () {
      const result = await parse('compile-failure-pdf-corrupt-lualatex.log')
      expect(result.errors.map(error => error.message)).to.deep.equal([
        'The picture assets/bad.pdf cannot be read',
      ])
    })
  })

  describe('Undefined commands', function () {
    before(async function () {
      this.errors = (await parse('undefined-control-sequence.log')).errors
    })

    describe('For unknown commands', function () {
      it('Identifies command at beginning of line', function () {
        expect(
          some(this.errors, {
            line: 3,
            level: 'error',
            message: 'Undefined control sequence.',
          })
        ).to.be.true
      })
      it('Identifies command at end of line', function () {
        expect(
          some(this.errors, {
            line: 4,
            level: 'error',
            message: 'Undefined control sequence.',
          })
        ).to.be.true
      })
      it('Identifies command inside argument', function () {
        expect(
          some(this.errors, {
            line: 5,
            level: 'error',
            message: 'Undefined control sequence.',
          })
        ).to.be.true
      })
    })

    describe('For known commands', function () {
      it('Identifies command at beginning of line', function () {
        expect(
          some(this.errors, {
            line: 6,
            level: 'error',
            message: 'Is \\usepackage{url} missing?',
          })
        ).to.be.true
      })
      it('Identifies command at end of line', function () {
        expect(
          some(this.errors, {
            line: 7,
            level: 'error',
            message: 'Is \\usepackage{amsmath} missing?',
          })
        ).to.be.true
      })
      it('Identifies command inside argument', function () {
        expect(
          some(this.errors, {
            line: 8,
            level: 'error',
            message: 'Is \\usepackage{array} missing?',
          })
        ).to.be.true
      })
    })
  })

  describe('Missing characters', function () {
    it('Gives each grouped missing character warning its hint', async function () {
      const { warnings } = await parse('missing-character.log')
      expect(warnings.map(w => w.ruleId)).to.deep.equal([
        'hint_missing_character_there_is_no_in_font',
        'hint_missing_character_there_is_no_in_font',
        'hint_missing_character_there_is_no_in_font',
      ])
    })

    it('Says how to print Latin words in Urdu text, and leaves Hindi alone', async function () {
      // LuaLaTeX log of a document with Latin words in an Urdu and in a Hindi
      // paragraph, without \\babelprovide[import,onchar=ids fonts]{english}
      const { warnings } = await parse('latin-in-urdu-and-hindi.log')
      expect(
        warnings.map(w => [w.message.match(/name:([^:]+)/)[1], w.ruleId])
      ).to.deep.equal([
        ['Noto Nastaliq Urdu', 'hint_missing_latin_in_arabic_or_urdu'],
        ['Noto Sans Devanagari', 'hint_missing_character_there_is_no_in_font'],
      ])
      expect(
        renderToStaticMarkup(
          HumanReadableLogsHints.hint_missing_latin_in_arabic_or_urdu.formattedContent()
        )
      ).to.include('\\babelprovide[import,onchar=ids fonts]{english}')
    })

    it('Gives that hint only where the line helps', function () {
      const ruleId = (char, font) =>
        HumanReadableLogs.parse(
          `This is LuaHBTeX\nMissing character: There is no ${char} in font ${font}!\n`
        ).warnings[0].ruleId
      const font = (name, features) => `"name:${name}:mode=harf;${features}"`
      const naskh = font(
        'Noto Naskh Arabic',
        'script=arab;language=ARA;+tlig;family=rm;'
      )
      const hint = 'hint_missing_latin_in_arabic_or_urdu'
      const general = 'hint_missing_character_there_is_no_in_font'

      expect(ruleId('L (U+004C)', naskh)).to.equal(hint)
      expect(ruleId('“ (U+201C), T (U+0054)', naskh)).to.equal(hint)
      // Hindi letters in the Arabic font
      expect(ruleId('ह (U+0939)', naskh)).to.equal(general)
      // the line is there, but the Arabic font is used for English too
      expect(
        ruleId(
          'L (U+004C)',
          font('Noto Naskh Arabic', 'script=latn;language=ENG;+tlig;family=rm;')
        )
      ).to.equal(general)
      // a font that the document chose without babel
      expect(
        ruleId(
          'L (U+004C)',
          font('Noto Nastaliq Urdu', 'script=arab;language=dflt;')
        )
      ).to.equal(general)
    })

    it('Explains the grouped missing character warning', function () {
      expect(HumanReadableLogsHints.hint_missing_character_there_is_no_in_font)
        .to.exist
    })
  })

  describe('Runaway argument', function () {
    it('Explains the runaway argument error', function () {
      expect(HumanReadableLogsHints.hint_runaway).to.exist
    })
  })

  describe('Missing file warning promotion', function () {
    it('Promotes only the first matching warning per line and preserves error order', function () {
      const log = [
        '(/compile/main.tex',
        "LaTeX Warning: File `a.png' not found on input line 5.",
        '',
        "LaTeX Warning: File `b.png' not found on input line 5.",
        '',
        "! Unable to load picture or PDF file 'a.png'.",
        'l.5 \\includegraphics{a.png}',
        '',
        "! Unable to load picture or PDF file 'a.png'.",
        'l.5 \\includegraphics{a.png}',
        '',
        '! Undefined control sequence.',
        'l.6 \\bad',
        '',
        ')',
      ].join('\n')
      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: false })
      expect(result.errors.map(e => e.message)).to.deep.equal([
        "File `a.png' not found on input line 5.",
        'Undefined control sequence.',
      ])
      expect(result.warnings.map(w => w.message)).to.deep.equal([
        "File `b.png' not found on input line 5.",
      ])
    })

    it('Promotes thousands of missing-file warnings without stalling', function () {
      const chunks = ['(/compile/main.tex\n']
      for (let i = 0; i < 4000; i++) {
        chunks.push(
          `LaTeX Warning: File \`figs/missing${i}.png' not found on input line ${i + 1}.\n\n`,
          `! Unable to load picture or PDF file 'figs/missing${i}.png'.\nl.${i + 1} \\includegraphics{figs/missing${i}.png}\n\n`
        )
      }
      chunks.push(')\n')
      const start = performance.now()
      const result = HumanReadableLogs.parse(chunks.join(''), {
        ignoreDuplicates: false,
      })
      const elapsed = performance.now() - start

      expect(result.errors).to.have.length(4000)
      expect(result.warnings).to.have.length(0)
      expect(elapsed).to.be.below(1000)
    })
  })

  describe('Interruption after Stop or time limit', function () {
    it('says where LaTeX was when it was stopped, not as an error', function () {
      const log = [
        'This is pdfTeX, Version 3.141592653-2.6-1.40.29 (TeX Live 2026)',
        '(./main.tex',
        '! Undefined control sequence.',
        'l.4 \\badbefore',
        '',
        '! Interruption.',
        '<to be read again>',
        '                   \\advance',
        'l.12 \\spin=0 \\loop\\advance\\spin by 1',
        '',
        './main.tex:18: Interruption.',
        'l.18 \\repeat',
        '',
        '! Undefined control sequence.',
        'l.22 \\badafter',
        '',
        'LaTeX Warning: Interruption is mentioned in a warning.',
        ')',
      ].join('\n')

      const result = HumanReadableLogs.parse(log, { ignoreDuplicates: true })

      expect(result.errors.map(e => [e.line, e.message])).to.deep.equal([
        [4, 'Undefined control sequence.'],
        [22, 'Undefined control sequence.'],
      ])
      expect(
        result.all.filter(e => e.level === 'error').map(e => e.line)
      ).to.deep.equal([4, 22])
      expect(result.warnings).to.have.length(1)
      expect(
        result.typesetting.map(({ line, message }) => [Number(line), message])
      ).to.deep.equal([
        [12, 'LaTeX was here when it was stopped.'],
        [18, 'LaTeX was here when it was stopped.'],
      ])
    })
  })
})
