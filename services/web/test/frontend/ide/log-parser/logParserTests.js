import { expect } from 'chai'
import LatexLogParser, {
  findRunawayArgumentLine,
} from '../../../../frontend/js/ide/log-parser/latex-log-parser'
import BibLogParser from '../../../../frontend/js/ide/log-parser/bib-log-parser'
import { parseMissingBibFiles } from '../../../../frontend/js/ide/log-parser/latexmk-output-parser'

const fixturePath = '../../helpers/fixtures/logs/'
const fs = require('fs')
const path = require('path')

describe('logParser', function () {
  it('should parse errors', function () {
    const { errors } = parseLatexLog('errors.log', { ignoreDuplicates: true })
    expect(errors.map(e => [e.line, e.message])).to.deep.equal([
      [29, 'Undefined control sequence.'],
      [
        30,
        'LaTeX Error: \\begin{equation} on input line 28 ended by \\end{equaion}.',
      ],
      [30, 'Missing $ inserted.'],
      [30, 'Display math should end with $$.'],
      [46, 'Extra }, or forgotten \\right.'],
      [46, 'Missing \\right. inserted.'],
      [46, 'Missing } inserted.'],
    ])
  })

  it('should parse Badbox errors', function () {
    const { typesetting } = parseLatexLog('bad-boxes.log')
    expect(typesetting.map(e => [e.line, e.message])).to.deep.equal([
      [9, 'Overfull \\hbox (29.11179pt too wide) in paragraph at lines 9--10'],
      [11, 'Underfull \\hbox (badness 10000) in paragraph at lines 11--13'],
      [27, 'Overfull \\vbox (12.00034pt too high) detected at line 27'],
      [46, 'Underfull \\vbox (badness 10000) detected at line 46'],
      [54, 'Underfull \\hbox (badness 10000) in paragraph at lines 54--55'],
      [58, 'Underfull \\hbox (badness 10000) in paragraph at lines 58--60'],
    ])
  })

  it('should parse Warnings', function () {
    const { warnings } = parseLatexLog('warnings.log')
    expect(warnings.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [
        7,
        "Citation `Lambert:2010iw' on page 1 undefined on input line 7.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/introduction.tex',
      ],
      [
        7,
        "Citation `Lambert:2010iw' on page 1 undefined on input line 7.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/introduction.tex',
      ],
      [
        72,
        "Citation `Manton:2004tk' on page 3 undefined on input line 72.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/instantons.tex',
      ],
      [
        108,
        "Citation `Atiyah1978' on page 4 undefined on input line 108.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/instantons.tex',
      ],
      [
        176,
        "Citation `Dorey:1996hu' on page 5 undefined on input line 176.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/instantons.tex',
      ],
      [
        3,
        "Citation `Manton1982' on page 8 undefined on input line 3.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/moduli_space_approximation.tex',
      ],
      [
        21,
        "Citation `Weinberg:2006rq' on page 9 undefined on input line 21.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/moduli_space_approximation.tex',
      ],
      [
        192,
        "Citation `Bak:1999sv' on page 12 undefined on input line 192.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/moduli_space_approximation.tex',
      ],
      [
        9,
        "Citation `Peeters:2001np' on page 13 undefined on input line 9.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/dynamics_of_single_instanton.tex',
      ],
      [
        27,
        "Citation `Osborn:1981yf' on page 15 undefined on input line 27.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/dynamics_of_two_instantons.tex',
      ],
      [
        27,
        "Citation `Peeters:2001np' on page 15 undefined on input line 27.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/dynamics_of_two_instantons.tex',
      ],
      [
        20,
        "Citation `Osborn:1981yf' on page 22 undefined on input line 20.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/appendices.tex',
      ],
      [
        103,
        "Citation `Osborn:1981yf' on page 23 undefined on input line 103.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/appendices.tex',
      ],
      [
        103,
        "Citation `Peeters:2001np' on page 23 undefined on input line 103.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/appendices.tex',
      ],
      [
        352,
        "Citation `Peeters:2001np' on page 27 undefined on input line 352.",
        'compiles/d1585ce575dea4cab55f784a22a88652/sections/appendices.tex',
      ],
      // the logs display an additional summary error for undefined references
      [
        null,
        'There were undefined references.',
        'compiles/d1585ce575dea4cab55f784a22a88652/instantons.tex',
      ],
    ])
  })

  it('should parse Biber warnings', function () {
    const { warnings } = parseLatexLog('biber-warnings.log')
    expect(warnings.map(w => [w.line, w.message, w.file])).to.deep.equal([
      [
        null,
        'Package biblatex Warning: No "backend" specified, using Biber backend. To use BibTeX, load biblatex with the "backend=bibtex" option.',
        '/usr/local/texlive/2013/texmf-dist/tex/latex/biblatex/biblatex.sty',
      ],
      [
        null,
        'Package biblatex Warning: The following entry could not be found in the database: Missing3 Please verify the spelling and rerun LaTeX afterwards.',
        '/compile/output.bbl',
      ],
      [
        null,
        'Package biblatex Warning: The following entry could not be found in the database: Missing2 Please verify the spelling and rerun LaTeX afterwards.',
        '/compile/output.bbl',
      ],
      [
        null,
        'Package biblatex Warning: The following entry could not be found in the database: Missing1 Please verify the spelling and rerun LaTeX afterwards.',
        '/compile/output.bbl',
      ],
    ])
  })

  it('should parse Natbib warnings', function () {
    const { warnings } = parseLatexLog('natbib-warnings.log')
    expect(warnings.map(w => [w.line, w.message, w.file])).to.deep.equal([
      [
        6,
        "Package natbib Warning: Citation `blah' on page 1 undefined on input line 6.",
        '/compile/main.tex',
      ],
      [
        null,
        'Package natbib Warning: There were undefined citations.',
        '/compile/main.tex',
      ],
    ])
  })

  it('should parse Geometry warnings', function () {
    const { warnings } = parseLatexLog('geometry-warnings.log')
    expect(warnings.map(w => [w.line, w.message, w.file])).to.deep.equal([
      [
        null,
        "Package geometry Warning: Over-specification in `h'-direction. `width' (597.50787pt) is ignored.",
        '/compile/main.tex',
      ],
      [
        null,
        "Package geometry Warning: Over-specification in `v'-direction. `height' (845.04684pt) is ignored.",
        '/compile/main.tex',
      ],
    ])
  })

  it('should parse Caption warnings', function () {
    const { warnings } = parseLatexLog('caption-warnings.log')
    expect(warnings.map(w => [w.line, w.message, w.file])).to.deep.equal([
      [
        null,
        'Package caption Warning: Unsupported document class (or package) detected, usage of the caption package is not recommended. See the caption package documentation for explanation.',
        '/usr/local/texlive/2014/texmf-dist/tex/latex/caption/caption.sty',
      ],
      [
        46,
        "Package caption Warning: The option `hypcap=true' will be ignored for this particular \\caption on input line 46. See the caption package documentation for explanation.",
        '/compile/main.tex',
      ],
    ])
  })

  it('should group missing characters into one warning per file and font', function () {
    // XeLaTeX log of Hindi and Arabic text set in fonts without those
    // scripts: 83 lines, 53 distinct, in a heading and the bibliography
    const { warnings } = parseLatexLog('missing-character.log', {
      ignoreDuplicates: true,
    })
    expect(warnings.map(w => [w.line, w.message, w.file])).to.deep.equal([
      [
        null,
        'Missing character: There is no म (U+092E), ि (U+093F), श (U+0936), ् (U+094D), र (U+0930) or 4 other characters in font [lmroman12-bold]:mapping=tex-text;!',
        './main.tex',
      ],
      [
        null,
        'Missing character: There is no ل (U+0644), ي (U+064A), ى (U+0649), ح (U+062D), د (U+062F) or 22 other characters in font [lmroman10-regular]:mapping=tex-text;!',
        './main.bbl',
      ],
      [
        null,
        'Missing character: There is no ह (U+0939), ि (U+093F), ं (U+0902), द (U+0926), ी (U+0940) or 12 other characters in font [lmroman10-italic]:mapping=tex-text;!',
        './main.bbl',
      ],
    ])
    expect(warnings[0].raw.split('\n')).to.have.length(9)
  })

  it('should keep other warnings next to grouped missing characters', function () {
    // Wrapped at 79 characters, as in the log
    const log = [
      'Missing character: There is no ह (U+0939) in font [lmroman10-regular]:mapping=t',
      'ex-text;!',
      'Missing character: There is no ह (U+0939) in font [lmroman10-regular]:mapping=t',
      'ex-text;!',
      "LaTeX Warning: Reference `fig:one' on page 1 undefined on input line 12.",
      'Missing character: There is no न (U+0928) in font [lmroman10-regular]:mapping=t',
      'ex-text;!',
    ].join('\n')
    const { warnings } = new LatexLogParser(log).parse()
    expect(warnings.map(w => [w.line, w.message])).to.deep.equal([
      [
        null,
        'Missing character: There is no ह (U+0939), न (U+0928) in font [lmroman10-regular]:mapping=tex-text;!',
      ],
      [12, "Reference `fig:one' on page 1 undefined on input line 12."],
    ])
  })

  it('should close a file right after a full-width missing character line', function () {
    // A 79 character line is joined with the next, so the ) closing
    // child.tex lands on the same line as the warning
    const prefix = 'Missing character: There is no A in font cmr10-'
    const missing = prefix + 'a'.repeat(78 - prefix.length) + '!'
    const log = [
      'This is XeTeX',
      '(./main.tex',
      '(./child.tex',
      missing,
      ')',
      "LaTeX Warning: Reference `x' on page 1 undefined on input line 3.",
      ')',
    ].join('\n')
    const { warnings } = new LatexLogParser(log).parse()
    expect(warnings.map(w => [w.file, w.message])).to.deep.equal([
      ['./child.tex', missing],
      ['./main.tex', "Reference `x' on page 1 undefined on input line 3."],
    ])
  })

  it('should read full-width missing character lines joined together', function () {
    const prefix = 'Missing character: There is no A in font cmr10-'
    const missing = prefix + 'a'.repeat(78 - prefix.length) + '!'
    const log = ['This is XeTeX', missing, missing.replace(' A ', ' B ')].join(
      '\n'
    )
    const { warnings } = new LatexLogParser(log).parse()
    expect(warnings.map(w => w.message)).to.deep.equal([
      missing.replace(' A ', ' A, B '),
    ])
  })

  it('should parse Runaway Arguments', function () {
    const { errors } = parseLatexLog('runaway-arguments.log')
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [null, 'Runaway argument?', '/compile/runaway_argument.tex'],
      [null, 'Emergency stop.', '/compile/runaway_argument.tex'],
    ])
  })

  it('should parse line number for Paragraph ended runaway arguments without matching runaway text', function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{See vol.5 l.2 for details ',
      '! Paragraph ended before \\@citex was complete.',
      '<to be read again> ',
      '                   \\par ',
      'l.14 ',
      '    ',
      "I suspect you've forgotten a `}', causing me to apply this",
      'control sequence to too much text.',
      ')',
    ].join('\n')
    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [14, 'Runaway argument?', './main.tex'],
    ])
  })

  it('should find a unique source line for File ended runaway arguments', function () {
    const { errors } = parseLatexLog('runaway-arguments.log')
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\section{Introduction',
      '\\end{document}',
    ].join('\n')

    expect(findRunawayArgumentLine(errors[0], source)).to.equal(3)
  })

  it('should parse line number for Paragraph ended with file-line-error format', function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{bold text ',
      './main.tex:14: Paragraph ended before \\textbf  was complete.',
      '<to be read again> ',
      '                   \\par ',
      'l.14 ',
      '    ',
      "I suspect you've forgotten a `}',",
      ')',
    ].join('\n')
    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [14, 'Runaway argument?', './main.tex'],
    ])
  })

  it('should parse line number from file-line-error when l.NN is absent for Paragraph ended', function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{bold text ',
      './chapter.tex:9: Paragraph ended before \\textbf  was complete.',
      '<to be read again> ',
      '                   \\par ',
      '',
      ')',
    ].join('\n')
    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [9, 'Runaway argument?', './chapter.tex'],
    ])
  })

  it('should not trust file-line-error EOF line number for File ended runaway arguments', function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{bold text \\end {document} ',
      './main.tex:20: File ended while scanning use of \\textbf .',
      '<inserted text> ',
      '                \\par ',
      '<*> main.tex',
      '            ',
      ')',
    ].join('\n')
    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [null, 'Runaway argument?', './main.tex'],
    ])
  })

  it('should ignore fake error and l.NN lines inside runaway argument text', function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{See',
      '! not an error',
      'l.2 fake line',
      '! File ended while scanning use of \\textbf .',
      '<inserted text> ',
      '                \\par ',
      '<*> main.tex',
      '            ',
      ')',
    ].join('\n')
    const { errors } = new LatexLogParser(log).parse()
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [null, 'Runaway argument?', './main.tex'],
    ])
  })

  it('should not match a closed brace in main.tex when the unclosed brace is in an input file', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{bold text \\end {document} \n! File ended while scanning use of \\textbf .',
      content:
        '{bold text \\end {document} \n! File ended while scanning use of \\textbf .',
    }
    const mainSource = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{bold text}',
      '\\input{chapter}',
      '\\end{document}',
    ].join('\n')

    expect(findRunawayArgumentLine(entry, mainSource)).to.equal(null)
  })

  it('should find a File ended runaway argument truncated with ETC.', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{This is a very long bold text sentence that gets cut off midwETC.\n! File ended while scanning use of \\textbf .',
      content:
        '{This is a very long bold text sentence that gets cut off midwETC.\n! File ended while scanning use of \\textbf .',
    }
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{This is a very long bold text sentence that gets cut off midword',
      '\\end{document}',
    ].join('\n')

    expect(findRunawayArgumentLine(entry, source)).to.equal(3)
  })

  it('should find non-ASCII and TeX hex-escaped runaway arguments', function () {
    const hindiEntry = {
      line: null,
      raw: 'Runaway argument?\n{नमस्ते दुनिया \\end {document} \n! File ended while scanning use of \\textbf .',
      content:
        '{नमस्ते दुनिया \\end {document} \n! File ended while scanning use of \\textbf .',
    }
    const hindiSource = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{नमस्ते दुनिया',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(hindiEntry, hindiSource)).to.equal(3)

    const hexEntry = {
      line: null,
      raw: 'Runaway argument?\n{caf^^c3^^a9 text \\end {document} \n! File ended while scanning use of \\textbf .',
      content:
        '{caf^^c3^^a9 text \\end {document} \n! File ended while scanning use of \\textbf .',
    }
    const hexSource = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{café text',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(hexEntry, hexSource)).to.equal(3)
  })

  it('should match adjacent control words with or without space and ignore commented matches', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{\\alpha \\beta \\end {document} \n! File ended while scanning use of \\textbf .',
      content:
        '{\\alpha \\beta \\end {document} \n! File ended while scanning use of \\textbf .',
    }
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '% \\textbf{\\alpha \\beta',
      '\\textbf{\\alpha \\beta',
      '\\end{document}',
    ].join('\n')

    expect(findRunawayArgumentLine(entry, source)).to.equal(4)
  })

  it('should not match literal \\par runaway text against a plain space', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{hello \\par world \\end {document} \n! File ended while scanning use of \\foo .',
      content:
        '{hello \\par world \\end {document} \n! File ended while scanning use of \\foo .',
    }
    const wrongSource = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\foo{hello world}',
      '\\input{chapter}',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(entry, wrongSource)).to.equal(null)

    const blankLineSource = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\foo{hello',
      '',
      'world',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(entry, blankLineSource)).to.equal(3)
  })

  it('should not return false line for nested braces closed later', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{outer \\emph {inner} end \\end {document} \n! File ended while scanning use of \\textbf .',
      content:
        '{outer \\emph {inner} end \\end {document} \n! File ended while scanning use of \\textbf .',
    }
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{outer \\emph{inner} end',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(entry, source)).to.equal(3)

    const commentBraceSource = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{outer \\emph{inner} end % }',
      '\\end{document}',
    ].join('\n')
    expect(findRunawayArgumentLine(entry, commentBraceSource)).to.equal(3)
  })

  it('should leave File ended runaway argument line unknown when text matches more than once or is trivial', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{bold text \n! File ended while scanning use of \\text@command.',
      content:
        '{bold text \n! File ended while scanning use of \\text@command.',
    }
    const duplicated = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{bold text}',
      '\\textbf{bold text',
      '\\end{document}',
    ].join('\n')

    expect(findRunawayArgumentLine(entry, duplicated)).to.equal(null)
    expect(findRunawayArgumentLine(entry, '')).to.equal(null)

    const trivial = {
      line: null,
      raw: 'Runaway argument?\n{\n! File ended while scanning use of \\textbf.',
      content: '{\n! File ended while scanning use of \\textbf.',
    }
    expect(findRunawayArgumentLine(trivial, duplicated)).to.equal(null)
  })

  it('should distinguish an unclosed runaway argument from an earlier closed one when end document follows', function () {
    const entry = {
      line: null,
      raw: 'Runaway argument?\n{bold text \\end {document} \n! File ended while scanning use of \\textbf.',
      content:
        '{bold text \\end {document} \n! File ended while scanning use of \\textbf.',
    }
    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{bold text}',
      '\\textbf{bold text',
      '\\end{document}',
    ].join('\n')

    expect(findRunawayArgumentLine(entry, source)).to.equal(4)
  })

  it('should parse filenames', function () {
    const { errors, warnings, typesetting } = parseLatexLog('filenames.log')

    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [
        1,
        'Undefined control sequence.',
        '/compile/a folder with spaces/a subfolder with spaces/a subsubfolder with spaces/another file with spaces.tex',
      ],
    ])
    expect(warnings.map(w => [w.line, w.message, w.file])).to.deep.equal([
      [
        9,
        "Citation `Peeters:2001np' on page 13 undefined on input line 9.",
        '/compile/main',
      ],
    ])
    expect(typesetting.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [
        123,
        'Overfull \\hbox (4.56pt too wide) in paragraph at lines 123--456',
        '/compile/otherfile',
      ],
    ])
  })

  it('should perform file line error parsing', function () {
    const { errors } = parseLatexLog('file-line-error.log')
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [
        '1',
        'Undefined control sequence.',
        '/compile/a folder with spaces/a subfolder with spaces/a subsubfolder with spaces/another file with spaces.tex',
      ],
    ])
  })

  it('should perform more complex file line error parsing', function () {
    const { errors } = parseLatexLog('file-line-error-2.log')
    expect(errors.map(e => [e.line, e.message, e.file])).to.deep.equal([
      [1, 'Misplaced alignment tab character &.', './acks/name.tex'],
      [14, 'Misplaced alignment tab character &.', './main.tex'],
    ])
  })

  it('should ignore duplicates', function () {
    // duplicates included
    const { errors } = parseLatexLog('errors.log')
    expect(errors.length).to.equal(10)

    // duplicates excluded
    const { errors: errorsDeduplicated } = parseLatexLog('errors.log', {
      ignoreDuplicates: true,
    })
    expect(errorsDeduplicated.length).to.equal(7)
  })

  it('should get file paths', function () {
    const { errors } = parseLatexLog('errors.log')

    for (const error of errors) {
      expect(error.file).to.equal(
        'compiles/dff0c37d892f346e58fc14975a16bf69/sections/appendices.tex'
      )
    }

    const { all: badBoxesErrors } = parseLatexLog('bad-boxes.log')
    for (const error of badBoxesErrors) {
      expect(error.file).to.equal(
        'compiles/b6cf470376785e64ad84c57e3296c912/logs/bad-boxes.tex'
      )
    }
  })

  it('should parse a typical biber .blg file', function () {
    const log = readLog('biber.blg')
    const bibParser = new BibLogParser(log, {})
    const result = bibParser.parse()
    expect(typeof result).to.equal('object')
    expect(result.all.length).to.equal(14)
    expect(result.errors.length).to.equal(1)
    expect(result.warnings.length).to.equal(2)

    const error = result.errors[0]
    expect(error.level).to.equal('error')
    expect(error.line).to.equal('8')
    expect(error.file).to.equal('bibliography.bib')
    expect(error.message).to.equal(
      'syntax error: at end of input, expected end of entry ("}" or ")") (skipping to next "@")'
    )
  })

  it('should parse a biber .blg file with CRLF line endings', function () {
    const log = readLog('biber.blg').replace(/\n/g, '\r\n')
    const bibParser = new BibLogParser(log, {})
    const result = bibParser.parse()
    expect(result.all.length).to.equal(14)
    expect(result.errors.length).to.equal(1)
    expect(result.warnings.length).to.equal(2)
  })

  it('should throw an error when non-biblog passed to BibLogParser', function () {
    const log = readLog('caption-warnings.log')
    const bibParser = new BibLogParser(log, {})
    expect(() => bibParser.parse()).to.throw()
  })

  it('should throw an error when empty string passed to BibLogParser', function () {
    const bibParser = new BibLogParser('', {})
    expect(() => bibParser.parse()).to.throw()
  })

  it('should throw an error when non-string passed to BibLogParser', function () {
    expect(() => new BibLogParser({ a: 1 }, {})).to.throw()
  })

  it('should parse a typical bibtex .blg file', function () {
    const log = readLog('bibtex.blg')
    const bibParser = new BibLogParser(log, {})
    const result = bibParser.parse()

    expect(typeof result).to.equal('object')
    expect(result.all.length).to.equal(13)

    expect(result.warnings.length).to.equal(6)
    const firstWarning = result.warnings[0]
    expect(firstWarning.file).to.equal('references.bib')
    expect(firstWarning.line).to.equal('152')
    expect(firstWarning.level).to.equal('warning')
    expect(firstWarning.message).to.equal(
      'string name "something" is undefined'
    )

    const thirdWarning = result.warnings[2]
    expect(thirdWarning.message).to.equal(
      "can't use both author and editor fields in Binney87"
    )

    expect(result.errors.length).to.equal(7)
    const firstError = result.errors[0]
    expect(firstError.file).to.equal('references.bib')
    expect(firstError.line).to.equal('196')
    expect(firstError.level).to.equal('error')
    expect(
      firstError.message.indexOf("I was expecting a `,' or a `}'")
    ).to.equal(0)
    expect(
      firstError.message.indexOf('(Error may have been on previous line)') > 0
    ).to.equal(true)
    const crossReferenceError = result.errors[5]
    expect(crossReferenceError.level).to.equal('error')
    expect(
      crossReferenceError.message.indexOf('A bad cross reference')
    ).to.equal(0)
    const styleError = result.errors[6]
    expect(styleError.level).to.equal('error')
    expect(
      styleError.message.indexOf("I couldn't open style file aa.bst")
    ).to.equal(0)
  })

  // https://github.com/overleaf/overleaf/issues/1023
  it('should parse logs from issue 1023', function () {
    const { errors, warnings } = parseLatexLog('open-source-issue-1023.log')
    expect(errors.map(x => [x.line, x.message, x.file])).to.deep.equal([
      [38, 'Package PACKAGE Error: TEXT PackageError.', './main.tex'],
      [45, 'Class PACKAGE Error: TEXT ClassError.', './main.tex'],
      [53, 'LaTeX Error: TEXT @latex@error.', './main.tex'],
      [72, 'Package PACKAGE Error: TEXT msg_error package', './main.tex'],
      [84, 'Class PACKAGE Error: TEXT msg_error class', './main.tex'],
      [97, 'LaTeX3 Error: TEXT msg_error latex3', './main.tex'],
      [
        6,
        'Critical LaTeX3 Error: TEXT msg_critical latex3',
        './output-critical.tex',
      ],
      [
        133,
        'Missing character: There is no 3 ("33) in font nullfont.',
        './main.tex',
      ],
    ])
    expect(warnings.map(x => [x.line, x.message, x.file])).to.deep.equal([
      [
        37,
        'Package PACKAGE Warning: TEXT PackageWarning on input line 37.',
        './main.tex',
      ],
      [
        44,
        'Class PACKAGE Warning: TEXT ClassWarning on input line 44.',
        './main.tex',
      ],
      [52, 'TEXT @latex@warning on input line 52.', './main.tex'],
      [58, 'TEXT @font@warning on input line 58.', './main.tex'],
      [null, 'Package PACKAGE Warning: TEXT msg_warning package', './main.tex'],
      [null, 'Class PACKAGE Warning: TEXT msg_warning class', './main.tex'],
      [null, 'TEXT msg_warning latex3', './main.tex'],
      [
        null,
        "File `output-critical' already exists on the system.",
        './main.tex',
      ],
    ])
  })

  it('should parse errors without blank lines between them', function () {
    const { errors, warnings } = parseLatexLog('undefined-control-sequence.log')
    expect(warnings).to.be.empty
    expect(errors.map(x => [x.line, x.message, x.file])).to.deep.equal([
      [3, 'Undefined control sequence.', './main.tex'],
      [4, 'Undefined control sequence.', './main.tex'],
      [5, 'Undefined control sequence.', './main.tex'],
      [5, 'LaTeX Error: Illegal character in array arg.', './main.tex'],
      [5, 'LaTeX Error: Illegal character in array arg.', './main.tex'],
      [6, 'Undefined control sequence.', './main.tex'],
      [7, 'Undefined control sequence.', './main.tex'],
      [8, 'Undefined control sequence.', './main.tex'],
      [8, 'LaTeX Error: Illegal character in array arg.', './main.tex'],
      [8, 'LaTeX Error: Illegal character in array arg.', './main.tex'],
    ])
  })

  it('should not unwrap errors into previous line', function () {
    const { errors, warnings } = parseLatexLog(
      'lncs-undefined-control-sequence.log'
    )
    expect(warnings).to.be.empty
    expect(errors.map(x => [x.line, x.message, x.file])).to.deep.equal([
      [102, 'Undefined control sequence.', './main.tex'],
    ])
  })

  it('should not join a message to a line of 79 characters before it', function () {
    const { warnings } = new LatexLogParser(
      [
        'This is pdfTeX',
        'File: '.padEnd(79, 'a'),
        "LaTeX Warning: Reference `fig:x' on page 1 undefined on input line 9.",
      ].join('\n')
    ).parse()
    expect(warnings.map(x => [x.line, x.message])).to.deep.equal([
      [9, "Reference `fig:x' on page 1 undefined on input line 9."],
    ])
  })

  it('should read package errors that go on over several lines', function () {
    const { errors } = new LatexLogParser(
      [
        'This is XeTeX',
        '! Package fontspec Error: ',
        '(fontspec)                The font "Nofont Sans" cannot be found; this may',
        '(fontspec)                be but usually is not a fontspec bug.',
        '',
        'For immediate help type H <return>.',
        ' ...                                              ',
        '                                                  ',
        'l.4 \\begin',
        '          {document}',
        '',
      ].join('\n')
    ).parse()
    expect(errors.map(x => [x.line, x.message])).to.deep.equal([
      [
        4,
        'Package fontspec Error: The font "Nofont Sans" cannot be found; this may be but usually is not a fontspec bug.',
      ],
    ])
  })

  it('should name the .bib file of a Biber syntax error', function () {
    const { errors } = new BibLogParser(
      [
        '[0] Config.pm:329> INFO - This is Biber 2.22',
        "[108] Biber.pm:4680> INFO - Looking for bibtex file 'my-refs.bib' for section 0",
        "[110] bibtex.pm:1519> INFO - Found BibTeX data source 'my-refs.bib'",
        '[113] Utils.pm:469> ERROR - BibTeX subsystem: /tmp/biber_tmp_qljJ/8fe4c9854184545302f21ebf0d47516c_12.utf8, line 3, syntax error: found "title"',
        "[120] bibtex.pm:1519> INFO - Found BibTeX data source 'bib/more.bib'",
        '[121] Utils.pm:469> ERROR - BibTeX subsystem: /tmp/biber_tmp_qljJ/01f4c9854184545302f21ebf0d47516c_12.utf8, line 8, syntax error: found "}"',
      ].join('\n')
    ).parse()
    expect(errors.map(x => [x.file, x.line, x.message])).to.deep.equal([
      ['my-refs.bib', '3', 'syntax error: found "title"'],
      ['bib/more.bib', '8', 'syntax error: found "}"'],
    ])
  })

  it('should say when BibTeX found no style or no citation', function () {
    const { errors, warnings } = new BibLogParser(
      [
        'This is BibTeX, Version 0.99d (TeX Live 2026)',
        'The top-level auxiliary file: output.aux',
        'I found no \\citation commands---while reading file output.aux',
        'I found no \\bibstyle command---while reading file output.aux',
        '(There were 2 error messages)',
      ].join('\n')
    ).parse()
    expect(errors).to.have.length(1)
    expect(errors[0].message).to.include('\\bibliographystyle')
    expect(warnings).to.have.length(1)
    expect(warnings[0].message).to.include('\\nocite{*}')
  })

  it('should list the .bib files that latexmk did not find last', function () {
    const run = names =>
      [
        'Latexmk: Found bibliography file(s):',
        '  ./refs.bib',
        'Bib file(s) not found in search path:',
        ...names.map(name => `  ${name}`),
        "Latexmk: applying rule 'pdflatex'...",
      ].join('\n')
    const files = output => parseMissingBibFiles(output).map(x => x.message)
    expect(files(run(['a.bib', 'b.bib']))).to.have.length(2)
    const last = files(run(['a.bib', 'b.bib']) + '\n' + run(['b.bib', 'b.bib']))
    expect(last).to.have.length(1)
    expect(last[0]).to.include('b.bib')
    expect(files('Latexmk: All targets () are up-to-date')).to.be.empty
    const resolved =
      run(['gen.bib']) +
      '\nLatexmk: Found bibliography file(s):\n  ./refs.bib\n  ./gen.bib\n'
    expect(files(resolved)).to.be.empty
  })

  it('should omit blank continuation lines in package errors', function () {
    const { errors } = new LatexLogParser(
      [
        'This is XeTeX',
        '! Package fontspec Error: ',
        '(fontspec)                First line.',
        '(fontspec)                ',
        '(fontspec)                Second line.',
        '',
        'l.4 \\begin{document}',
        '',
      ].join('\n')
    ).parse()
    expect(errors.map(x => [x.line, x.message])).to.deep.equal([
      [4, 'Package fontspec Error: First line. Second line.'],
    ])
  })

  it('should not join Missing character to a line of 79 characters before it', function () {
    const { warnings } = new LatexLogParser(
      [
        'This is XeTeX',
        'File: '.padEnd(79, 'a'),
        'Missing character: There is no अ (U+0905) in font nullfont!',
      ].join('\n')
    ).parse()
    expect(warnings.map(x => x.message)).to.deep.equal([
      'Missing character: There is no अ (U+0905) in font nullfont!',
    ])
  })

  describe('the file of an error', function () {
    const undefinedAt = line => [
      '! Undefined control sequence.',
      `l.${line} \\undefined`,
      '          ',
      'The control sequence at the end of the top line',
      "of your error message was never \\def'ed.",
      '',
    ]
    const luaError = (line, code) => [
      `l.${line} ${code}`,
      ' '.repeat(12),
      'The lua interpreter ran into a problem, so the',
      'remainder of this lua chunk will be ignored.',
      '',
    ]
    // chapters/one.tex holds the lines given, and the next chapter and the
    // main file each have an error after it
    const errorsWith = (...chapterOne) =>
      new LatexLogParser(
        [
          'This is pdfTeX',
          '(./main.tex',
          `(./chapters/one.tex${chapterOne[0]}`,
          ...chapterOne.slice(1),
          ') (./chapters/two.tex',
          ...undefinedAt(2),
          ')',
          ...undefinedAt(9),
          ')',
        ].join('\n')
      )
        .parse()
        .errors.map(x => [x.file, x.line, x.message])
    const afterChapterOne = [
      ['./chapters/two.tex', 2, 'Undefined control sequence.'],
      ['./main.tex', 9, 'Undefined control sequence.'],
    ]

    for (const [name, text] of [
      ['opening brackets', '\\OT1/cmr/m/n/10 (((((a'],
      ['closing brackets', '\\OT1/cmr/m/n/10 )))))a'],
      ['a path', '\\OT1/cmr/m/n/10 (chapters/zero.tex)(./chapters/zero.tex'],
      ['boxes', '[][](a \\OML/cmm/m/it/10 x \\OT1/cmr/m/n/10 + '],
    ]) {
      it(`should not follow ${name} in the text of a box`, function () {
        for (const message of [
          'Overfull \\hbox (466.1pt too wide) in paragraph at lines 3--4',
          'Underfull \\hbox (badness 10000) in paragraph at lines 3--4',
          'Overfull \\hbox (12.0pt too wide) has occurred while \\output is active',
        ]) {
          expect(errorsWith('', message, text, ' []', '')).to.deep.equal(
            afterChapterOne
          )
        }
      })
    }

    it('should read an error right after a box', function () {
      expect(
        errorsWith(
          '',
          'Overfull \\hbox (466.1pt too wide) in paragraph at lines 3--4',
          '\\OT1/cmr/m/n/10 (((((a',
          ' []',
          ...undefinedAt(5)
        )
      ).to.deep.equal([
        ['./chapters/one.tex', 5, 'Undefined control sequence.'],
        ...afterChapterOne,
      ])
    })

    for (const name of ['fig (a', 'fig a)', 'pics/fig (1)']) {
      it(`should not follow the brackets in an image called ${name}`, function () {
        const pdf = `${name}-eps-converted-to.pdf`
        const command = `repstopdf --outfile="${pdf}" "${name}.eps"`
        for (const system of [
          `runsystem(${command})...executed.`,
          `system(${command}) executed.`,
        ]) {
          expect(
            errorsWith(
              '',
              `Package epstopdf Info: Source file: <${name}.eps>`,
              '(epstopdf)                    size: 125 bytes',
              `(epstopdf)             Command: <${command}>`,
              '(epstopdf)             \\includegraphics on input line 1.',
              system,
              '',
              `<${pdf}, id=1, 100.375pt x 20.075pt>`,
              `File: ${pdf} Graphic file (type pdf)`,
              `<use ${pdf}>`,
              `Package pdftex.def Info: ${pdf}  used on input line 1.`,
              '(pdftex.def)             Requested size: 100.4pt x 20.1pt.',
              ` [1] <./${pdf}`,
              '',
              `pdfTeX warning: pdflatex (file ./${pdf}): PDF inclusion: no page (1)`,
              `>] [2 <./${pdf}>]`
            )
          ).to.deep.equal(afterChapterOne)
        }
      })
    }

    it('should read a file name with a pair of brackets', function () {
      const { errors, files } = new LatexLogParser(
        [
          'This is pdfTeX',
          '(./main (1).tex (./chapters/one (copy).tex',
          ...undefinedAt(2),
          ') (./a(b).sty) (./old (2)/two.tex',
          ...undefinedAt(3),
          ') (/usr/share/texmf/x (y)',
          ')',
          ...undefinedAt(9),
          ')',
        ].join('\n')
      ).parse()
      expect(errors.map(x => [x.file, x.line])).to.deep.equal([
        ['./chapters/one (copy).tex', 2],
        ['./old (2)/two.tex', 3],
        ['./main (1).tex', 9],
      ])
      expect(files[0].files.map(x => x.path)).to.include('./a(b).sty')
    })

    it('should list an error in the code of a Lua command', function () {
      expect(
        errorsWith(
          '[\\directlua]:1: attempt to perform arithmetic on a nil value (local',
          'stack traceback:',
          "\t[C]: in function 'error'",
          '\t[\\directlua]:1: in main chunk.',
          ...luaError(2, '\\directlua{local x = nil + 1}'),
          // A mistake in the code itself has no traceback
          "[\\directlua]:1: unexpected symbol near '='.",
          ...luaError(4, '\\directlua{x = = 3}'),
          '[1]',
          '[string "my chunk"]:3: named',
          'stack traceback:',
          '\t[string "my chunk"]:3: in main chunk.',
          ...luaError(6, '\\directlua name{my chunk}{')
        )
      ).to.deep.equal([
        [
          './chapters/one.tex',
          2,
          'Lua error: attempt to perform arithmetic on a nil value (local',
        ],
        ['./chapters/one.tex', 4, "Lua error: unexpected symbol near '='."],
        ['./chapters/one.tex', 6, 'Lua error: named'],
        ...afterChapterOne,
      ])
    })

    it('should list an error in a Lua file with the line in that file', function () {
      expect(
        errorsWith(
          "./code/calc.lua:2: attempt to index a nil value (field 'y')",
          'stack traceback:',
          "\t./code/calc.lua:2: in function 'f'",
          '\t[\\directlua]:1: in main chunk.',
          ...luaError(3, '\\directlua{f({})}'),
          "calc.lua:3: unexpected symbol near 'end'",
          'stack traceback:',
          "\t[C]: in function 'dofile'",
          '\t[\\directlua]:1: in main chunk.',
          ...luaError(5, "\\directlua{dofile('calc.lua')}")
        )
      ).to.deep.equal([
        [
          './code/calc.lua',
          2,
          "Lua error: attempt to index a nil value (field 'y')",
        ],
        ['calc.lua', 3, "Lua error: unexpected symbol near 'end'"],
        ...afterChapterOne,
      ])
    })

    it("should show a Lua error in a package's file where it was used", function () {
      for (const file of [
        '/usr/share/texlive/texmf-dist/tex/luatex/a/a.lua',
        '...share/texlive/texmf-dist/tex/luatex/long/long.lua',
      ]) {
        expect(
          errorsWith(
            `${file}:12: no value`,
            'stack traceback:',
            `\t${file}:12: in main chunk.`,
            ...luaError(3, '\\usefunction')
          )
        ).to.deep.equal([
          ['./chapters/one.tex', 3, 'Lua error: no value'],
          ...afterChapterOne,
        ])
      }
    })

    it('should list a Lua error that does not say where it is', function () {
      expect(
        errorsWith(
          'plain words',
          'stack traceback:',
          "\t[C]: in function 'error'",
          ...luaError(1, "\\directlua{error('plain words', 0)}"),
          'stack traceback:',
          "\t[C]: in function 'error'",
          ...luaError(2, '\\directlua{error()}')
        )
      ).to.deep.equal([
        ['./chapters/one.tex', 1, 'Lua error: plain words'],
        ['./chapters/one.tex', 2, 'Lua error'],
        ...afterChapterOne,
      ])
    })

    it('should not take other lines about Lua files for errors', function () {
      expect(
        errorsWith(
          '',
          'Lua module: ./calc.lua:2: loaded',
          '',
          ...undefinedAt(4)
        )
      ).to.deep.equal([
        ['./chapters/one.tex', 4, 'Undefined control sequence.'],
        ...afterChapterOne,
      ])
    })

    it('should read a file name with more than one pair of brackets without swallowing the next file', function () {
      const { errors } = new LatexLogParser(
        [
          'This is pdfTeX',
          '(./main (1).tex (./old (2)/one (copy).tex',
          ...undefinedAt(2),
          ') (./chapters/a (1) (2).tex',
          ...undefinedAt(3),
          ') (./old (2) (./nested.tex',
          ...undefinedAt(4),
          '))',
          ...undefinedAt(9),
          ')',
        ].join('\n')
      ).parse()
      expect(errors.map(x => [x.file, x.line])).to.deep.equal([
        ['./old (2)/one (copy).tex', 2],
        ['./chapters/a (1) (2).tex', 3],
        ['./nested.tex', 4],
        ['./main (1).tex', 9],
      ])
    })

    it('should read Hindi file names with spaces and brackets', function () {
      const { errors } = new LatexLogParser(
        [
          'This is XeTeX',
          '(./मुख्य.tex (./मेरा अध्याय/एक (कॉपी).tex',
          ...undefinedAt(4),
          ')',
          ...undefinedAt(9),
          ')',
        ].join('\n')
      ).parse()
      expect(errors.map(x => [x.file, x.line])).to.deep.equal([
        ['./मेरा अध्याय/एक (कॉपी).tex', 4],
        ['./मुख्य.tex', 9],
      ])
    })

    it('should parse a Lua error right after a page marker or a file name with brackets', function () {
      expect(
        errorsWith(
          '',
          '[1] ./code/calc.lua:2: boom',
          'stack traceback:',
          '\t./code/calc.lua:2: in main chunk.',
          ...luaError(3, '\\directlua{f()}'),
          '[2] /usr/local/texlive/2026/texmf-dist/tex/luatex/a/a.lua:12: no value',
          'stack traceback:',
          '\t/usr/local/texlive/2026/texmf-dist/tex/luatex/a/a.lua:12: in main chunk.',
          ...luaError(4, '\\usefunction')
        )
      ).to.deep.equal([
        ['./code/calc.lua', 2, 'Lua error: boom'],
        ['./chapters/one.tex', 4, 'Lua error: no value'],
        ...afterChapterOne,
      ])

      const { errors } = new LatexLogParser(
        [
          'This is LuaHBTeX',
          '(./main.tex',
          '(./chapters/one (copy).tex./code/calc.lua:2: boom',
          'stack traceback:',
          '\t./code/calc.lua:2: in main chunk.',
          ...luaError(1, '\\directlua{f()}'),
          ...undefinedAt(2),
          ')',
          '(./chapters/two (copy).texplain words',
          'stack traceback:',
          "\t[C]: in function 'error'",
          ...luaError(1, "\\directlua{error('plain words', 0)}"),
          ...undefinedAt(3),
          ')',
          ')',
        ].join('\n')
      ).parse()
      expect(errors.map(x => [x.file, x.line, x.message])).to.deep.equal([
        ['./code/calc.lua', 2, 'Lua error: boom'],
        ['./chapters/one (copy).tex', 2, 'Undefined control sequence.'],
        ['./chapters/two (copy).tex', 1, 'Lua error: plain words'],
        ['./chapters/two (copy).tex', 3, 'Undefined control sequence.'],
      ])
    })

    it('should not let a box message without a blank line swallow the next message', function () {
      const { errors, warnings, typesetting } = new LatexLogParser(
        [
          'This is LuaHBTeX',
          '(./main.tex',
          'Overfull \\vbox (12.0pt too high) detected at line 10',
          'Underfull \\vbox (badness 10000) detected at line 12',
          'Missing character: There is no अ (U+0905) in font nullfont!',
          '[\\directlua]:1: oops',
          'stack traceback:',
          '\t[\\directlua]:1: in main chunk.',
          ...luaError(15, '\\directlua{error("oops")}'),
          ')',
        ].join('\n')
      ).parse()
      expect(typesetting).to.have.length(2)
      expect(warnings).to.have.length(1)
      expect(errors.map(x => [x.file, x.line, x.message])).to.deep.equal([
        ['./main.tex', 15, 'Lua error: oops'],
      ])
    })

    it('should parse the out-of-memory and unreadable main file messages', function () {
      for (const msg of [
        'Compile stopped, it ran out of memory (it may use 1536 MB).',
        'LaTeX cannot read a main file with the name 100%.tex. Rename it without the characters $ % ~ \\ " and `, and without & or - at the start.',
      ]) {
        const { errors } = new LatexLogParser(
          `\n\n! LaTeX Error: ${msg}\n\n`
        ).parse()
        expect(errors.map(x => [x.file, x.line, x.message])).to.deep.equal([
          [undefined, null, `LaTeX Error: ${msg}`],
        ])
      }
    })

    it('should stay fast on long lines without catastrophic backtracking', function () {
      const start = Date.now()
      new LatexLogParser(
        [
          'This is LuaHBTeX',
          'pdfTeX warning: ' + '(file '.repeat(20000),
          'a'.repeat(100000) + ']:1: boom',
          '[string "' + 'a'.repeat(100000) + ']:1: boom',
          '(./dir/' + 'a '.repeat(20000) + ')',
        ].join('\n')
      ).parse()
      expect(Date.now() - start).to.be.below(1000)
    })
  })
})

function readLog(filename) {
  return fs.readFileSync(path.resolve(__dirname, fixturePath + filename), {
    encoding: 'utf8',
    flag: 'r',
  })
}

function parseLatexLog(filename, opts = {}) {
  const log = readLog(filename)
  const parser = new LatexLogParser(log, opts)
  return parser.parse()
}
