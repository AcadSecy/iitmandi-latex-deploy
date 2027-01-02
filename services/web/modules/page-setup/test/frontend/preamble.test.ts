import { expect } from 'chai'
import {
  applyPageSetup,
  documentBodyStart,
  ensurePackage,
  hasPageSetup,
  lineChanges,
  maskComments,
  readPageSetup,
  splitList,
} from '../../frontend/js/preamble'

const BODY = '\\begin{document}\nHello\n\\end{document}\n'

function doc(preamble: string) {
  return `${preamble}\n${BODY}`
}

function applyChanges(
  text: string,
  changes: { from: number; to: number; insert: string }[]
) {
  // apply from the end so that earlier offsets stay valid
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, change.from) + change.insert + text.slice(change.to)
  }
  return text
}

describe('Page setup preamble', function () {
  describe('maskComments', function () {
    it('blanks comments and keeps offsets', function () {
      const text = 'a % comment\n\\% kept % gone'
      const masked = maskComments(text)
      expect(masked).to.have.length(text.length)
      expect(masked).to.equal('a          \n\\% kept       ')
    })
  })

  describe('splitList', function () {
    it('splits at top-level commas only', function () {
      expect(splitList(' a4paper, margin={1in,2in} ,12pt,')).to.deep.equal([
        'a4paper',
        'margin={1in,2in}',
        '12pt',
      ])
    })
  })

  describe('hasPageSetup', function () {
    it('leaves slides and posters alone', function () {
      expect(hasPageSetup('article')).to.equal(true)
      expect(hasPageSetup('iitmandi-thesis')).to.equal(true)
      expect(hasPageSetup('beamer')).to.equal(false)
      expect(hasPageSetup('tikzposter')).to.equal(false)
    })
  })

  describe('readPageSetup', function () {
    it('is null for a file that is not a main file', function () {
      expect(readPageSetup('\\section{Intro}\nText')).to.equal(null)
      expect(readPageSetup('\\chapter{One}\n\\begin{document}')).to.equal(null)
    })

    it('reports the class defaults when nothing is set', function () {
      const info = readPageSetup(doc('\\documentclass{article}'))
      expect(info).to.deep.equal({
        documentClass: 'article',
        setup: {
          fontSize: null,
          paper: null,
          margin: null,
          spacing: null,
          font: null,
        },
        fontEditable: true,
      })
    })

    it('reads class options, geometry and spacing', function () {
      const info = readPageSetup(
        doc(
          [
            '\\documentclass[12pt, a4paper]{report}',
            '\\usepackage[margin=2.5cm]{geometry}',
            '\\usepackage{setspace}',
            '\\doublespacing',
            '\\usepackage{mathptmx}',
          ].join('\n')
        )
      )
      expect(info?.setup).to.deep.equal({
        fontSize: '12pt',
        paper: 'a4paper',
        margin: '2.5cm',
        spacing: 'double',
        font: 'times',
      })
    })

    it('ignores commented-out settings', function () {
      const info = readPageSetup(
        doc(
          [
            '% \\documentclass[12pt]{book}',
            '\\documentclass{article} % [11pt]',
            '%\\doublespacing',
          ].join('\n')
        )
      )
      expect(info?.documentClass).to.equal('article')
      expect(info?.setup.fontSize).to.equal(null)
      expect(info?.setup.spacing).to.equal(null)
    })

    it('treats equal sides as one margin and different ones as custom', function () {
      const even = readPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[left=2cm,right=2cm,top=2cm,bottom=2cm]{geometry}'
        )
      )
      expect(even?.setup.margin).to.equal('2cm')
      const uneven = readPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[letterpaper,top=2cm,bottom=2cm,left=3cm,right=3cm,marginparwidth=1.75cm]{geometry}'
        )
      )
      expect(uneven?.setup.margin).to.equal('custom')
      expect(uneven?.setup.paper).to.equal('letterpaper')
    })

    it('reads spacing from setspace options, \\linespread and \\setstretch', function () {
      const read = (preamble: string) =>
        readPageSetup(doc(`\\documentclass{article}\n${preamble}`))?.setup
          .spacing
      expect(read('\\usepackage[onehalfspacing]{setspace}')).to.equal('onehalf')
      expect(read('\\linespread{1.6}')).to.equal('custom')
      expect(read('\\usepackage{setspace}\\setstretch{1}')).to.equal('single')
      expect(read('\\renewcommand{\\baselinestretch}{1.5}')).to.equal('custom')
    })

    it('does not offer to change fonts set with fontspec', function () {
      const info = readPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage{fontspec}\n\\setmainfont{Arial}'
        )
      )
      expect(info?.setup.font).to.equal('custom')
      expect(info?.fontEditable).to.equal(false)
    })

    it('does not offer to change fonts set with polyglossia and \\newfontfamily', function () {
      const info = readPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage{polyglossia}\n\\setotherlanguage{hindi}\n\\newfontfamily\\devanagarifont[Script=Devanagari]{Mangal}'
        )
      )
      expect(info?.setup.font).to.equal('custom')
      expect(info?.fontEditable).to.equal(false)
    })

    it('does not offer to change fonts set with babel and \\babelfont', function () {
      const info = readPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[hindi,bidi=basic]{babel}\n\\babelfont{rm}{Noto Sans Devanagari}'
        )
      )
      expect(info?.setup.font).to.equal('custom')
      expect(info?.fontEditable).to.equal(false)
    })

    it('still allows font changes when polyglossia is only in a comment or babel has no \\babelfont', function () {
      expect(
        readPageSetup(
          doc(
            '\\documentclass{article}\n% \\usepackage{polyglossia}\n\\usepackage[english]{babel}'
          )
        )?.fontEditable
      ).to.equal(true)
    })

    it('leaves polyglossia and \\newfontfamily intact when changing spacing', function () {
      const before = doc(
        '\\documentclass{article}\n\\usepackage{polyglossia}\n\\setotherlanguage{hindi}\n\\newfontfamily\\devanagarifont[Script=Devanagari]{Mangal}'
      )
      const after = applyPageSetup(before, { spacing: 'double' })
      expect(after).to.contain('\\usepackage{polyglossia}')
      expect(after).to.contain(
        '\\newfontfamily\\devanagarifont[Script=Devanagari]{Mangal}'
      )
      expect(after).to.contain('\\doublespacing')
    })

    it('recognises the sans-serif Helvetica setup', function () {
      const info = readPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[scaled]{helvet}\n\\renewcommand\\familydefault{\\sfdefault}'
        )
      )
      expect(info?.setup.font).to.equal('helvetica')
    })
  })

  describe('applyPageSetup', function () {
    it('changes line spacing from single to double', function () {
      const before = doc(
        '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{setspace}\n\\singlespacing\n\\usepackage{hyperref}'
      )
      const after = applyPageSetup(before, { spacing: 'double' })
      expect(after).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{setspace}\n\\doublespacing\n\\usepackage{hyperref}'
        )
      )
      expect(readPageSetup(after)?.setup.spacing).to.equal('double')
    })

    it('loads setspace when it is missing', function () {
      const after = applyPageSetup(
        doc('\\documentclass{article}\n\\usepackage{amsmath}\n\\title{T}'),
        { spacing: 'onehalf' }
      )
      expect(after).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{setspace}\n\\onehalfspacing\n\\title{T}'
        )
      )
    })

    it('replaces \\linespread and setspace options', function () {
      const after = applyPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[doublespacing]{setspace}\n\\linespread{1.3} % wide'
        ),
        { spacing: 'single' }
      )
      expect(after).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{setspace}\n\\singlespacing\n% wide'
        )
      )
    })

    it('keeps a comment after a setting that it removes', function () {
      for (const [setting, change] of [
        ['\\usepackage[margin=2cm]{geometry}', { margin: null }],
        ['\\usepackage[\n  margin=2cm\n]{geometry}', { margin: null }],
        ['\\linespread{1.3}', { spacing: null }],
        ['\\usepackage{mathptmx}', { font: null }],
      ] as const) {
        const before = doc(
          `\\documentclass{article}\n${setting} % 5\\% off\n\\title{T}`
        )
        expect(applyPageSetup(before, change)).to.equal(
          before.replace(`${setting} `, '')
        )
      }
    })

    it('removes the spacing setting for the template default', function () {
      const after = applyPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage{setspace}\n\\doublespacing'
        ),
        { spacing: null }
      )
      expect(after).to.equal(
        doc('\\documentclass{article}\n\\usepackage{setspace}')
      )
    })

    it('sets font size and paper as class options', function () {
      expect(
        applyPageSetup(doc('\\documentclass{article}'), {
          fontSize: '12pt',
          paper: 'a4paper',
        })
      ).to.equal(doc('\\documentclass[12pt,a4paper]{article}'))
      expect(
        applyPageSetup(doc('\\documentclass[11pt, twocolumn]{article}'), {
          fontSize: '10pt',
        })
      ).to.equal(doc('\\documentclass[twocolumn, 10pt]{article}'))
      expect(
        applyPageSetup(doc('\\documentclass[12pt]{article}'), {
          fontSize: null,
        })
      ).to.equal(doc('\\documentclass{article}'))
    })

    it('moves the paper size out of geometry into the class options', function () {
      const after = applyPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[letterpaper,margin=2cm]{geometry}'
        ),
        { paper: 'a4paper' }
      )
      expect(after).to.equal(
        doc(
          '\\documentclass[a4paper]{article}\n\\usepackage[margin=2cm]{geometry}'
        )
      )
    })

    it('adds geometry without options so that it never clashes with the class', function () {
      const after = applyPageSetup(
        doc('\\documentclass{iitmandi-thesis}\n\\usepackage{amsmath}'),
        { margin: '2.5cm' }
      )
      expect(after).to.equal(
        doc(
          '\\documentclass{iitmandi-thesis}\n\\usepackage{amsmath}\n\\usepackage{geometry}\n\\geometry{margin=2.5cm}'
        )
      )
      expect(readPageSetup(after)?.setup.margin).to.equal('2.5cm')
    })

    it('replaces every margin option in an existing geometry', function () {
      const after = applyPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage[letterpaper,top=2cm,bottom=2cm,left=3cm,right=3cm,marginparwidth=1.75cm]{geometry}'
        ),
        { margin: '1in' }
      )
      expect(after).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage[letterpaper,margin=1in,marginparwidth=1.75cm]{geometry}'
        )
      )
    })

    it('updates \\geometry when geometry was loaded bare', function () {
      const after = applyPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage{geometry}\n\\geometry{a4paper}\n\\geometry{left=1cm}'
        ),
        { margin: '2cm' }
      )
      expect(after).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{geometry}\n\\geometry{a4paper,margin=2cm}'
        )
      )
    })

    it('keeps new lines next to the commands they belong with', function () {
      const after = applyPageSetup(
        doc('\\documentclass{article}\n\\usepackage{amsmath}\n\\title{T}'),
        { margin: '2cm', spacing: 'double', font: 'times' }
      )
      expect(after).to.equal(
        doc(
          [
            '\\documentclass{article}',
            '\\usepackage{amsmath}',
            '\\usepackage{geometry}',
            '\\geometry{margin=2cm}',
            '\\usepackage{setspace}',
            '\\doublespacing',
            '\\usepackage{mathptmx}',
            '\\title{T}',
          ].join('\n')
        )
      )
    })

    it('removes a geometry left with nothing to do', function () {
      const after = applyPageSetup(
        doc(
          '\\documentclass{article}\n\\usepackage{geometry}\n\\geometry{margin=2cm}\n\\usepackage{amsmath}'
        ),
        { margin: null }
      )
      expect(after).to.equal(
        doc('\\documentclass{article}\n\\usepackage{amsmath}')
      )
    })

    it('switches between Times and Helvetica', function () {
      const times = applyPageSetup(
        doc('\\documentclass{article}\n\\usepackage{amsmath,times}'),
        { font: 'helvetica' }
      )
      expect(times).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage[scaled=0.92]{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}'
        )
      )
      expect(readPageSetup(times)?.setup.font).to.equal('helvetica')
      const back = applyPageSetup(times, { font: 'times' })
      expect(back).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{mathptmx}'
        )
      )
      expect(applyPageSetup(back, { font: null })).to.equal(
        doc('\\documentclass{article}\n\\usepackage{amsmath}')
      )
    })

    it('leaves custom settings alone', function () {
      const before = doc(
        '\\documentclass{article}\n\\usepackage[left=1cm,right=2cm]{geometry}\n\\linespread{1.3}'
      )
      expect(
        applyPageSetup(before, { margin: 'custom', spacing: 'custom' })
      ).to.equal(before)
    })

    it('keeps geometry options it does not manage', function () {
      expect(
        applyPageSetup(
          doc(
            '\\documentclass{article}\n\\usepackage[left=3cm,bindingoffset=5mm,includefoot,headheight=15pt]{geometry}'
          ),
          { margin: '2cm' }
        )
      ).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage[margin=2cm,bindingoffset=5mm,includefoot,headheight=15pt]{geometry}'
        )
      )
    })

    it('keeps the lines and comments of a multi-line option list', function () {
      const before = doc(
        [
          '\\documentclass[',
          '  11pt, % body text',
          '  twoside % for binding',
          ']{article}',
          '\\usepackage[',
          '  a4paper,',
          '  left=3cm, % for binding',
          '  right=2cm,',
          '  % bindingoffset=5mm,',
          '  includefoot % page numbers',
          ']{geometry}',
        ].join('\n')
      )
      expect(applyPageSetup(before, { margin: '2cm' })).to.equal(
        before.replace('left=3cm', 'margin=2cm').replace('  right=2cm,\n', '')
      )
      expect(applyPageSetup(before, { fontSize: '12pt' })).to.equal(
        before
          .replace('  11pt, % body text', '   % body text')
          .replace('twoside', 'twoside,12pt')
      )
      expect(applyPageSetup(before, { margin: null })).to.equal(
        before.replace('left=3cm,', '').replace('  right=2cm,\n', '')
      )
    })

    it('keeps commented-out options when it removes geometry', function () {
      for (const command of [
        '\\usepackage[\n  margin=2cm,\n  % includefoot,\n]{geometry}',
        '\\usepackage{geometry}\n\\geometry{\n  margin=2cm,\n  % includefoot,\n}',
      ]) {
        const before = doc(`\\documentclass{article}\n${command}`)
        expect(applyPageSetup(before, { margin: null })).to.equal(
          doc('\\documentclass{article}\n% includefoot,')
        )
      }
    })

    it('keeps geometry loaded when the body uses it', function () {
      const before =
        '\\documentclass{article}\n\\usepackage[margin=2cm]{geometry}\n\\begin{document}\n\\newgeometry{left=4cm}\n\\end{document}\n'
      expect(applyPageSetup(before, { margin: null })).to.equal(
        before.replace('[margin=2cm]', '')
      )
    })

    for (const own of [
      '\\setlength{\\textwidth}{6.5in}\n\\addtolength\\oddsidemargin{-1in}',
      '\\textwidth=6.5in\n\\hoffset -1in',
      '\\usepackage{fullpage}',
    ]) {
      it(`reports and keeps margins set with ${own.split('\n')[0]}`, function () {
        const bare = doc(`\\documentclass{article}\n${own}\n\\title{T}`)
        expect(readPageSetup(bare)?.setup.margin).to.equal('custom')
        const after = applyPageSetup(bare, { margin: '2cm' })
        // lengths set after \geometry would win over it
        expect(after).to.equal(
          bare.replace(
            '\\begin{document}',
            '\\usepackage{geometry}\n\\geometry{margin=2cm}\n\\begin{document}'
          )
        )
        expect(readPageSetup(after)?.setup.margin).to.equal('2cm')
        // the template default is what the document itself sets
        expect(applyPageSetup(bare, { margin: null })).to.equal(bare)
        expect(applyPageSetup(after, { margin: null })).to.equal(bare)

        const loaded = doc(
          `\\documentclass{article}\n\\usepackage[margin=1in,includefoot]{geometry}\n${own}\n\\title{T}`
        )
        expect(readPageSetup(loaded)?.setup.margin).to.equal('custom')
        const changed = applyPageSetup(loaded, { margin: '2cm' })
        expect(changed).to.equal(
          loaded
            .replace('margin=1in,', '')
            .replace(
              '\\begin{document}',
              '\\geometry{margin=2cm}\n\\begin{document}'
            )
        )
        expect(applyPageSetup(changed, { margin: '3cm' })).to.equal(
          changed.replace('2cm', '3cm')
        )
      })
    }

    it('does not write a margin into a length, a conditional or a macro', function () {
      for (const own of [
        '\\setlength{\\textwidth}\n  {15cm}',
        '\\addtolength{\\textwidth}% wider\n{2cm}',
        '\\ifdefined\\foo\n\\textwidth=10cm\n\\fi',
        '\\textwidth=10cm \\newcommand{\\z}{\nZ}',
      ]) {
        const after = applyPageSetup(doc(`\\documentclass{article}\n${own}`), {
          margin: '2cm',
        })
        expect(after).to.contain(own)
        expect(after).to.contain('\\geometry{margin=2cm}\n\\begin{document}')
      }
    })

    it('ignores lengths that are only used or set inside a macro', function () {
      const before = doc(
        '\\documentclass{article}\n\\newcommand{\\wide}{\n\\setlength{\\textwidth}{7in}\n}\n\\newcommand{\\fig}{\\rule{0.5\\textwidth}{1pt}}\n\\setlength{\\parindent}{0pt}'
      )
      expect(readPageSetup(before)?.setup.margin).to.equal(null)
    })

    it('ignores settings in a comment environment', function () {
      for (const begin of ['\\begin{comment}', '\\begin {comment}']) {
        const old = `${begin}\n\\usepackage[margin=3cm]{geometry}\n\\end{comment}`
        const before = doc(`\\documentclass{article}\n${old}`)
        expect(readPageSetup(before)?.setup.margin).to.equal(null)
        expect(applyPageSetup(before, { margin: '2cm' })).to.contain(old)
      }
    })

    it('stays in the preamble when \\begin{document} is on the same line', function () {
      expect(
        applyPageSetup('\\documentclass{article}\\begin{document}\nHi\n', {
          margin: '2cm',
        })
      ).to.equal(
        '\\documentclass{article}\n\\usepackage{geometry}\n\\geometry{margin=2cm}\n\\begin{document}\nHi\n'
      )
    })

    it('changes nothing when no setting is changed', function () {
      const before = doc(
        '\\documentclass[ 11pt ,twoside]{article}\n\\usepackage[ left=1cm ]{geometry}'
      )
      expect(applyPageSetup(before, {})).to.equal(before)
    })

    it('never touches the document body', function () {
      const before =
        '\\documentclass{article}\n\\begin{document}\n\\doublespacing\n\\geometry{margin=1cm}\n\\end{document}\n'
      const after = applyPageSetup(before, {
        spacing: 'single',
        margin: '2cm',
      })
      expect(after.slice(after.indexOf('\\begin{document}'))).to.equal(
        before.slice(before.indexOf('\\begin{document}'))
      )
    })
  })

  describe('fonts with XeLaTeX and LuaLaTeX', function () {
    const plain = doc('\\documentclass{article}\n\\usepackage{graphicx}')

    for (const compiler of ['xelatex', 'lualatex']) {
      for (const font of ['times', 'helvetica'] as const) {
        it(`${font} with ${compiler}: written, read again and taken out`, function () {
          const after = applyPageSetup(plain, { font }, compiler)
          expect(after).to.contain(
            font === 'times' ? '{texgyretermes}' : '{texgyreheros}'
          )
          expect(after).not.to.match(/mathptmx|helvet\}/)
          const info = readPageSetup(after)
          expect(info?.setup.font).to.equal(font)
          expect(info?.fontEditable).to.equal(true)
          expect(applyPageSetup(after, { font: null }, compiler)).to.equal(
            plain
          )
          // and from the one to the other
          const other = font === 'times' ? 'helvetica' : 'times'
          expect(applyPageSetup(after, { font: other }, compiler)).to.equal(
            applyPageSetup(plain, { font: other }, compiler)
          )
        })
      }
    }

    it('keeps the packages for pdfLaTeX', function () {
      for (const compiler of [undefined, 'pdflatex', 'latex']) {
        expect(applyPageSetup(plain, { font: 'times' }, compiler)).to.contain(
          '\\usepackage{mathptmx}'
        )
        expect(
          applyPageSetup(plain, { font: 'helvetica' }, compiler)
        ).to.contain('{helvet}')
      }
    })

    it("leaves the author's own fontspec alone", function () {
      const own = doc(
        '\\documentclass{article}\n\\usepackage{fontspec}\n\\setmainfont{Lohit Devanagari}'
      )
      expect(readPageSetup(own)?.fontEditable).to.equal(false)
      const sans = doc(
        '\\documentclass{article}\n\\usepackage{fontspec}\n\\setsansfont{Arial}'
      )
      expect(readPageSetup(sans)?.fontEditable).to.equal(false)
      // also where a font for Hindi was added after the dialog
      const times = applyPageSetup(plain, { font: 'times' }, 'xelatex')
      const hindi = times.replace(
        '\\begin{document}',
        '\\newfontfamily\\hindifont{Lohit Devanagari}\n\\begin{document}'
      )
      expect(readPageSetup(hindi)?.fontEditable).to.equal(false)
    })

    // Changing the font would take out a line that something still needs, or
    // one that the author chose
    for (const line of [
      '\\setsansfont[Scale=0.9]{texgyreheros}',
      '\\setmonofont{texgyrecursor}',
      '\\newfontface\\titlefont{texgyreadventor}',
      '\\usepackage[no-math]{fontspec}',
    ]) {
      it(`keeps the font as it is after ${line} was added`, function () {
        const times = applyPageSetup(plain, { font: 'times' }, 'xelatex')
        const own = times.replace(
          '\\begin{document}',
          `${line}\n\\begin{document}`
        )
        expect(own).not.to.equal(times)
        expect(readPageSetup(own)?.fontEditable).to.equal(false)
      })
    }

    it('keeps the same font with other options', function () {
      const own = doc(
        '\\documentclass{article}\n\\usepackage{fontspec}\n\\setmainfont[Ligatures=TeX]{texgyretermes}'
      )
      expect(readPageSetup(own)?.fontEditable).to.equal(false)
    })
  })

  describe('definitions and conditionals', function () {
    const DEFINITIONS = [
      '\\documentclass{article}',
      '\\usepackage{setspace}',
      '\\AtBeginEnvironment{quote}{\\singlespacing}',
      '\\newenvironment{tight}{%',
      '  \\singlespacing',
      '}{}',
    ]

    it('leaves commands inside a definition or a hook alone', function () {
      const text = doc(DEFINITIONS.join('\n'))
      expect(readPageSetup(text)!.setup.spacing).to.equal(null)
      expect(applyPageSetup(text, { spacing: 'double' })).to.equal(
        doc(
          [
            ...DEFINITIONS.slice(0, 2),
            '\\doublespacing',
            ...DEFINITIONS.slice(2),
          ].join('\n')
        )
      )
    })

    it('adds lines after a definition or a conditional, not inside', function () {
      for (const block of [
        '\\newcommand{\\maths}{%\n  \\usepackage{amsmath}%\n}',
        '\\newif\\ifdraft\n\\ifdraft\n\\usepackage{lineno}\n\\fi',
        '\\ifPDFTeX\n  \\usepackage[T1]{fontenc}\n\\else\n  \\usepackage{fontspec}\n\\fi',
      ]) {
        const preamble = `\\documentclass{article}\n${block}`
        expect(applyPageSetup(doc(preamble), { margin: '2cm' })).to.equal(
          doc(`${preamble}\n\\usepackage{geometry}\n\\geometry{margin=2cm}`)
        )
      }
    })

    it('does not count on a package that a conditional loads', function () {
      const preamble =
        '\\documentclass{article}\n\\ifdefined\\draft\n\\usepackage{graphicx}\n\\fi'
      expect(ensurePackage(doc(preamble), 'graphicx')).to.equal(
        doc(`${preamble}\n\\usepackage{graphicx}`)
      )
    })

    it("uses memoir's own line spacing commands", function () {
      const after = applyPageSetup(doc('\\documentclass{memoir}'), {
        spacing: 'double',
      })
      expect(after).to.equal(doc('\\documentclass{memoir}\n\\DoubleSpacing'))
      expect(readPageSetup(after)!.setup.spacing).to.equal('double')
    })

    it('is not confused by \\let aliasing a conditional', function () {
      const preamble =
        '\\documentclass{article}\n\\let\\ifdraft\\iftrue\n\\ifPDFTeX\n  \\usepackage{graphicx}\n\\fi'
      expect(ensurePackage(doc(preamble), 'graphicx')).to.equal(
        doc(`${preamble}\n\\usepackage{graphicx}`)
      )
      expect(applyPageSetup(doc(preamble), { margin: '2cm' })).to.equal(
        doc(`${preamble}\n\\usepackage{geometry}\n\\geometry{margin=2cm}`)
      )
    })

    it('loads setspace and geometry unconditionally when only a conditional loads them', function () {
      const setspacePreamble =
        '\\documentclass{article}\n\\ifdefined\\draft\n  \\usepackage{setspace}\n\\fi'
      expect(
        applyPageSetup(doc(setspacePreamble), { spacing: 'double' })
      ).to.equal(
        doc(`${setspacePreamble}\n\\usepackage{setspace}\n\\doublespacing`)
      )
      const geometryPreamble =
        '\\documentclass{article}\n\\ifdefined\\draft\n  \\usepackage{geometry}\n\\fi'
      expect(applyPageSetup(doc(geometryPreamble), { margin: '2cm' })).to.equal(
        doc(
          `${geometryPreamble}\n\\usepackage{geometry}\n\\geometry{margin=2cm}`
        )
      )
      const geometryOptPreamble =
        '\\documentclass{article}\n\\ifdefined\\draft\n  \\usepackage[margin=1in]{geometry}\n\\fi'
      expect(
        applyPageSetup(doc(geometryOptPreamble), { margin: '2cm' })
      ).to.equal(
        doc(
          '\\documentclass{article}\n\\ifdefined\\draft\n  \\usepackage{geometry}\n\\fi\n\\usepackage{geometry}\n\\geometry{margin=2cm}'
        )
      )
    })
  })

  describe('ensurePackage', function () {
    it('loads a missing package after the others', function () {
      expect(
        ensurePackage(
          doc('\\documentclass{article}\n\\usepackage{amsmath}\n\\title{T}'),
          'graphicx',
          ['graphics']
        )
      ).to.equal(
        doc(
          '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{graphicx}\n\\title{T}'
        )
      )
    })

    it('leaves a document that already loads it or an alternative', function () {
      for (const preamble of [
        '\\documentclass{article}\n\\usepackage[draft]{graphicx}',
        '\\documentclass{article}\n\\usepackage{amsmath,graphics}',
      ]) {
        expect(ensurePackage(doc(preamble), 'graphicx', ['graphics'])).to.equal(
          doc(preamble)
        )
      }
    })

    it('leaves files that are not main files', function () {
      expect(ensurePackage('\\section{A}', 'graphicx')).to.equal('\\section{A}')
    })
  })

  describe('documentBodyStart', function () {
    it('finds \\begin{document} after an unfinished \\let or \\newif', function () {
      for (const line of ['\\let\\foo=', '\\let\\foo', '\\newif']) {
        const text = `\\documentclass{article}\n${line}\n\\begin{document}\nx\n\\end{document}`
        expect(documentBodyStart(text), line).to.equal(
          text.indexOf('\\begin{document}')
        )
        expect(ensurePackage(text, 'graphicx'), line).to.equal(
          `\\documentclass{article}\n\\usepackage{graphicx}\n${line}\n\\begin{document}\nx\n\\end{document}`
        )
      }
      const inlineLet = '\\documentclass{article}\n\\let\\foo=\\begin{document}'
      expect(documentBodyStart(inlineLet)).to.equal(
        inlineLet.indexOf('\\begin{document}')
      )
    })

    it('keeps a same-line \\let assignment together', function () {
      const text =
        '\\documentclass{article}\n\\iffalse\n\\let\\foo=\\begin{document}\n\\fi\n\\begin{document}\nx\n\\end{document}'
      expect(documentBodyStart(text)).to.equal(text.lastIndexOf('\\begin'))
    })

    it('finds \\begin{document} outside comments', function () {
      const text =
        '\\documentclass{article}\n% \\begin{document}\n\\begin{document}\nx'
      expect(documentBodyStart(text)).to.equal(text.lastIndexOf('\\begin'))
      expect(documentBodyStart('no body')).to.equal(-1)
    })
  })

  describe('lineChanges', function () {
    it('changes only the lines that differ', function () {
      const before = 'a\nb\nc\nd\n'
      const after = 'a\nB\nc\nx\nd\n'
      const changes = lineChanges(before, after)
      expect(changes).to.deep.equal([
        { from: 2, to: 4, insert: 'B\n' },
        { from: 6, to: 6, insert: 'x\n' },
      ])
      expect(applyChanges(before, changes)).to.equal(after)
    })

    it('handles changes at the end of a text without a final newline', function () {
      for (const [before, after] of [
        ['a\nb', 'a'],
        ['a', 'a\nb'],
        ['a\nb', 'a\nc'],
        ['a\nb\nc', 'b'],
        ['', 'x'],
      ]) {
        expect(applyChanges(before, lineChanges(before, after))).to.equal(after)
      }
    })

    it('round-trips page setup edits', function () {
      const before = doc(
        '\\documentclass[11pt]{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage{graphicx}\n\\title{Report}'
      )
      const after = applyPageSetup(before, {
        fontSize: '12pt',
        margin: '2cm',
        spacing: 'double',
        font: 'times',
      })
      expect(applyChanges(before, lineChanges(before, after))).to.equal(after)
    })
  })
})
