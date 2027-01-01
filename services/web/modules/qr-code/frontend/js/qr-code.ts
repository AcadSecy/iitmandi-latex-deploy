import { escapeLabel } from '../../../insert-plot/frontend/js/plot-code'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'

export type QrKind = 'link' | 'email' | 'text'

export type QrInput = {
  kind: QrKind
  /** The link, the address or the text, as typed */
  content: string
  /** Only for an email address */
  subject: string
}

export const QR_NEEDS: PreambleNeeds = { packages: [{ name: 'qrcode' }] }
export const MIN_SIZE = 1
export const MAX_SIZE = 6
/** Longer codes take LaTeX many seconds, and phones cannot read them */
export const MAX_LENGTH = 400
/** The smallest square, in millimetres, that phones read without trouble */
const LEAST_SQUARE = 0.5

export type QrProblem =
  | { kind: 'empty' }
  | { kind: 'letters'; letters: string }
  | { kind: 'email' }
  | { kind: 'long'; length: number }

// The LaTeX package writes ASCII only. In a link, other letters have a
// standard spelling: %C3%A9, or xn-- in the name of the site.
function asciiLink(link: string) {
  if (!/[^\x20-\x7e]/.test(link)) return link
  const [, start, host, rest] = /^(\w+:\/\/)([^/?#]*)(.*)$/s.exec(link) ?? [
    '',
    '',
    '',
    link,
  ]
  let site = host
  if (/[^\x20-\x7e]/.test(host)) {
    try {
      site = new URL(`http://${host}`).host
    } catch {
      return link
    }
  }
  return (
    start +
    site +
    // toWellFormed: half of an emoji has no spelling
    rest.replace(/[^\x20-\x7e]+/gu, letters =>
      /\p{Cs}/u.test(letters) ? letters : encodeURIComponent(letters)
    )
  )
}

// localhost:3000 has none, tel:98765 has one
const hasScheme = (link: string) =>
  /^(?:(?:tel|smsto|sms|geo):|[a-z][a-z\d+.-]*:(?!\d))/i.test(link)

/** What the code holds: the text that a phone shows or opens */
export function qrText({ kind, content, subject }: QrInput): string {
  if (kind === 'text') return content.replace(/\r\n?/g, '\n').trim()
  const line = content.trim()
  if (line === '') return ''
  if (kind === 'link') {
    // phones open a link only when it says how
    return asciiLink(hasScheme(line) ? line : `https://${line}`)
  }
  const address = line.replace(/^mailto:/i, '')
  return (
    `mailto:${address}` +
    (subject.trim() ? `?subject=${encodeURIComponent(subject.trim())}` : '')
  )
}

export function qrProblem(input: QrInput): QrProblem | null {
  const text = qrText(input)
  if (text === '') return { kind: 'empty' }
  if (
    input.kind === 'email' &&
    !/^mailto:[^\s@,;?&<>]+@[^\s@,;?&<>]+\.[^\s@,;?&<>.]+(\?|$)/.test(text)
  ) {
    return { kind: 'email' }
  }
  const letters = [...new Set(text.match(/[^\n\x20-\x7e]/gu) ?? [])]
  if (letters.length > 0) {
    return { kind: 'letters', letters: letters.slice(0, 5).join(' ') }
  }
  if (text.length > MAX_LENGTH) return { kind: 'long', length: text.length }
  return null
}

/**
 * Text for \qrcode{...}. The package knows each of these escapes; they also
 * work where the text has been read before, as in a frame of beamer. There
 * plain spaces would get lost.
 */
export const escapeQr = (text: string) =>
  text.replace(/[\\{}$&#%_^~ ]/g, '\\$&').replace(/\n/g, '\\?')

/** The size that phones need for `modules` squares a side, in half centimetres */
export const sizeFor = (modules: number) =>
  Math.ceil((modules * LEAST_SQUARE) / 5) / 2

export const isDense = (modules: number, size: number) =>
  (size * 10) / modules < LEAST_SQUARE

export function qrCode({
  text,
  size,
  caption,
}: {
  text: string
  size: number
  caption: string
}) {
  const below = caption.replace(/\s+/g, ' ').trim()
  return [
    '\\begin{center}',
    // the star: hyperref would draw a frame on the code, which hides its edge
    `  \\qrcode*[height=${size}cm]{${escapeQr(text)}}${below ? '\\\\[6pt]' : ''}`,
    ...(below ? [`  ${escapeLabel(below)}`] : []),
    '\\end{center}',
  ].join('\n')
}

/** Whether pdfLaTeX has no font for some of the letters, as in Hindi */
export const needsOtherFont = (text: string) =>
  /[^\u0000-\u017f\u2010-\u2026\u20ac]/.test(text)

/** A link or an address in the selected text, to start with */
export function fromSelection(selection: string): Partial<QrInput> {
  const text = selection.trim()
  const link = /^(?:\\(?:url|href)\{)?(https?:\/\/[^\s{}]+)\}?/.exec(text)
  if (link) {
    return { kind: 'link', content: link[1].replace(/\\([%#&_~])/g, '$1') }
  }
  if (/^[^\s@\\{}]+@[^\s@\\{}]+\.\w+$/.test(text)) {
    return { kind: 'email', content: text }
  }
  return {}
}
