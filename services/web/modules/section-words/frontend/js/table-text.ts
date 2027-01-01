import type { Row } from './progress'

/** The rows as plain text that stays readable in an e-mail or a chat */
export function tableText({
  heading,
  rows,
  nameOf,
  detailOf,
  ending,
}: {
  heading: string[]
  rows: Row[]
  nameOf: (row: Row) => string
  /** the words, the share and the limit of a row */
  detailOf: (row: Row) => string
  ending: string[]
}) {
  return [
    ...heading,
    '',
    ...rows.map(
      row => `${'    '.repeat(row.depth)}${nameOf(row)}: ${detailOf(row)}`
    ),
    ...(ending.length ? ['', ...ending] : []),
    '',
  ].join('\n')
}
