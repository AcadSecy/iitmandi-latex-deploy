import { lineChanges } from '../../../page-setup/frontend/js/preamble'

export type ChangedLine = { kind: 'new' | 'gone'; text: string }

const linesOf = (text: string) =>
  text.split('\n').filter(line => line.trim() !== '')

/** The lines that go and the lines that come, in their order */
export function changedLines(before: string, after: string): ChangedLine[] {
  return lineChanges(before, after).flatMap(({ from, to, insert }) => [
    ...linesOf(before.slice(from, to)).map(text => ({
      kind: 'gone' as const,
      text,
    })),
    ...linesOf(insert).map(text => ({ kind: 'new' as const, text })),
  ])
}
