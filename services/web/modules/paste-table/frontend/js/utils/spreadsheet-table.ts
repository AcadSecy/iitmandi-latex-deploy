/**
 * Reading a spreadsheet selection from the clipboard's plain text, and writing
 * it as a LaTeX table.
 *
 * Excel, LibreOffice Calc and Google Sheets put a copied range on the
 * clipboard as tab-separated values: one line per row, one tab between cells.
 * A cell that holds a line break or a tab is wrapped in double quotes, with
 * any double quote inside it doubled.
 */

export type SpreadsheetRows = string[][]

/**
 * Reads `text` as tab-separated cells. Returns the rows, with the whitespace
 * around each cell removed, or null if the text does not look like cells
 * copied from a spreadsheet:
 *
 * - every row needs the same number of cells, and at least two of them: a
 *   single column has no tab, so it cannot be told apart from ordinary lines
 *   of text;
 * - one line break at the end is allowed, as Excel and Calc add one;
 * - text indented with tabs (an empty first column in every row), rows that
 *   already end with `\\`, and selections with no text at all are refused.
 */
export function parseSpreadsheetText(text: string): SpreadsheetRows | null {
  let input = text.replace(/\r\n?/g, '\n')
  if (input.endsWith('\n')) {
    input = input.slice(0, -1)
  }
  if (!input.includes('\t')) {
    return null
  }

  const rows = splitCells(input).map(row => row.map(cleanCell))

  const columns = rows[0].length
  if (columns < 2 || rows.some(row => row.length !== columns)) {
    return null
  }

  // lines indented with tabs, e.g. code copied from a text editor
  if (rows.every(row => row[0] === '')) {
    return null
  }

  if (rows.every(row => row.every(cell => cell === ''))) {
    return null
  }

  // already the rows of a LaTeX table
  if (rows.some(row => row[columns - 1].endsWith('\\\\'))) {
    return null
  }

  return rows
}

// Splits text into rows of cells. A cell is read as quoted only when it
// starts with a double quote, the closing quote is followed by a tab, a line
// break or the end of the text, and the quotes were needed: the cell holds a
// tab, a line break or a doubled quote. Otherwise quotes are kept as text.
function splitCells(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let pos = 0

  for (;;) {
    const quoted = readQuotedCell(text, pos)
    let end: number
    if (quoted) {
      row.push(quoted.value)
      end = quoted.end
    } else {
      end = pos
      while (end < text.length && text[end] !== '\t' && text[end] !== '\n') {
        end++
      }
      row.push(text.slice(pos, end))
    }

    if (end >= text.length) {
      rows.push(row)
      return rows
    }
    if (text[end] === '\n') {
      rows.push(row)
      row = []
    }
    pos = end + 1
  }
}

function readQuotedCell(
  text: string,
  pos: number
): { value: string; end: number } | null {
  if (text[pos] !== '"') {
    return null
  }

  let value = ''
  let start = pos + 1
  let escaped = false

  for (;;) {
    const quote = text.indexOf('"', start)
    if (quote === -1) {
      return null
    }
    value += text.slice(start, quote)
    if (text[quote + 1] === '"') {
      value += '"'
      escaped = true
      start = quote + 2
      continue
    }
    const end = quote + 1
    if (end < text.length && text[end] !== '\t' && text[end] !== '\n') {
      return null
    }
    if (!escaped && !/[\t\n]/.test(value)) {
      return null
    }
    return { value, end }
  }
}

// line breaks inside a cell would end the paragraph in LaTeX
const cleanCell = (cell: string) => cell.replace(/\s*\n\s*/g, ' ').trim()

const specialCharacters: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  // the default font has other characters in place of these three
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
}

// Signs that are common in spreadsheets and that pdfLaTeX has no character
// for in text, only in math
const mathSigns: Record<string, string> = {
  '−': '-',
  '≤': '\\leq',
  '≥': '\\geq',
  '≈': '\\approx',
  '≠': '\\neq',
  '≡': '\\equiv',
  '∼': '\\sim',
  '∝': '\\propto',
  '∞': '\\infty',
  '√': '\\surd',
  '∑': '\\sum',
  '∂': '\\partial',
  '∆': '\\Delta',
  '∈': '\\in',
  '→': '\\rightarrow',
  '←': '\\leftarrow',
  '↔': '\\leftrightarrow',
  '⇒': '\\Rightarrow',
  '↑': '\\uparrow',
  '↓': '\\downarrow',
}

const greekLetters: Record<string, string> = {
  α: '\\alpha',
  β: '\\beta',
  γ: '\\gamma',
  δ: '\\delta',
  ε: '\\varepsilon',
  ζ: '\\zeta',
  η: '\\eta',
  θ: '\\theta',
  ι: '\\iota',
  κ: '\\kappa',
  λ: '\\lambda',
  μ: '\\mu',
  ν: '\\nu',
  ξ: '\\xi',
  π: '\\pi',
  ρ: '\\rho',
  ς: '\\varsigma',
  σ: '\\sigma',
  τ: '\\tau',
  υ: '\\upsilon',
  φ: '\\varphi',
  χ: '\\chi',
  ψ: '\\psi',
  ω: '\\omega',
  Γ: '\\Gamma',
  Δ: '\\Delta',
  Θ: '\\Theta',
  Λ: '\\Lambda',
  Ξ: '\\Xi',
  Π: '\\Pi',
  Σ: '\\Sigma',
  Φ: '\\Phi',
  Ψ: '\\Psi',
  Ω: '\\Omega',
}

const subscripts = '₀₁₂₃₄₅₆₇₈₉₊₋'
const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'
const scriptCharacters = '0123456789+-'

const script = (command: string, characters: string, text: string) =>
  `$${command}{${[...text]
    .map(char => scriptCharacters[characters.indexOf(char)])
    .join('')}}$`

/**
 * Escapes the characters that have a meaning in LaTeX, so a cell's text is
 * printed as it is, and writes signs such as ≤ or the ₂ of CO₂ in a way that
 * every engine can print.
 */
export const escapeLatex = (text: string): string =>
  text
    .replace(/[\\&%$#_{}~^<>|]/g, char => specialCharacters[char])
    .replace(/[−≤≥≈≠≡∼∝∞√∑∂∆∈→←↔⇒↑↓]/g, char => `$${mathSigns[char]}$`)
    .replace(/[₀-₉₊₋]+/g, run => script('_', subscripts, run))
    // ¹, ² and ³ exist in every font
    .replace(/[⁰¹²³⁴-⁹⁺⁻]+/g, run =>
      /[^¹²³]/.test(run) ? script('^', superscripts, run) : run
    )
    // one or two letters are symbols; a longer run is a word in Greek
    .replace(/\p{Script=Greek}+/gu, run =>
      run.length <= 2 && [...run].every(char => char in greekLetters)
        ? `$${[...run].map(char => greekLetters[char]).join(' ')}$`
        : run
    )

// After `\\`, LaTeX reads a `[` (even on the next line) as the start of an
// optional spacing argument and a `*` as part of the command, so a cell that
// starts with either gets an empty group in front.
const formatCell = (cell: string): string => {
  const escaped = escapeLatex(cell)
  return /^[[*]/.test(escaped) ? `{}${escaped}` : escaped
}

/**
 * Whether a cell holds a number: an optional sign and currency symbol, digits
 * with optional thousands separators and decimal part, an optional exponent
 * and an optional percent sign. For example `42`, `-3.5`, `1,234.56`,
 * `1,23,456`, `1 234`, `$12`, `1e-6` or `12.5 %`.
 */
export const isNumber = (cell: string): boolean =>
  /^[-+−]?[$€£¥₹]?(?:(?:\d{1,2}(?:,\d{2})+,\d{3}|\d+(?:[,\s]\d{3})*)(?:[.,]\d+)?|[.,]\d+)(?:[eE][-+]?\d+)?\s?%?$/.test(
    cell
  )

/**
 * The alignment of each column: `r` when every cell below the first row is a
 * number (empty cells are skipped, and at least one number is needed), else
 * `l`.
 */
export function columnAlignments(rows: SpreadsheetRows): string[] {
  const body = rows.slice(1)
  return rows[0].map((_, column) => {
    const cells = body.map(row => row[column]).filter(cell => cell !== '')
    return cells.length > 0 && cells.every(isNumber) ? 'r' : 'l'
  })
}

/**
 * Writes the rows as a `table` float holding a `tabular`, with a rule under
 * the first row and empty `\caption` and `\label` to fill in. `indent` is
 * the text for one level of indentation.
 */
export function tableToLatex(rows: SpreadsheetRows, indent = '\t'): string {
  const inner = indent + indent
  const lines = [
    '\\begin{table}[h]',
    `${indent}\\centering`,
    `${indent}\\begin{tabular}{${columnAlignments(rows).join(' ')}}`,
  ]

  rows.forEach((row, index) => {
    lines.push(`${inner}${row.map(formatCell).join(' & ')} \\\\`)
    if (index === 0 && rows.length > 1) {
      lines.push(`${inner}\\hline`)
    }
  })

  lines.push(
    `${indent}\\end{tabular}`,
    `${indent}\\caption{}`,
    `${indent}\\label{tab:}`,
    '\\end{table}'
  )

  return lines.join('\n')
}
