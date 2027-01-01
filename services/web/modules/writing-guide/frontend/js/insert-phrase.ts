import { textPlace } from '../../../hindi-typing/frontend/js/hindi-insertion'

/** The phrase as people read it, with an open end */
export const shownPhrase = (phrase: string) =>
  phrase
    .replace(/~?\\cite\{\|\}/, ' [1]')
    .replace(/~\\(?:eq)?ref\{[^{}]*\}/, ' 1')
    .trimEnd()
    .concat(' …')

/** The change that writes a phrase at the cursor, and where the cursor goes */
export function phraseChange(doc: string, cursor: number, phrase: string) {
  const { at, ownLine } = textPlace(doc, cursor)
  const before = doc.slice(0, at)
  const after = doc.slice(at)
  const lead = ownLine
    ? at > 0 && !before.endsWith('\n')
      ? '\n'
      : ''
    : before === '' || /[\s({[~]$/.test(before)
      ? ''
      : ' '
  const mark = phrase.indexOf('|')
  const words = phrase.replace('|', '')
  // one space between the phrase and what follows is enough
  const tail = ownLine && after !== '' && !after.startsWith('\n') ? '\n' : ''
  const insert = lead + (/^[ \t]/.test(after) ? words.trimEnd() : words) + tail
  return {
    changes: { from: at, to: at, insert },
    cursor:
      at + (mark === -1 ? insert.length - tail.length : lead.length + mark),
  }
}
