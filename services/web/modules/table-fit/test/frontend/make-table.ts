// A small random source that gives the same tables each time
function random(seed: number) {
  let state = seed
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]
  return { next, pick, chance: (share: number) => next() < share }
}

const WORDS = [
  'Steel',
  '95\\%',
  'R \\& D',
  '$x_1^2 + \\frac{a}{b}$',
  '\\textbf{bold}',
  'a\\_b \\#3',
  'note\\footnote{As in $n\\%$ \\& more {nested}.}',
  'a long sentence about the way in which the samples were made and dried',
  'see~\\cite{knuth}',
  '{\\itshape set} off',
  '\\$5',
  '\\makecell{two\\\\lines}',
  'स्टील',
  '',
]

/** A table whose cells, comments and texts all have a name of their own */
export function makeTable(seed: number) {
  const { chance, pick } = random(seed)
  const columns = 2 + (seed % 4)
  const kept: string[] = []
  let number = 0
  const cell = () => {
    const text = `C${++number}. ${pick(WORDS)}`
    kept.push(text)
    return text
  }
  const comment = (share: number) => {
    if (!chance(share)) return ''
    const text = `% R${++number} 5 % & more \\\\ {`
    kept.push(text)
    return ` ${text}`
  }
  const booktabs = chance(0.5)
  const tight = chance(0.15)
  const specification = chance(0.2)
    ? `\n  ${'l % a name\n  '.repeat(columns)}`
    : chance(0.3)
      ? `*{${columns}}{l}`
      : Array.from({ length: columns }, () => pick(['l', 'c', 'r', '|l'])).join(
          ''
        )
  const count = 2 + (seed % 5)
  // the last row does not need its \\\\, unless a line follows
  const open = !tight && chance(0.2)
  const rows = Array.from({ length: count }, (_, r) => {
    const cells = Array.from({ length: columns }, cell)
    if (columns > 2 && chance(0.2)) {
      cells.splice(0, 2, `\\multicolumn{2}{c}{${cells[0]} ${cells[1]}}`)
    } else if (r < count - 1 && chance(0.2)) {
      cells[0] = `\\multirow{2}{*}{${cells[0]}}`
    }
    if (tight) return `${cells.join('&')}\\\\`
    const rule =
      r === 0 ? (booktabs ? '\\midrule' : '\\hline') : pick(['', '', '\\hline'])
    const last = open && r === count - 1
    return `${cells.join(pick([' & ', ' &\n  ']))}${last ? '' : ' \\\\' + pick(['', '[2pt]'])}${comment(0.25)}${rule && !last ? `\n${rule}` : ''}${comment(0.1)}`
  })
  const text = (code: string) => {
    kept.push(code)
    return code
  }
  const beside = (share: number, make: () => string) =>
    chance(share) ? make() + '\n' : ''
  const caption = () =>
    text(`\\caption{K${++number} of 5\\% \\& more}`) +
    (chance(0.7) ? pick(['', '\n']) + text(`\\label{tab:${++number}}`) : '')
  const above = chance(0.5)
  const body = `\\begin{tabular}{${specification}}${tight ? '' : '\n'}${
    tight ? '' : booktabs ? '\\toprule\n' : pick(['\\hline\n', ''])
  }${rows.join(tight ? '' : '\n')}${
    tight || open
      ? '\n'
      : '\n' + pick(['', booktabs ? '\\bottomrule\n' : '\\hline\n'])
  }\\end{tabular}`
  const centre = chance(0.2)
  const inside = [
    beside(0.3, () => text(`% before ${++number}`)),
    beside(0.6, () => '\\centering'),
    beside(above ? 0.9 : 0, caption),
    beside(0.15, () => text(`\\label{tab:more${++number}}`)),
    beside(
      0.2,
      () => text('\\vspace{2pt}') + `\n${text(`Before ${++number}.`)}`
    ),
    beside(0.3, () => text(pick(['\\small', '\\footnotesize']))),
    beside(0.2, () => text('\\addtolength{\\tabcolsep}{-1pt}')),
    beside(0.2, () => text('\\renewcommand{\\arraystretch}{1.2}')),
    centre ? '\\begin{center}\n' : '',
    body,
    comment(0.2),
    chance(0.9) ? '\n' : '\n\n',
    centre ? '\\end{center}\n' : '',
    beside(above ? 0 : 0.9, caption),
    beside(0.2, () => text('\\vspace{1ex}')),
    beside(0.3, () =>
      [
        chance(0.5) ? '\\footnotesize' : '',
        text(`Source ${++number}: R \\& D.`),
      ]
        .filter(Boolean)
        .join(pick([' ', '\n']))
    ),
    beside(0.15, () => text(`% after ${++number}`)),
  ].join('')
  return {
    kept,
    table: `\\begin{table}${pick(['', '[h]', '[htbp]'])}\n${inside}\\end{table}`,
  }
}
