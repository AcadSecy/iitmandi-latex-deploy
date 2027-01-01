// How much room text takes in the printed figure, in centimetres, so that the
// code and the preview break and turn the names of an axis in the same way

import { labelParts } from '../../../line-fit/frontend/js/label-parts'

/** The size of Computer Modern at 10 pt: one em */
const EM = 0.3515

const widthOfSign = (sign: string) => {
  if (/\p{M}|\u200d/u.test(sign)) return 0
  if (/[iljt.,:;'!|()[\]/ ]/.test(sign)) return 0.31
  if (/[mwMW%—]/.test(sign)) return 0.86
  if (/[A-Z&@]/.test(sign)) return 0.72
  if (/[\u0900-\u0d7f]/.test(sign)) return 0.62
  if (sign.charCodeAt(0) > 0x2e80) return 1
  return 0.5
}

/** The text as it is printed, without the signs of math */
export const shownText = (label: string) =>
  labelParts(label)
    .map(({ text }) => text)
    .join('')

export const textWidth = (label: string) =>
  [...shownText(label)].reduce((sum, sign) => sum + widthOfSign(sign), 0) * EM

/** The text in lines of this width; a longer word keeps its own line */
export function wrapped(text: string, width: number) {
  const words = text.trim().split(/\s+/)
  // the math in a label stays in one piece
  if (text.includes('$')) return [text.trim()]
  const lines = [words[0]]
  for (const word of words.slice(1)) {
    const longer = `${lines[lines.length - 1]} ${word}`
    if (textWidth(longer) <= width) lines[lines.length - 1] = longer
    else lines.push(word)
  }
  return lines
}
