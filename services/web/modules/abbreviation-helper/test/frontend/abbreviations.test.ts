import { expect } from 'chai'
import { findAbbreviations } from '../../frontend/js/abbreviations'
import { longFormBefore, longFormIn } from '../../frontend/js/long-form'
import { readProse } from '../../frontend/js/prose'
import { explanationOf } from '../../frontend/js/read-report'
import {
  isFormulaOfChemistry,
  isRomanNumber,
  isUnit,
  looksShort,
} from '../../frontend/js/word-kinds'
import { readWholeDocument } from '../../../todo-list/frontend/js/whole-document'

const read = async (body: string, preamble = '', cls = 'article') => {
  const source = `\\documentclass{${cls}}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`
  const document = (await readWholeDocument(
    new Map([['main.tex', source]]),
    'main.tex'
  ))!
  return findAbbreviations(
    document,
    readProse(document.plain, document.bodyStart).prose
  )
}
const summary = async (body: string, preamble = '') =>
  Object.fromEntries(
    (await read(body, preamble)).map(({ short, problem, also }) => [
      short,
      [problem, ...also].join(' '),
    ])
  )

describe('the words behind an abbreviation', function () {
  it('finds them before the brackets', function () {
    const cases: [string, string, string | null][] = [
      [
        'We used magnetic resonance imaging',
        'MRI',
        'magnetic resonance imaging',
      ],
      [
        'at the Indian Institute of Technology',
        'IIT',
        'Indian Institute of Technology',
      ],
      ['the Internet of Things', 'IoT', 'Internet of Things'],
      ['a long short-term memory', 'LSTM', 'long short-term memory'],
      ['by X-ray diffraction', 'XRD', 'X-ray diffraction'],
      ['a light-emitting diode', 'LED', 'light-emitting diode'],
      ['research and development', 'R\\&D', 'research and development'],
      ['cheap photovoltaic', 'PV', 'photovoltaic'],
      ['Scanning electron microscopy', 'SEM', 'Scanning electron microscopy'],
      ['messenger ribonucleic acid', 'mRNA', 'messenger ribonucleic acid'],
      [
        'First one. Global navigation satellite system',
        'GNSS',
        'Global navigation satellite system',
      ],
      ['चुंबकीय अनुनाद इमेजिंग', 'MRI', 'चुंबकीय अनुनाद इमेजिंग'],
      ['as shown before', 'MRI', null],
      ['in the city', 'XYZ', null],
      ['', 'MRI', null],
    ]
    for (const [text, short, long] of cases) {
      expect(longFormBefore(text, short), text).to.equal(long)
    }
  })

  it('finds them in the brackets', function () {
    expect(longFormIn('magnetic resonance imaging', 'MRI')).to.equal(
      'magnetic resonance imaging'
    )
    expect(longFormIn('see Figure 2', 'MRI')).to.equal(null)
    expect(longFormIn('1.5 T, Siemens', 'MRI')).to.equal(null)
  })
})

describe('words in capitals', function () {
  it('knows formulas of chemistry', function () {
    for (const word of [
      'CO2',
      'H2O',
      'TiO2',
      'NaCl',
      'NOx',
      'KOH',
      'GaAs',
      'Fe2O3',
      'SiC',
      'CO',
    ]) {
      expect(isFormulaOfChemistry(word), word).to.equal(true)
    }
    for (const word of [
      'CNN',
      'PCB',
      'MRI',
      'H1N1',
      'PhD',
      'IoT',
      'UV',
      'PM10',
    ]) {
      expect(isFormulaOfChemistry(word), word).to.equal(false)
    }
  })

  it('knows Roman numbers and units', function () {
    for (const word of ['II', 'IV', 'XIV', 'XXX']) {
      expect(isRomanNumber(word), word).to.equal(true)
    }
    for (const word of ['CD', 'LCD', 'IIT', 'DC', 'XL']) {
      expect(isRomanNumber(word), word).to.equal(false)
    }
    expect(isUnit('MHz', 'the ')).to.equal(true)
    expect(isUnit('MW', 'of 5 ')).to.equal(true)
    expect(isUnit('MW', 'the ')).to.equal(false)
    expect(isUnit('PV', '5-10 ')).to.equal(true)
    expect(isUnit('CNN', '5 ')).to.equal(false)
  })

  it('tells short forms from names of programs', function () {
    for (const word of ['MRI', 'PhD', 'IoT', 'mRNA', 'QoS', 'R\\&D']) {
      expect(looksShort(word), word).to.equal(true)
    }
    for (const word of ['GitHub', 'McRae', 'iPhone', 'INTRODUCTION', 'Abc']) {
      expect(looksShort(word), word).to.equal(false)
    }
  })
})

describe('the abbreviations of a document', function () {
  it('says what is the matter with each', async function () {
    expect(
      await summary(
        `We use MRI first. Then magnetic resonance imaging (MRI) is explained.
A convolutional neural network (CNN) helps. The CNN works.
Scanning electron microscopy (SEM) is explained only once.
The global positioning system (GPS) and GPS. Again: global positioning system (GPS).
An XRD pattern shows it. Two XRDs. She has a PhD.
Internet of Things (IoT) devices. IoT is old.`
      )
    ).to.deep.equal({
      CNN: 'fine',
      GPS: 'twice',
      IoT: 'fine',
      MRI: 'late',
      PhD: 'known',
      SEM: 'unused',
      XRD: 'missing',
    })
  })

  it('leaves out what is no abbreviation', async function () {
    expect(
      await summary(
        `\\section{RESULTS AND DISCUSSION}
Asha KUMAR, A. THAPAR and THAPLIYAL, B. met Mr Thapa. \\textbf{DO NOT TOUCH}
Part IV and XII use 5 MW, 20 GPa, 3 kHz and CO2 with NaCl.
\\begin{equation}\\label{eq:ABC} ABC = DEF \\end{equation}
We write $GHI$ and \\verb|JKL| and \\ref{MNO} and \\cite{PQR} in LaTeX and GitHub.
% STU
\\begin{lstlisting}
VWX
\\end{lstlisting}
\\begin{tikzpicture}\\node {YZA};\\end{tikzpicture}
See https://example.org/BCD? \\url{EFG} \\includegraphics[width=2cm]{HIJ}`
      )
    ).to.not.have.any.keys(
      'KUMAR THAPAR THAPLIYAL RESULTS AND DO NOT TOUCH IV XII MW GPa kHz CO2 NaCl ABC DEF GHI JKL MNO PQR LaTeX GitHub STU VWX YZA EFG HIJ'.split(
        ' '
      )
    )
  })

  it('finds them in tables, captions, notes and headings', async function () {
    const found = await summary(
      `\\section{MRI of the knee}
\\begin{table}\\caption{Times of EEG}\\begin{tabular}{ll}PET & 3\\\\\\end{tabular}\\end{table}
Text\\footnote{As in ECG.} \\textbf{Magnetic resonance imaging (\\emph{MRI})} is good. Use TCP/IP.`
    )
    expect(found).to.include({
      EEG: 'missing',
      PET: 'missing',
      ECG: 'missing',
      TCP: 'missing',
      IP: 'missing',
      // a heading may use it before
      MRI: 'fine',
    })
  })

  it('wants it again after the abstract, and not twice', async function () {
    const body = (rest: string) =>
      `\\begin{abstract}Ground penetrating radar (GPR) is used.\\end{abstract}\n${rest}`
    expect(
      await summary(body('Ground penetrating radar (GPR) again. GPR.'))
    ).to.deep.equal({ GPR: 'fine' })
    expect(await summary(body('We use GPR.'))).to.deep.equal({
      GPR: 'abstract',
    })
  })

  it('reads the list of the document', async function () {
    const found = await read(
      `\\section*{List of abbreviations}
\\begin{tabular}{ll}
GPR & Ground penetrating radar \\\\
ERT & Electrical resistivity tomography \\\\
\\end{tabular}
\\section{Start}
We use GPR and EEG.`
    )
    expect(
      found.map(({ short, long, isListed }) => [short, long, isListed])
    ).to.deep.equal([
      ['EEG', '', false],
      ['GPR', 'Ground penetrating radar', true],
    ])
  })

  it('leaves the packages for abbreviations to their work', async function () {
    const found = await read(
      '\\gls{gpr} and \\ac{ert}. GPR.',
      '\\newacronym{gpr}{GPR}{ground penetrating radar}\\acrodef{ert}[ERT]{electrical resistivity tomography}'
    )
    expect(found.map(f => [f.short, f.problem, f.long])).to.deep.equal([
      ['ERT', 'package', 'electrical resistivity tomography'],
      ['GPR', 'package', 'ground penetrating radar'],
    ])
  })

  it('leaves keys and colours alone', async function () {
    // the file with the explanations is not read
    expect(
      await read(
        '\\gls{MRI} \\acp{GPU} \\cellcolor[HTML]{EFEFEF} x',
        '\\loadglsentries{acronyms}\n\\usetikzlibrary{ABC}'
      )
    ).to.deep.equal([])
  })

  it('does not explain a word in brackets again', async function () {
    const [before] = await read('An MRI scan.')
    const [after] = await read('An odd name for it (MRI) scan.')
    expect([before.canExplain, after.canExplain]).to.deep.equal([true, false])
  })

  it('writes typed words as text', async function () {
    const [item] = await read('An MRI scan.')
    const before = '\\documentclass{article}\n\n\\begin{document}\nAn MRI scan.'
    expect(
      explanationOf(item, '50% signal & noise_x', before, before)?.insert
    ).to.equal('50\\% signal \\& noise\\_x (MRI)')
  })

  it('knows the place of the first use', async function () {
    const [found] = await read('One.\n\nTwo with GPR.')
    expect(found.first.line).to.equal(6)
    expect(found.canExplain).to.equal(true)
    expect((await read('Two GPRs.'))[0].canExplain).to.equal(false)
  })

  it('reads a large document quickly', async function () {
    const body =
      'We use GPR in the field. A $x$ of CNN and words that go on.\n\n'.repeat(
        7000
      )
    const start = performance.now()
    expect(await read(body)).to.have.length(2)
    expect(performance.now() - start).to.be.below(3000)
  })

  it('closes inline math after \\\\ and handles long uppercase or unclosed abstract', async function () {
    const text =
      '\\documentclass{article}\\begin{document}$a\\\\$ MRI\\end{document}'
    const { formulas, prose } = readProse(
      text,
      text.indexOf('\\begin{document}')
    )
    expect(formulas).to.have.length(1)
    expect(prose).to.include('MRI')
    const start = performance.now()
    await read('A'.repeat(60_000))
    await read('\\begin{abstract}\n'.repeat(30_000))
    expect(performance.now() - start).to.be.below(1000)
  })
})
