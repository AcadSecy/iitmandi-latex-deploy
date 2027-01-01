import { expect } from 'chai'
import {
  applyEdits,
  compareLines,
  mergeEdits,
} from '../../frontend/js/latex-tokens'
import { document, fit, LONG, NUMBERS, SENTENCES } from './helpers'

const GEOMETRY =
  '\\documentclass[12pt,a4paper]{article}\n\\usepackage[margin=2.5cm]{geometry}'

describe('ways to fit a table', function () {
  it('measures like LaTeX does, to a few percent', function () {
    // the widths that pdfLaTeX gives these tables
    expect(fit(document(NUMBERS)).measured.layout.width).to.be.closeTo(500, 30)
    const long = fit(document(LONG))
    expect(long.measured.layout.height).to.be.greaterThan(700)
    expect(long.measured.line).to.equal(345)
  })

  it('makes the type smaller without touching the caption', function () {
    const { code, advice } = fit(document(NUMBERS, GEOMETRY))
    expect(advice.best).to.equal('smaller')
    expect(code('smaller')).to.equal(
      NUMBERS.replace('¦', '').replace(
        '  \\begin{tabular}',
        '  \\scriptsize\n  \\setlength{\\tabcolsep}{3pt}\n  \\begin{tabular}'
      )
    )
    // with the caption below, the size ends with the tabular
    const below = fit(document(LONG.replace('  \\small\n', '')))
    expect(below.code('smaller')).to.contain(
      '{\\small\\setlength{\\tabcolsep}{4pt}%\n  \\begin{tabular}'
    )
    expect(below.code('smaller')).to.contain('\\end{tabular}}\n  \\caption')
  })

  it('goes one step further from a size that is there', function () {
    const { code } = fit(
      document(SENTENCES.replace('\\centering', '\\centering\n\\small'))
    )
    expect(code('smaller')).to.contain('\\centering\n\\scriptsize')
    expect(code('smaller')).not.to.contain('\\small')
    const tiny = fit(
      document(
        SENTENCES.replace('\\centering', '\\tiny\\setlength{\\tabcolsep}{2pt}')
      )
    )
    expect(tiny.way('smaller').reason).to.equal('smallest')
  })

  it('wraps the columns with sentences and nothing else', function () {
    const { advice, code, way } = fit(document(SENTENCES))
    expect(advice.best).to.equal('wrap')
    expect(advice.wrapped).to.deep.equal([1])
    expect(code('wrap')).to.equal(
      SENTENCES.replace('¦', '')
        .replace(
          '\\begin{tabular}{|l|l|c|}',
          '\\begin{tabularx}{\\linewidth}{|l|>{\\raggedright\\arraybackslash}X|c|}'
        )
        .replace('\\end{tabular}', '\\end{tabularx}')
    )
    expect(way('wrap').needs.packages?.[0].name).to.equal('tabularx')
  })

  it('wraps the columns that the student chooses, as they are aligned', function () {
    const { code } = fit(document(SENTENCES), { wrapped: [1, 2] })
    expect(code('wrap').replace(/\s/g, '')).to.contain(
      '{|l|>{\\raggedright\\arraybackslash}X|>{\\centering\\arraybackslash}X|}'
    )
  })

  it('keeps what repeated and decorated columns hold', function () {
    const text =
      '\\begin{center}\n\\begin{tabular}[t]{@{}*{2}{>{\\bfseries}l|}p{3cm}@{}}\na¦ & b & c d\n\\end{tabular}\n\\end{center}'
    const { code } = fit(document(text), { wrapped: [1, 2] })
    expect(code('wrap').replace(/\n {2,}|\n(?=\})/g, '')).to.contain(
      '\\begin{tabularx}{\\linewidth}[t]{@{}>{\\bfseries}l|>{\\bfseries\\raggedright\\arraybackslash}X|>{\\raggedright\\arraybackslash}X@{}}'
    )
  })

  it('lets a \\multirow cell follow its new column', function () {
    const long = 'words that go on and on '.repeat(5)
    const text = `\\begin{tabular}{ll}\n¦1 & \\multirow{2}{*}{${long}} \\\\\n2 & \\\\\n\\end{tabular}`
    expect(fit(document(text)).code('wrap')).to.contain(
      '\\multirow{2}{=}{words'
    )
  })

  it('spreads a long table over pages', function () {
    const { advice, code } = fit(document(LONG))
    expect(advice.best).to.equal('pages')
    const lines = code('pages').split('\n')
    expect(lines.slice(0, 18)).to.deep.equal(
      String.raw`{\small
\begin{longtable}{rcc}
  \caption[Short]{All readings}\label{tab:long}\\
    \toprule
    No.\footnote{Of the run.} & Voltage & Current \\
    \midrule
  \endfirsthead
  \caption[]{(continued)}\\
    \toprule
    No. & Voltage & Current \\
    \midrule
  \endhead
  \bottomrule
  \endfoot
    1 & 0.5 & 0 \\
    2 & 1.5 & 2 \\
    3 & 2.5 & 4 \\
    4 & 3.5 & 6 \\`.split('\n')
    )
    expect(lines.slice(-3)).to.deep.equal([
      '    80 & 79.5 & 158 \\\\',
      '\\end{longtable}}',
      '{\\footnotesize Source: own work.\\par}',
    ])
  })

  it('gives wide columns of a long table a width', function () {
    const rows = Array.from(
      { length: 60 },
      (_, i) => `${i} & ${'some words in a row '.repeat(6)} \\\\ \\hline`
    ).join('\n')
    const { code, advice } = fit(
      document(
        `\\begin{tabular}{|c|l|}\n\\hline\nNo & ¦Text \\\\ \\hline\n${rows}\n\\end{tabular}`
      )
    )
    expect(advice.best).to.equal('pages')
    expect(code('pages')).to.match(
      /^\\begin\{longtable\}\{\|c\|>\{\\raggedright\\arraybackslash\}p\{0\.\d+\\linewidth\}\|\}\n {2}\\hline\nNo & Text \\\\ \\hline\n {2}\\endhead\n/
    )
    // it has no number, so the next table keeps its own
    expect(code('pages')).to.match(
      /\\end\{longtable\}\n\\addtocounter\{table\}\{-1\}$/
    )
  })

  it('repeats as many rows as the student says', function () {
    const { code } = fit(document(LONG), { headRows: 0 })
    expect(code('pages')).not.to.contain('\\endhead')
    expect(fit(document(LONG), { headRows: 2 }).code('pages')).to.contain(
      '1 & 0.5 & 0 \\\\\n  \\endhead'
    )
  })

  it('turns the page for many columns', function () {
    const { advice, code, way } = fit(document(NUMBERS))
    expect(advice.best).to.equal('turn')
    expect(code('turn')).to.equal(
      `\\begin{landscape}\n${NUMBERS.replace('¦', '')}\n\\end{landscape}`
    )
    expect(way('turn').needs.packages?.[0].name).to.equal('pdflscape')
  })

  it('shrinks only as a last resort and never enlarges', function () {
    const { code, way } = fit(document(NUMBERS))
    expect(code('shrink')).to.contain(
      '  \\resizebox{\\linewidth}{!}{%\n  \\begin{tabular}'
    )
    expect(code('shrink')).to.contain('\\end{tabular}}\n\\end{table}')
    expect(way('shrink').size).to.be.lessThan(7)
    const small = '\\begin{tabular}{ll}a & ¦b\\end{tabular}'
    const fits = fit(document(small))
    expect(fits.advice.best).to.equal(null)
    expect(fits.way('shrink').reason).to.equal('narrow')
  })

  it('uses both columns of the page in two columns', function () {
    const { advice, code, way } = fit(
      document(NUMBERS, '\\documentclass[twocolumn]{article}')
    )
    expect(advice.best).to.equal('span')
    expect(code('span')).to.match(/^\\begin\{table\*\}\[htbp\]/)
    expect(code('span')).to.match(/\\end\{table\*\}$/)
    expect(way('pages').reason).to.equal('two_columns')
  })

  it('knows what does not work on slides and inside other environments', function () {
    const slide = fit(
      document(
        `\\begin{frame}\n${NUMBERS}\n\\end{frame}`,
        '\\documentclass{beamer}'
      )
    )
    expect(slide.way('turn').reason).to.equal('beamer')
    expect(slide.way('pages').reason).to.equal('beamer')
    const item = fit(
      document(
        '\\begin{itemize}\\item\n\\begin{tabular}{ll}a & ¦b\\\\c&d\\end{tabular}\\end{itemize}'
      )
    )
    expect(item.way('turn').reason).to.equal('inside')
    expect(item.way('pages').reason).to.equal('inside')
    const verb = fit(
      document('\\begin{tabular}{ll}\\verb|a| & ¦b\\\\c&d\\end{tabular}')
    )
    expect(verb.way('wrap').reason).to.equal('verb')
  })

  it('gives a table in the middle of a paragraph its own', function () {
    const { code } = fit(
      document(
        `Text\n\\begin{tabular}{ll}a & ¦${'many words '.repeat(12)}\\end{tabular}\nmore`
      )
    )
    expect(code('wrap')).to.match(/^\n\\noindent\n\\begin\{tabularx\}/)
    expect(code('wrap')).to.match(/\\end\{tabularx\}\n$/)
  })

  it('keeps every cell, comment and line in every way', function () {
    for (const sample of [NUMBERS, SENTENCES, LONG]) {
      const { advice, code, target } = fit(document(sample))
      const body = target.table.rows
        .slice(1)
        .map(({ from, to }) => target.table.text.slice(from, to))
      for (const { id, reason, edits } of advice.ways) {
        if (reason) continue
        for (const row of body) expect(code(id), id).to.contain(row)
        expect(
          applyEdits(target.table.text, mergeEdits(target.table.text, edits))
        ).to.equal(code(id))
      }
    }
  })

  it('is quick with a very long table', function () {
    const rows = Array.from(
      { length: 4000 },
      (_, i) => `${i} & some words here & 3.5 \\\\`
    )
    const start = performance.now()
    const { advice } = fit(
      document(
        `\\begin{tabular}{rlr}\nNo & ¦Text & Value \\\\ \\hline\n${rows.join('\n')}\n\\end{tabular}`
      )
    )
    expect(advice.best).to.equal('pages')
    expect(performance.now() - start).to.be.lessThan(3000)
  })

  it('marks the lines that change', function () {
    const { target, way } = fit(document(SENTENCES))
    const { before, after } = compareLines(target.table.text, way('wrap').edits)
    const changed = (lines: typeof before) =>
      lines.filter(line => line.changed).map(line => line.text)
    expect(changed(before)).to.deep.equal([
      '\\begin{tabular}{|l|l|c|}',
      '\\end{tabular}',
    ])
    expect(changed(after)).to.have.length(2)
  })

  it('keeps multiple >{...} directives once and preserves comments in *{n}{...}', function () {
    const multi = `\\begin{ta¦bular}{>{\\color{red}}>{\\bfseries}ll}\na & ${'word '.repeat(25)}\\\\c & d\\end{tabular}`
    const wrapped = fit(document(multi), { wrapped: [0, 1] }).code('wrap')
    expect(wrapped.match(/\\color\{red\}/g)).to.have.length(1)
    expect(wrapped.match(/\\bfseries/g)).to.have.length(1)

    const starred = `\\begin{ta¦bular}{*{2}{l % colnote\n}}\na & ${'word '.repeat(25)}\\\\c & d\\end{tabular}`
    expect(fit(document(starred)).code('wrap')).to.contain('% colnote')
  })

  it('keeps \\verb commands in a repeated head and keeps \\tabularnewline[2pt] whole', function () {
    const verbHead =
      '\\begin{table}\n\\caption{Cap}\n\\begin{ta¦bular}{ll}\n\\verb+\\label{fake}+ & B \\\\\n\\midrule\nc & d \\\\\ne & f\n\\end{tabular}\n\\end{table}'
    const verbPages = fit(document(verbHead), { headRows: 1 }).code('pages')
    expect(verbPages.split('\\endfirsthead')[1]).to.contain(
      '\\verb+\\label{fake}+'
    )

    const nlOpt =
      '\\begin{ta¦bular}{ll}\nA & B \\tabularnewline[2pt]\nc & d \\\\\ne & f\n\\end{tabular}'
    const nlPages = fit(document(nlOpt), { headRows: 1 }).code('pages')
    expect(nlPages).to.contain('\\tabularnewline[2pt]\n  \\endhead\nc & d')
  })

  it('reads \\lstinline with options inside a cell', function () {
    const doc =
      '\\begin{ta¦bular}{ll}\n\\lstinline[language=Python]|a & b| & c \\\\\nd & e\n\\end{tabular}'
    expect(fit(document(doc)).measured.table.rows).to.have.length(2)
  })

  it('removes labels after an escaped percent from a repeated head', function () {
    const source = [
      '\\begin{ta¦bular}{ll}',
      '50\\% \\label{head} & B \\\\',
      'c & d \\\\',
      'e & f',
      '\\end{tabular}',
    ].join('\n')
    const pages = fit(document(source), { headRows: 1 }).code('pages')
    const heads = pages.split('\\endfirsthead')
    expect(heads).to.have.length(2)
    expect(pages.match(/\\label\{head\}/g)).to.have.length(1)
    expect(heads[1]).to.contain('50\\%')
  })

  it('keeps comments in expanded specifications once and on their own line', function () {
    const source = [
      '\\begin{ta¦bular}{>{\\bfseries % keep this modifier',
      '}*{3}{l % a column can also be >{\\itshape}l',
      '}}',
      'a & b & c \\\\',
      'd & e & f',
      '\\end{tabular}',
    ].join('\n')
    const wrapped = fit(document(source), { wrapped: [1] }).code('wrap')
    expect(wrapped.match(/% keep this modifier/g)).to.have.length(1)
    expect(wrapped).to.contain('% a column can also be >{\\itshape}l\n')
  })

  it('keeps a comment between a column modifier and its argument', function () {
    const source = [
      '\\begin{ta¦bular}{>% column note',
      '{\\bfseries}ll}',
      'a & b \\\\',
      'c & d',
      '\\end{tabular}',
    ].join('\n')
    const wrapped = fit(document(source), { wrapped: [0] }).code('wrap')
    expect(wrapped).to.contain('% column note\n')
    expect(wrapped).to.contain('\\bfseries')
  })

  it('keeps the original number of comments when a column modifier repeats', function () {
    const source = [
      '\\begin{ta¦bular}{*{3}{>{\\bfseries % bold column',
      '}l}}',
      'a & b & c \\\\',
      'd & e & f',
      '\\end{tabular}',
    ].join('\n')
    const wrapped = fit(document(source), { wrapped: [1] }).code('wrap')
    expect(wrapped.match(/% bold column/g)).to.have.length(1)
    expect(wrapped.match(/\\bfseries/g)).to.have.length(3)
  })

  it('keeps a trailing column comment exactly once', function () {
    const source = [
      '\\begin{ta¦bular}{ll % column note  ',
      '}',
      'a & b \\\\',
      'c & d',
      '\\end{tabular}',
    ].join('\n')
    const wrapped = fit(document(source), { wrapped: [0] }).code('wrap')
    expect(wrapped.match(/% column note[^\n]*/g)).to.deep.equal([
      '% column note  ',
    ])
  })

  it('keeps a header comment in the first copy only', function () {
    const source = [
      '\\begin{ta¦bular}{ll}',
      'A \\label{head}% header note',
      'continued & B \\\\',
      'c & d',
      '\\end{tabular}',
    ].join('\n')
    const pages = fit(document(source), { headRows: 1 }).code('pages')
    expect(pages.match(/% header note/g)).to.have.length(1)
    expect(pages.split('\\endfirsthead')[1]).to.contain('A %\ncontinued')
  })
})
