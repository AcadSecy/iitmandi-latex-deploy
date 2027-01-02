import { expect } from 'chai'
import {
  applyPrintSetup,
  DEFAULT_PROOF,
  readPrintSetup,
  type PrintInfo,
  type PrintSetup,
} from '../../frontend/js/print-setup'
import { changedLines } from '../../frontend/js/changed-lines'

const doc = (documentClass: string, preamble = '') =>
  `${documentClass}\n${preamble}\\begin{document}\nHello.\n\\end{document}\n`
const read = (text: string, more?: string) =>
  readPrintSetup(text, more) as PrintInfo
const plain: PrintSetup = {
  twoSides: false,
  binding: 0,
  chaptersRight: false,
  proof: null,
}
const head = (text: string) => text.split('\\begin{document}')[0]

describe('print setup: reading', function () {
  it('knows what the classes do by themselves', function () {
    expect(read(doc('\\documentclass{report}')).setup).to.deep.equal(plain)
    expect(read(doc('\\documentclass{book}')).setup).to.deep.equal({
      ...plain,
      twoSides: true,
      chaptersRight: true,
    })
    expect(read(doc('\\documentclass{article}')).hasChapters).to.equal(false)
  })

  it('reads the options in use', function () {
    const { setup } = read(
      doc(
        '\\documentclass[twoside,openright]{report}',
        '\\usepackage[margin=2cm,bindingoffset=1.2cm]{geometry}\n'
      )
    )
    expect(setup).to.deep.equal({
      twoSides: true,
      binding: 12,
      chaptersRight: true,
      proof: null,
    })
    expect(
      read(doc('\\documentclass[BCOR=8mm,open=right]{scrreprt}')).setup
    ).to.include({ binding: 8, chaptersRight: true })
    expect(
      read(
        doc('\\documentclass{book}', '\\geometry{bindingoffset=\\mybinding}\n')
      ).setup.binding
    ).to.equal(null)
  })

  it('does not read comments', function () {
    expect(
      read(
        doc(
          '\\documentclass[12pt % twoside,\n]{report}',
          '% \\geometry{bindingoffset=1cm}\n'
        )
      ).setup
    ).to.deep.equal(plain)
  })

  it('says what cannot be set', function () {
    expect(readPrintSetup('\\chapter{One}')).to.equal('no-preamble')
    expect(readPrintSetup(doc('\\documentclass{beamer}'))).to.equal('own-pages')
    const text = applyPrintSetup(doc('\\documentclass{report}'), {
      ...plain,
      proof: DEFAULT_PROOF,
    })
    expect(
      readPrintSetup(text.replace('% End of the proofreading copy\n', ''))
    ).to.equal('broken-proof')
  })
})

describe('print setup: changing', function () {
  const bound: PrintSetup = {
    twoSides: true,
    binding: 12,
    chaptersRight: true,
    proof: null,
  }

  it('makes a bound book of a report', function () {
    expect(
      head(applyPrintSetup(doc('\\documentclass[12pt]{report}'), bound))
    ).to.equal(
      '\\documentclass[12pt,twoside,openright]{report}\n' +
        '% Room for the binding\n' +
        '\\usepackage{geometry}\n' +
        '\\geometry{margin=25mm,bindingoffset=12mm}\n'
    )
  })

  it('adds to the options that are there', function () {
    expect(
      head(
        applyPrintSetup(
          doc('\\documentclass{book}', '\\usepackage[margin=2cm]{geometry}\n'),
          bound
        )
      )
    ).to.equal(
      '\\documentclass{book}\n' +
        '\\usepackage[margin=2cm,bindingoffset=12mm]{geometry}\n'
    )
    // the last list wins, so it is the one to change
    expect(
      head(
        applyPrintSetup(
          doc(
            '\\documentclass{book}',
            '\\usepackage{geometry}\n\\geometry{left=3cm, right=2cm}\n'
          ),
          bound
        )
      )
    ).to.include('\\geometry{left=3cm, right=2cm, bindingoffset=12mm}')
  })

  it('uses the words of the KOMA classes', function () {
    expect(
      head(applyPrintSetup(doc('\\documentclass{scrreprt}'), bound))
    ).to.equal('\\documentclass[twoside,open=right,BCOR=12mm]{scrreprt}\n')
  })

  it('keeps the margins of a class that loads geometry', function () {
    const text = doc('\\documentclass{iitmandi-thesis}')
    expect(head(applyPrintSetup(text, bound))).to.include(
      '\\geometry{bindingoffset=12mm}'
    )
    const more = '\\RequirePackage[left=30mm]{geometry}'
    expect(read(doc('\\documentclass{report}'), more).losesMargins).to.equal(
      false
    )
  })

  it('comes after margins that were set by hand', function () {
    const text = head(
      applyPrintSetup(
        doc('\\documentclass{report}', '\\setlength{\\textwidth}{16cm}\n'),
        bound
      )
    )
    expect(text.indexOf('\\geometry')).to.be.greaterThan(
      text.indexOf('\\setlength')
    )
  })

  it('goes back to exactly what was there', function () {
    const documents = [
      doc('\\documentclass[12pt]{report}', '\\usepackage{amsmath}\n'),
      doc('\\documentclass{book}', '\\usepackage[margin=2cm]{geometry}\n'),
      doc('\\documentclass[\n  12pt, % large\n  a4paper\n]{report}'),
      doc('\\documentclass[paper=a4]{scrartcl}'),
      doc('\\documentclass{memoir}'),
      doc('\\documentclass{article}', '\\usepackage{geometry}\n'),
      doc('\\documentclass{iitmandi-thesis}', '\n% a note\n'),
    ]
    for (const text of documents) {
      const before = read(text).setup
      for (const wanted of [
        { ...plain, binding: 5 },
        bound,
        { ...bound, proof: DEFAULT_PROOF },
        { ...before, proof: { ...DEFAULT_PROOF, pictures: 'frames' as const } },
      ]) {
        const after = applyPrintSetup(text, wanted)
        const now = read(after)
        expect(now.setup).to.deep.equal({
          ...wanted,
          // without two sides the class decides, and it makes no difference
          chaptersRight: wanted.twoSides
            ? now.hasChapters && wanted.chaptersRight
            : now.setup.chaptersRight,
        })
        expect(applyPrintSetup(after, wanted), 'twice').to.equal(after)
        expect(applyPrintSetup(after, before), 'back').to.equal(text)
      }
    }
  })

  it('sees and takes out the two sides of the geometry package', function () {
    const text = doc(
      '\\documentclass{article}',
      '\\usepackage[\n  margin=2cm,\n  twoside\n]{geometry}\n'
    )
    expect(read(text).setup.twoSides).to.equal(true)
    expect(
      applyPrintSetup(text, { ...read(text).setup, twoSides: false })
    ).to.equal(
      doc(
        '\\documentclass{article}',
        '\\usepackage[\n  margin=2cm\n]{geometry}\n'
      )
    )
  })

  it('leaves nothing of a bound book on one side', function () {
    const text = doc('\\documentclass{report}')
    const book = applyPrintSetup(text, bound)
    expect(
      applyPrintSetup(book, { ...bound, twoSides: false, binding: 0 })
    ).to.equal(text)
  })

  it('writes only the chosen parts of the proofreading copy', function () {
    const text = applyPrintSetup(doc('\\documentclass{report}'), {
      ...plain,
      proof: {
        margin: false,
        spacing: true,
        numbers: false,
        pictures: 'colour',
      },
    })
    expect(head(text)).to.equal(
      '\\documentclass{report}\n' +
        '% Proofreading copy: take these lines away before the final print\n' +
        '\\usepackage{setspace}\n\\doublespacing\n' +
        '% End of the proofreading copy\n'
    )
    expect(
      applyPrintSetup(doc('\\documentclass{memoir}'), {
        ...read(doc('\\documentclass{memoir}')).setup,
        proof: DEFAULT_PROOF,
      })
    ).to.include('\\DoubleSpacing')
  })

  it('takes nothing for a copy without any part', function () {
    const text = doc('\\documentclass{report}')
    expect(
      applyPrintSetup(text, {
        ...plain,
        proof: {
          margin: false,
          spacing: false,
          numbers: false,
          pictures: 'colour',
        },
      })
    ).to.equal(text)
  })

  it('keeps lines that were changed by hand in the copy', function () {
    const text = applyPrintSetup(doc('\\documentclass{report}'), {
      ...plain,
      proof: DEFAULT_PROOF,
    }).replace('60mm', '70mm')
    const again = applyPrintSetup(text, {
      ...read(text).setup,
      twoSides: true,
    })
    expect(again).to.include('70mm')
  })

  it('leaves a binding that is no number until another one is chosen', function () {
    const text = doc(
      '\\documentclass{report}',
      '\\usepackage[bindingoffset=\\mybinding]{geometry}\n'
    )
    const { setup } = read(text)
    expect(applyPrintSetup(text, { ...setup, twoSides: true })).to.include(
      '\\mybinding'
    )
    expect(applyPrintSetup(text, { ...setup, binding: 8 })).to.include(
      '\\geometry{bindingoffset=8mm}'
    )
  })
})

describe('print setup: what changes', function () {
  it('lists the lines that go and come', function () {
    const before = doc('\\documentclass{report}')
    expect(
      changedLines(
        before,
        applyPrintSetup(before, { ...plain, twoSides: true })
      )
    ).to.deep.equal([
      { kind: 'gone', text: '\\documentclass{report}' },
      { kind: 'new', text: '\\documentclass[twoside]{report}' },
    ])
  })
})
