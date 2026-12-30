import { expect } from 'chai'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import LatexLogParser, {
  findPictureLine,
  findRunawayArgumentLine,
} from '../../../../frontend/js/ide/log-parser/latex-log-parser'
import BibLogParser from '../../../../frontend/js/ide/log-parser/bib-log-parser'
import HumanReadableLogs from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogs'
import HumanReadableLogsHints from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogsHints'
import {
  findIncludeLine,
  findPackageOrClassLine,
} from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogsEnhancements'
import { findClosestPackageOrClass } from '../../../../frontend/js/ide/human-readable-logs/HumanReadableLogsPackageSuggestions'

const PDFTEX_HEADER = [
  'This is pdfTeX, Version 3.141592653-2.6-1.40.29 (TeX Live 2026)',
  '(./main.tex',
  '(/usr/local/texlive/2026/texmf-dist/tex/latex/base/article.cls)',
].join('\n')

const XETEX_HEADER = [
  'This is XeTeX, Version 3.141592653-2.6-0.999998 (TeX Live 2026)',
  '(./main.tex',
  '(/usr/local/texlive/2026/texmf-dist/tex/latex/base/article.cls)',
].join('\n')

function renderHint(ruleId: string | undefined, details?: string[]): string {
  if (!ruleId || !HumanReadableLogsHints[ruleId]) return ''
  const content = HumanReadableLogsHints[ruleId].formattedContent(details)
  return renderToStaticMarkup(createElement(Fragment, null, content))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

describe('Student log parsing and hints', function () {
  it('does not read l.<digits> inside filenames as the error line number', function () {
    const log = [
      PDFTEX_HEADER,
      "! Package pdftex.def Error: File `plots/model.2.png' not found: using draft setting.",
      '',
      'l.14 \\includegraphics{plots/model.2.png}',
      '',
      "! LaTeX Error: File `chapters/tbl.1.tex' not found.",
      '',
      'Enter file name: ',
      '! Emergency stop.',
      '<read *> ',
      '         ',
      '<*> main.tex',
      '*** (cannot \\read from terminal in nonstop modes)',
      ')',
    ].join('\n')

    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.file, e.line])).to.deep.equal([
      ['./main.tex', 14],
      ['./main.tex', null],
    ])
  })

  it('keeps an error without l.NN from swallowing the next error', function () {
    const log = [
      XETEX_HEADER,
      '',
      '! Package fontspec Error: ',
      '(fontspec)                The font "MyFont.12" cannot be found.',
      '',
      'For immediate help type H <return>.',
      ' ...',
      '',
      '! Undefined control sequence.',
      'l.20 \\oops',
      '          ',
      ')',
    ].join('\n')

    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.file, e.line, e.message])).to.deep.equal([
      [
        './main.tex',
        null,
        'Package fontspec Error: The font "MyFont.12" cannot be found.',
      ],
      ['./main.tex', 20, 'Undefined control sequence.'],
    ])
  })

  it('keeps a LaTeX Font Warning that immediately follows an error block', function () {
    const log = [
      PDFTEX_HEADER,
      '! LaTeX Error: \\caption outside float.',
      '',
      'l.12 \\caption',
      '             {A table caption}',
      '',
      "LaTeX Font Warning: Font shape `T1/cmr/m/scit' undefined",
      "(Font)              using `T1/cmr/m/it' instead on input line 15.",
      '',
      ')',
    ].join('\n')

    const { errors, warnings } = new LatexLogParser(log).parse()
    expect(errors.map(e => e.line)).to.deep.equal([12])
    expect(warnings.map(w => [w.line, w.message])).to.deep.equal([
      [
        15,
        "Font shape `T1/cmr/m/scit' undefined using `T1/cmr/m/it' instead on input line 15.",
      ],
    ])
  })

  it('parses file-line-error lines with bare filenames', function () {
    const log = [
      PDFTEX_HEADER,
      'main.tex:15: Undefined control sequence.',
      'l.15 \\badcmd',
      '            ',
      '(./chapters/intro.tex',
      './chapters/intro.tex:9: Missing $ inserted.',
      'l.9 x_',
      '      1',
      ')',
      ')',
    ].join('\n')

    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.file, e.line, e.message])).to.deep.equal([
      ['main.tex', '15', 'Undefined control sequence.'],
      ['./chapters/intro.tex', '9', 'Missing $ inserted.'],
    ])
  })

  it('keeps the full option list and line for multi-line LaTeX warnings', function () {
    const log = [
      XETEX_HEADER,
      '',
      'LaTeX Warning: Unused global option(s):',
      '    [13pt].',
      '',
      "LaTeX Font Warning: Font shape `TU/NotoSansDevanagari(0)/b/n' undefined",
      "(Font)              using `TU/NotoSansDevanagari(0)/m/n' instead on input line 14.",
      '',
      ')',
    ].join('\n')

    const { warnings } = new LatexLogParser(log).parse()
    expect(warnings.map(w => [w.line, w.message])).to.deep.equal([
      [null, 'Unused global option(s): [13pt].'],
      [
        14,
        "Font shape `TU/NotoSansDevanagari(0)/b/n' undefined using `TU/NotoSansDevanagari(0)/m/n' instead on input line 14.",
      ],
    ])
  })

  it('keeps batchmode missing package error linked to its l.NN line after Emergency stop', function () {
    const log = [
      PDFTEX_HEADER,
      '',
      "! LaTeX Error: File `myfakepkg.sty' not found.",
      '',
      'Type X to quit or <RETURN> to proceed,',
      'or enter new name. (Default extension: sty)',
      '',
      'Enter file name: ',
      '! Emergency stop.',
      '<read *> ',
      '         ',
      'l.4 \\usepackage{myfakepkg}',
      '                          ^^M',
      '*** (cannot \\read from terminal in nonstop modes)',
      '',
      '!  ==> Fatal error occurred, no output PDF file produced!',
    ].join('\n')

    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.file, e.line, e.message])).to.deep.equal([
      ['./main.tex', 4, "LaTeX Error: File `myfakepkg.sty' not found."],
    ])
  })

  it('separates a BibTeX BST error from a following database error', function () {
    const log = [
      'This is BibTeX, Version 0.99d (TeX Live 2026)',
      'The style file: plain.bst',
      'Database file #1: refs.bib',
      'Too many commas in name 1 of "A, B, C, D" for entry smith2020',
      'while executing---line 1090 of file plain.bst',
      'Illegal end of database file---line 88 of file refs.bib',
      ' : ',
      ' : ',
      "I'm skipping whatever remains of this entry",
      '(There were 2 error messages)',
    ].join('\n')

    const { errors } = new BibLogParser(log, {}).parse()
    expect(errors.map(e => [e.file, e.line, e.message])).to.deep.equal([
      [
        'plain.bst',
        '1090',
        'Too many commas in name 1 of "A, B, C, D" for entry smith2020',
      ],
      ['refs.bib', '88', 'Illegal end of database file\n : \n : '],
    ])
  })

  it('reports Biber FATAL errors instead of dropping them', function () {
    const log = [
      '[0] Config.pm:329> INFO - This is Biber 2.22',
      "[45] Utils.pm:479> FATAL - Cannot find control file 'output.bcf'! - Did latex run successfully on your .tex file before you ran biber?",
    ].join('\n')

    const { errors } = new BibLogParser(log, {}).parse()
    expect(errors).to.have.length(1)
    expect(errors[0].level).to.equal('error')
    expect(errors[0].message).to.include(
      "Cannot find control file 'output.bcf'!"
    )
  })

  it('gives a brace hint instead of a math $ hint for Missing { and Missing }', function () {
    const log = [
      PDFTEX_HEADER,
      '! Missing { inserted.',
      'l.6 $x^$',
      '! Missing } inserted.',
      'l.7 $\\frac{1}{2$',
      '! Missing $ inserted.',
      'l.8 file_name.txt',
      ')',
    ].join('\n')

    const { errors } = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
    expect(errors.map(e => e.ruleId)).to.deep.equal([
      'hint_missing_brace_inserted',
      'hint_missing_brace_inserted',
      'hint_missing_inserted',
    ])
    expect(renderHint(errors[0].ruleId)).to.include('brace')
    expect(renderHint(errors[0].ruleId)).not.to.include('$...$')
    expect(renderHint(errors[1].ruleId)).to.include('brace')
    expect(renderHint(errors[1].ruleId)).not.to.include('$...$')
    expect(renderHint(errors[2].ruleId)).to.include('math mode')
  })

  it('assigns hints to common LaTeX student errors', function () {
    const log = [
      PDFTEX_HEADER,
      '! LaTeX Error: Missing \\begin{document}.',
      'l.3 Hello world',
      '! LaTeX Error: \\begin{itemize} on input line 10 ended by \\end{enumerate}.',
      'l.14 \\end{enumerate}',
      "! Too many }'s.",
      'l.16 Hello}',
      '! Argument of \\textbf  has an extra }.',
      'l.18 \\textbf{hi}}',
      '! Extra }, or forgotten $.',
      'l.20 file_name}',
      '! LaTeX Error: Option clash for package graphicx.',
      'l.22 \\usepackage[draft]{graphicx}',
      '! Missing number, treated as zero.',
      'l.24 \\\\[a]',
      '! LaTeX Error: Command \\myvec already defined.',
      'l.26 \\newcommand{\\myvec}[1]{\\mathbf{#1}}',
      '! LaTeX Error: \\caption outside float.',
      'l.28 \\caption{Title}',
      ')',
    ].join('\n')

    const { errors } = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
    expect(errors.map(e => e.ruleId)).to.deep.equal([
      'hint_missing_begin_document',
      'hint_begin_env_on_input_line_x_ended_by_end_x',
      'hint_too_many_closing_braces',
      'hint_argument_of_has_an_extra',
      'hint_extra_or_forgotten',
      'hint_option_clash_for_package',
      'hint_missing_number_treated_as_zero',
      'hint_command_already_defined',
      'hint_caption_outside_float',
    ])
    for (const error of errors) {
      expect(renderHint(error.ruleId), error.message).to.not.equal('')
    }
    expect(renderHint('hint_missing_begin_document')).to.include('before')
  })

  it('handles bare file-line-error filenames in runaway arguments, boxes, and emergency stops', function () {
    const runawayLog = [
      PDFTEX_HEADER,
      'Runaway argument?',
      '{hello \\par ',
      'main.tex:14: Paragraph ended before \\textbf  was complete.',
      '<to be read again>',
      '                   \\par',
      '',
      ')',
    ].join('\n')
    expect(
      new LatexLogParser(runawayLog).parse().errors.map(e => [e.file, e.line])
    ).to.deep.equal([['main.tex', 14]])

    const eofEntry = {
      line: null,
      raw: 'Runaway argument?\n{bold text \\end {document} \nmain.tex:6: File ended while scanning use of \\textbf .',
      content:
        '{bold text \\end {document} \nmain.tex:6: File ended while scanning use of \\textbf .',
    }
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{bold text',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(eofEntry, source)).to.equal(3)

    const boxAndStopLog = [
      PDFTEX_HEADER,
      'Overfull \\hbox (5.0pt too wide) in paragraph at lines 3--4',
      '\\OT1/cmr/m/n/10 abc',
      'main.tex:8: Undefined control sequence.',
      'l.8 \\badcmd',
      '',
      '! Emergency stop.',
      '<*> main.tex',
      '*** (job aborted, file error in nonstop mode)',
      ')',
    ].join('\n')
    const parsed = HumanReadableLogs.parse(boxAndStopLog, {
      ignoreDuplicates: true,
    })
    expect(parsed.errors.map(e => [e.file, e.line, e.message])).to.deep.equal([
      ['main.tex', '8', 'Undefined control sequence.'],
      ['./main.tex', '8', 'Emergency stop: Undefined control sequence.'],
    ])
  })

  it('does not swallow an indented child file after Unused global option(s)', function () {
    const log = [
      PDFTEX_HEADER,
      'LaTeX Warning: Unused global option(s):',
      '    [13pt].',
      '    (./child.tex',
      '! Undefined control sequence.',
      'l.2 \\oops',
      ')',
      ')',
    ].join('\n')

    const { warnings, errors } = new LatexLogParser(log).parse()
    expect(warnings.map(w => w.message)).to.deep.equal([
      'Unused global option(s): [13pt].',
    ])
    expect(errors.map(e => [e.file, e.line])).to.deep.equal([
      ['./child.tex', 2],
    ])
  })

  it('does not treat a quoted BibTeX entry line as a BST error', function () {
    const log = [
      'This is BibTeX, Version 0.99d (TeX Live 2026)',
      "I was expecting a `,' or a `}'---line 5 of file refs.bib",
      ' : title = {x',
      'while executing---line 99 of file plain.bst',
      ' : }',
      "I'm skipping whatever remains of this entry",
    ].join('\n')

    const { errors } = new BibLogParser(log, {}).parse()
    expect(errors.map(e => [e.file, e.line])).to.deep.equal([['refs.bib', '5']])
  })

  it('handles empty, CRLF, Hindi, and 1 MiB logs quickly', function () {
    expect(
      HumanReadableLogs.parse('', { ignoreDuplicates: true }).all
    ).to.deep.equal([])

    const hindiLog = [
      'This is XeTeX, Version 3.141592653-2.6-0.999998 (TeX Live 2026)',
      'मुख्य.tex:15: Undefined control sequence.',
      'l.15 \\गलत',
      'LaTeX Warning: Unused global option(s):',
      '    [हिन्दी].',
    ].join('\r\n')
    const hindi = HumanReadableLogs.parse(hindiLog, { ignoreDuplicates: true })
    expect(hindi.errors.map(e => [e.file, e.line])).to.deep.equal([
      ['मुख्य.tex', '15'],
    ])
    expect(hindi.warnings.map(w => w.message)).to.deep.equal([
      'Unused global option(s): [हिन्दी].',
    ])

    const start = Date.now()
    HumanReadableLogs.parse(
      'This is pdfTeX\n(./main.tex\n' +
        '! Missing { inserted.\nl.10 $x^$\nLaTeX Font Warning: x\n(Font) y on input line 5.\n\n'.repeat(
          15000
        ) +
        ')\n',
      { ignoreDuplicates: true }
    )
    expect(Date.now() - start).to.be.below(1000)
  })

  describe('hints for what students meet often', function () {
    const parsed = (line: string) =>
      HumanReadableLogs.parse(`${PDFTEX_HEADER}\n! ${line}\n\nl.4 x\n\n)\n`, {
        ignoreDuplicates: true,
      }).errors[0]

    it('tells Greek letters and signs apart from other scripts', function () {
      const ruleId = (char: string, code: string) =>
        parsed(
          `LaTeX Error: Unicode character ${char} (U+${code})\n               not set up for use with LaTeX.`
        ).ruleId
      expect(ruleId('α', '03B1')).to.equal('hint_unicode_math_symbol')
      expect(ruleId('≤', '2264')).to.equal('hint_unicode_math_symbol')
      expect(ruleId('→', '2192')).to.equal('hint_unicode_math_symbol')
      expect(ruleId('₹', '20B9')).to.equal('hint_rupee_sign')
      expect(ruleId('ह', '0939')).to.equal('hint_unicode_character')
      expect(renderHint('hint_rupee_sign')).to.include('\\usepackage{tfrupee}')
    })

    it('does not ask for another font where nothing is printed', function () {
      const { warnings } = HumanReadableLogs.parse(
        `${PDFTEX_HEADER}\nMissing character: There is no ; in font nullfont!\n)\n`,
        { ignoreDuplicates: true }
      )
      expect(warnings.map(w => w.ruleId)).to.deep.equal([
        'hint_text_where_nothing_is_printed',
      ])
      expect(renderHint(warnings[0].ruleId)).to.include('tikzpicture')
    })

    it('explains why LaTeX ran out of room', function () {
      const ruleId = (what: string) =>
        parsed(`TeX capacity exceeded, sorry [${what}].`).ruleId
      expect(ruleId('input stack size=10000')).to.equal(
        'hint_command_calls_itself'
      )
      expect(ruleId('parameter stack size=20000')).to.equal(
        'hint_command_calls_itself'
      )
      expect(ruleId('main memory size=5000000')).to.equal(
        'hint_out_of_main_memory'
      )
    })

    it('names the programs that the compile server does not have', function () {
      expect(
        parsed('Package svg Error: Inkscape version not detected.').ruleId
      ).to.equal('hint_inkscape_not_installed')
      expect(
        parsed("Package svg Error: File `f_svg-tex.pdf' is missing.").ruleId
      ).to.equal('hint_inkscape_not_installed')
      expect(
        parsed(
          "Package pgfplots Error: Sorry, the gnuplot-result file 'output.pgf-plot.table' could not be found."
        ).ruleId
      ).to.equal('hint_gnuplot_not_installed')
    })
  })
  it('says which picture cannot be read, in which line, and what to do', function () {
    const source = [
      '\\documentclass{article}',
      '% \\includegraphics{fig/photo}',
      '\\begin{document}',
      '\\includegraphics[width=5cm]{fig/photo}',
      '\\includegraphics{other.png}',
      '\\end{document}',
    ].join('\n')
    const messages = [
      '!pdfTeX error: pdflatex (file ./fig/photo.jpg): reading JPEG image failed (no JPEG header found)',
      '!pdfTeX error: pdflatex (file ./fig/photo.jpg): reading image file failed',
      '!pdfTeX error: pdflatex (file ./fig/photo.png): libpng: internal error',
      '!pdfTeX error: pdflatex (file ./fig/photo.pdf): xpdf: reading PDF image failed',
      '! error:  (file fig/photo.jpg) (readjpg): no header found',
      '! error:  (file fig/photo.pdf) (pdf inclusion): reading image failed',
    ]
    for (const message of messages) {
      const log = [
        PDFTEX_HEADER,
        message,
        ' ==> Fatal error occurred, no output PDF file produced!',
      ].join('\n')
      const [error] = HumanReadableLogs.parse(log, {
        ignoreDuplicates: true,
      }).errors
      expect(error.message, message).to.match(
        /^The picture (\.\/)?fig\/photo\.\w+ cannot be read$/
      )
      expect(renderHint(error.ruleId), message).to.include('save it again')
      expect(findPictureLine(error, source), message).to.equal(4)
      expect(findPictureLine(error, source + '\n' + source), message).to.equal(
        null
      )
    }
    const xetex = HumanReadableLogs.parse(
      [
        XETEX_HEADER,
        "! Unable to load picture or PDF file 'fig/photo.jpg'.",
        '<to be read again> ',
        '                   }',
        'l.4 \\includegraphics[width=5cm]{fig/photo}',
        '',
      ].join('\n'),
      { ignoreDuplicates: true }
    ).errors
    expect(xetex.map(e => [e.line, e.message])).to.deep.equal([
      [4, 'The picture fig/photo.jpg cannot be read'],
    ])
    // the same start, but nothing to do with a picture
    expect(
      HumanReadableLogs.parse(
        [
          PDFTEX_HEADER,
          '!pdfTeX error: pdflatex (file ecrm1000): Font ecrm1000 at 600 not found',
        ].join('\n'),
        { ignoreDuplicates: true }
      ).errors[0].ruleId
    ).to.not.equal('hint_picture_can_not_be_read')
  })

  it('gives advice for errors that beginners often make', function () {
    const cases: [string, string][] = [
      [
        'LaTeX Error: Lonely \\item--perhaps a missing list environment.',
        'itemize',
      ],
      [
        "You can't use `macro parameter character #' in horizontal mode.",
        '\\#',
      ],
      [
        'Package amsmath Error: \\bar allowed only in math mode.',
        'dollar signs',
      ],
      ['LaTeX Error: \\verb illegal in argument.', '\\texttt{...}'],
      [
        'Package tikz Error: Giving up on this path. Did you forget a semicolon?.',
        'semicolon',
      ],
      [
        "Package tikz Error: Unknown shape ``triangel.'' Using ``rectangle'' instead.",
        'shapes.geometric',
      ],
      ['LaTeX Error: Command \\mycmd undefined.', '\\newcommand'],
      ["Package xcolor Error: Undefined color `bleu'.", 'dvipsnames'],
      [
        'Package fontspec Error: The font "Times New Romanx" cannot be found; this may be but usually is not a fontspec bug.',
        'TeX Gyre Termes',
      ],
      ['LaTeX Error: Not in outer par mode.', 'captionof'],
      ['LaTeX Error: Too deeply nested.', 'enumitem'],
    ]
    for (const [message, advice] of cases) {
      const { errors } = HumanReadableLogs.parse(
        [PDFTEX_HEADER, `! ${message}`, '', 'l.8 x', ''].join('\n'),
        { ignoreDuplicates: true }
      )
      expect(renderHint(errors[0].ruleId), message).to.include(advice)
    }
  })

  it('reports no missing bibliography style where nobody asked for a bibliography', function () {
    const blg = (lines: string[]) =>
      new BibLogParser(
        [
          'This is BibTeX, Version 0.99d (TeX Live 2026)',
          'The top-level auxiliary file: output.aux',
          ...lines.map(l => `I found no ${l}---while reading file output.aux`),
          '',
        ].join('\n'),
        {}
      ).parse()
    const none = blg([
      '\\citation commands',
      '\\bibdata command',
      '\\bibstyle command',
    ])
    expect([none.errors.length, none.warnings.length]).to.deep.equal([0, 0])
    expect(blg(['\\bibstyle command']).errors).to.have.length(1)
    expect(blg(['\\citation commands']).warnings).to.have.length(1)
  })
  it('gives advice for frequent warnings, and for a picture that this compiler cannot read', function () {
    const cases: [string, string][] = [
      [
        '! LaTeX Error: Cannot determine size of graphic in frog.jpg (no BoundingBox).',
        'pdfLaTeX',
      ],
      [
        "LaTeX Font Warning: Font shape `OT1/cmr/bx/sc' undefined\n(Font)              using `OT1/cmr/bx/n' instead on input line 5.",
        'closest one was used',
      ],
      [
        'LaTeX Font Warning: Some font shapes were not available, defaults substituted.',
        'closest one was used',
      ],
      [
        'LaTeX Font Warning: Size substitutions with differences\n(Font)              up to 2.0pt have occurred.',
        'lmodern',
      ],
      [
        "Package hyperref Warning: Token not allowed in a PDF string (Unicode):\n(hyperref)                removing `math shift' on input line 8.",
        'texorpdfstring',
      ],
    ]
    for (const [message, advice] of cases) {
      const { errors, warnings } = HumanReadableLogs.parse(
        [PDFTEX_HEADER, message, '', 'l.8 x', ''].join('\n'),
        { ignoreDuplicates: true }
      )
      expect(
        renderHint([...errors, ...warnings][0].ruleId),
        message
      ).to.include(advice)
    }
  })

  it('gives advice for frequent BibTeX warnings', function () {
    const { warnings } = new BibLogParser(
      [
        'This is BibTeX, Version 0.99d (TeX Live 2026)',
        'The top-level auxiliary file: output.aux',
        'Warning--empty year in web1',
        'Warning--to sort, need author or key in web1',
        'Warning--entry type for "o1" isn\'t style-file defined',
        '--line 9 of file refs.bib',
        'Warning--I didn\'t find a database entry for "x"',
        '',
      ].join('\n'),
      {}
    ).parse()
    const advice = (text: string) =>
      renderHint(warnings.find(w => w.message.includes(text))?.ruleId)
    expect(advice('empty year')).to.include('no such field')
    expect(advice('to sort')).to.include('no such field')
    expect(advice('entry type')).to.include('@misc')
    expect(advice('database entry')).to.equal('')
  })

  it('gives hints for \\begin{document} ended by \\end{...} and amsmath Extra &', function () {
    const docEnded = HumanReadableLogs.parse(
      [
        PDFTEX_HEADER,
        '! LaTeX Error: \\begin{document} ended by \\end{itemize}.',
        '',
        'l.14 \\end{itemize}',
        '',
        ')',
      ].join('\n'),
      { ignoreDuplicates: true }
    ).errors[0]
    expect(docEnded.ruleId).to.equal(
      'hint_begin_env_on_input_line_x_ended_by_end_x'
    )
    expect(renderHint(docEnded.ruleId)).to.include('\\begin')

    const extraAmp = HumanReadableLogs.parse(
      [
        PDFTEX_HEADER,
        '! Package amsmath Error: Extra & on this line.',
        '',
        'l.18 \\end{split}',
        '',
        ')',
      ].join('\n'),
      { ignoreDuplicates: true }
    ).errors[0]
    expect(extraAmp.ruleId).to.equal('hint_extra_on_this_line')
    expect(renderHint(extraAmp.ruleId)).to.include('&')
  })

  it('finds the picture line when the filename contains parentheses', function () {
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\includegraphics{fig (1).png}',
      '\\includegraphics{plot (a) (b).pdf}',
      '\\end{document}',
    ].join('\n')
    expect(
      findPictureLine(
        {
          line: null,
          raw: '!pdfTeX error: pdflatex (file ./fig (1).png): libpng: internal error',
        },
        source
      )
    ).to.equal(3)
    expect(
      findPictureLine(
        {
          line: null,
          raw: '! error:  (file plot (a) (b).pdf) (pdf inclusion): reading image failed',
        },
        source
      )
    ).to.equal(4)
  })

  it('gives hints for common LaTeX, package, TikZ, pgfplots and font warnings/errors', function () {
    const cases: [string, string, string][] = [
      [
        '! LaTeX Error: Illegal character in array arg.',
        'hint_illegal_character_in_array_arg',
        'column letter',
      ],
      [
        '! LaTeX Error: Bad math environment delimiter.',
        'hint_bad_math_environment_delimiter',
        '\\left',
      ],
      [
        "! Package amsmath Error: Erroneous nesting of equation structures;\n(amsmath)                trying to recover with `aligned'.",
        'hint_erroneous_nesting_of_equation_structures',
        'aligned',
      ],
      [
        '! LaTeX Error: The font size command \\normalsize is not defined:\n               there is probably something wrong with the class file.',
        'hint_normalsize_not_defined',
        '\\documentclass',
      ],
      [
        '! Package cleveref Error: cleveref must be loaded after hyperref!.',
        'hint_cleveref_after_hyperref',
        'after hyperref',
      ],
      [
        '! LaTeX Error: \\include cannot be nested.',
        'hint_include_cannot_be_nested',
        '\\input',
      ],
      [
        '! LaTeX Error: Too many math alphabets used in version normal.',
        'hint_too_many_math_alphabets',
        'maths alphabets',
      ],
      ['! Dimension too large.', 'hint_dimension_too_large', '16384pt'],
      [
        '! LaTeX Error: Counter too large.',
        'hint_counter_too_large',
        '\\arabic',
      ],
      [
        "! Package PGF Math Error: Unknown function `of' (in 'of a').",
        'hint_tikz_positioning_library',
        'positioning',
      ],
      [
        "! Package pgf Error: Unknown arrow tip kind 'Latex'.",
        'hint_tikz_unknown_arrow_tip',
        'arrows.meta',
      ],
      [
        "! Package pgfplots Error: Could not read table file 'data/missing.dat' in 'search path=.'.",
        'hint_pgfplots_table_not_found',
        'row sep=crcr',
      ],
      [
        "! Package pgfplots Error: Sorry, could not retrieve column 'time' from table 't'.",
        'hint_pgfplots_column_not_found',
        'capitalisation',
      ],
      [
        '! Package biblatex Error: Biber backend is required by style.',
        'hint_biblatex_biber_required',
        'backend=biber',
      ],
      [
        "! Package biblatex Error: '\\bibliographystyle' invalid for 'biblatex'.",
        'hint_biblatex_bibliographystyle',
        'style=...',
      ],
      [
        'LaTeX Warning: Unused global option(s):\n    [14pt].',
        'hint_unused_global_options',
        'extarticle',
      ],
      [
        'Package inputenc Warning: inputenc package ignored with utf8 based engines.',
        'hint_inputenc_ignored',
        'UTF-8',
      ],
      [
        "Package fontspec Warning:\n(fontspec)                Ignored LuaTeX-only feature:\n(fontspec)                'Renderer=Full/Basic/Node/Base/HarfBuzz'.",
        'hint_fontspec_luatex_only_renderer',
        'Compiler in the settings',
      ],
      [
        "LaTeX Font Warning: Font shape `T1/cmss/m/n' in size <34> not available\n(Font)              size <35.83> substituted on input line 13.",
        'hint_font_shape_in_size_not_available_size_substituted',
        'harmless',
      ],
    ]
    for (const [msg, ruleId, text] of cases) {
      const parsed = HumanReadableLogs.parse(
        [PDFTEX_HEADER, msg, '', 'l.5 x', '', ')'].join('\n'),
        { ignoreDuplicates: true }
      )
      const entry = [...parsed.errors, ...parsed.warnings][0]
      expect(entry?.ruleId, msg).to.equal(ruleId)
      expect(renderHint(entry?.ruleId, entry?.contentDetails), msg).to.include(
        text
      )
    }
  })

  it('merges paired listings language errors and standalone undefined language errors', function () {
    const paired = HumanReadableLogs.parse(
      [
        PDFTEX_HEADER,
        "! Package Listings Error: Couldn't load requested language.",
        'l.5 \\begin{lstlisting}[language=Pyhton]',
        '! Package Listings Error: language pyhton undefined.',
        'l.5 \\begin{lstlisting}[language=Pyhton]',
        ')',
      ].join('\n'),
      { ignoreDuplicates: true }
    )
    expect(paired.errors).to.have.length(1)
    expect(paired.errors[0].ruleId).to.equal('hint_listings_unknown_language')
    expect(paired.errors[0].message).to.include('pyhton')
    expect(renderHint(paired.errors[0].ruleId)).to.include('recognise')

    const single = HumanReadableLogs.parse(
      [
        PDFTEX_HEADER,
        '! Package Listings Error: language pyhton undefined.',
        'l.5 \\begin{lstlisting}[language=Pyhton]',
        ')',
      ].join('\n'),
      { ignoreDuplicates: true }
    )
    expect(single.errors).to.have.length(1)
    expect(single.errors[0].ruleId).to.equal('hint_listings_unknown_language')
  })

  it('redirects fatal fontspec error to the student file and drops the follow-up Emergency stop', function () {
    const log = [
      'This is pdfTeX, Version 3.141592653-2.6-1.40.29 (TeX Live 2026)',
      '(./main.tex',
      '(/usr/local/texlive/2026/texmf-dist/tex/latex/fontspec/fontspec.sty',
      '! Fatal Package fontspec Error: The fontspec package requires either XeTeX or',
      '(fontspec)                      LuaTeX.',
      '(fontspec)',
      '(fontspec)                      You must change your typesetting engine to,',
      '(fontspec)                      e.g., "xelatex" or "lualatex".',
      '',
      'l.100 \\msg_fatal:nn {fontspec} {cannot-use-pdftex}',
      '',
      '! Emergency stop.',
      '<read *>',
      'l.100 \\msg_fatal:nn {fontspec} {cannot-use-pdftex}',
      '*** (cannot \\read from terminal in nonstop modes)',
      ')',
      ')',
    ].join('\n')
    const { errors } = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
    expect(errors).to.have.length(1)
    expect(errors[0].file).to.equal('./main.tex')
    expect(errors[0].line).to.equal(null)
    expect(errors[0].message).to.include('LuaTeX')
    expect(renderHint(errors[0].ruleId)).to.include('Compiler in the settings')
    expect(
      findPackageOrClassLine(
        errors[0],
        '\\documentclass{article}\n\\usepackage{amsmath, fontspec}\n\\begin{document}'
      )
    ).to.equal(2)
  })

  it('handles missing .sty/.cls files with spelling suggestions while keeping .tex and path errors separate', function () {
    const log = [
      PDFTEX_HEADER,
      "! LaTeX Error: File `artcle.cls' not found.",
      'l.3 \\begin{document}',
      "! LaTeX Error: File `amsmth.sty' not found.",
      'l.4 \\begin{document}',
      "! LaTeX Error: File `institute-thesis.sty' not found.",
      'l.5 \\begin{document}',
      "! LaTeX Error: File `styles/custom.sty' not found.",
      'l.6 \\begin{document}',
      "! LaTeX Error: File `chapters/missing.tex' not found.",
      'l.7 \\input{chapters/missing}',
      ')',
    ].join('\n')
    const { errors } = HumanReadableLogs.parse(log, { ignoreDuplicates: true })
    expect(errors.map(e => e.ruleId)).to.deep.equal([
      'hint_package_or_class_not_found',
      'hint_package_or_class_not_found',
      'hint_package_or_class_not_found',
      'hint_file_not_found',
      'hint_file_not_found',
    ])
    expect(renderHint(errors[0].ruleId, errors[0].contentDetails)).to.include(
      'Did you mean article?'
    )
    expect(renderHint(errors[1].ruleId, errors[1].contentDetails)).to.include(
      'Did you mean amsmath?'
    )
    expect(
      renderHint(errors[2].ruleId, errors[2].contentDetails)
    ).not.to.include('Did you mean')
    expect(renderHint(errors[2].ruleId, errors[2].contentDetails)).to.include(
      'institute-thesis.sty'
    )
    expect(findClosestPackageOrClass('', 'sty')).to.equal(null)
    expect(findClosestPackageOrClass('a'.repeat(45), 'sty')).to.equal(null)
    expect(findClosestPackageOrClass('tizk', 'sty')).to.equal('tikz')
    expect(findClosestPackageOrClass('Amsmath', 'sty')).to.equal('amsmath')
    expect(findClosestPackageOrClass('ab', 'sty')).to.equal(null)
    expect(findClosestPackageOrClass('cover', 'sty')).to.equal(null)
    expect(findClosestPackageOrClass('graphixs', 'sty')).to.equal('graphics')
    expect(
      findPackageOrClassLine(
        errors[0],
        '% \\documentclass{artcle}\n\\documentclass{artcle}\n\\begin{document}'
      )
    ).to.equal(2)
    expect(
      findPackageOrClassLine(
        errors[1],
        '\\documentclass{article}\n\\\\usepackage{amsmth}\n\\usepackage{amsmth}\n\\begin{document}'
      )
    ).to.equal(3)
  })

  it('reports missing \\include .tex files and ignores normal missing auxiliary files', function () {
    const log = [
      PDFTEX_HEADER,
      'No file output.toc.',
      'No file output.aux.',
      'No file output.bbl.',
      'No file output.ind.',
      'No file output.nav.',
      'No file chapters/intro.aux.',
      'No file chapters/results.tex.',
      'No file chapters/results.tex.',
      ')',
    ].join('\n')
    const { errors, warnings } = HumanReadableLogs.parse(log, {
      ignoreDuplicates: true,
    })
    expect(warnings).to.have.length(0)
    expect(errors).to.have.length(1)
    expect(errors[0].ruleId).to.equal('hint_missing_include_file')
    expect(errors[0].file).to.equal('./main.tex')
    expect(renderHint(errors[0].ruleId, errors[0].contentDetails)).to.include(
      'chapters/results.tex'
    )
    expect(
      findIncludeLine(
        errors[0],
        '% \\include{chapters/results}\n\\\\include{chapters/results}\n\\include{chapters/results}\n'
      )
    ).to.equal(3)
    expect(
      findIncludeLine(
        errors[0],
        '\\include{chapters/results}\n\\include{chapters/results}\n'
      )
    ).to.equal(null)
  })

  it('suppresses BibTeX missing auxiliary errors for \\includeonly and assigns hints for common BibTeX errors', function () {
    const includeOnlyBlg = [
      'This is BibTeX, Version 0.99e (TeX Live 2026)',
      'The top-level auxiliary file: output.aux',
      "I couldn't open auxiliary file chapters/intro.aux",
      '---line 2 of file output.aux',
      ' : \\@input{chapters/intro.aux',
      ' :                           }',
      "I'm skipping whatever remains of this command",
      '(There was 1 error message)',
    ].join('\n')
    expect(new BibLogParser(includeOnlyBlg, {}).parse().errors).to.have.length(
      0
    )

    const blg = [
      'This is BibTeX, Version 0.99e (TeX Live 2026)',
      'The top-level auxiliary file: output.aux',
      "I was expecting a `,' or a `}'---line 3 of file refs.bib",
      ' : title = {Notes},',
      '(Error may have been on previous line)',
      "I'm skipping whatever remains of this entry",
      'Illegal end of database file---line 5 of file refs.bib',
      ' : year = {2024}',
      "I'm skipping whatever remains of this entry",
      'Repeated entry---line 8 of file refs.bib',
      ' : @article{demo2024',
      "I'm skipping whatever remains of this entry",
      'I was expecting an "="---line 3 of file refs.bib',
      ' : title {Notes},',
      "I'm skipping whatever remains of this entry",
      "I couldn't open style file nonexistent-style.bst",
      '---line 3 of file output.aux',
      ' : \\bibstyle{nonexistent-style',
      ' :                            }',
      "I'm skipping whatever remains of this command",
    ].join('\n')
    const { errors } = new BibLogParser(blg, {}).parse()
    expect(errors.map(e => e.ruleId)).to.deep.equal([
      'hint_bib_missing_comma',
      'hint_bib_illegal_end',
      'hint_bib_repeated_entry',
      'hint_bib_missing_equals',
      'hint_bib_style_not_found',
    ])
    for (const error of errors) {
      expect(renderHint(error.ruleId), error.message).to.not.equal('')
    }
    expect(renderHint('hint_bib_missing_comma')).to.include('just before')
  })

  it('takes "No file x.tex" for a missing chapter only where LaTeX says it', function () {
    const log = [
      '(./main.tex',
      'Package foo Info: No file foo.tex. on input line 3.',
      'Package foo Warning: No file bar.tex. on input line 4.',
      '\\OT1/cmr/m/n/10 No file text.tex. in the text',
      'No file chapters/results.tex.',
      ')',
    ].join('\n')
    const { errors } = HumanReadableLogs.parse(log, {})
    expect(errors.map(error => error.message)).to.deep.equal([
      "Included file `chapters/results.tex' not found",
    ])
  })
})
