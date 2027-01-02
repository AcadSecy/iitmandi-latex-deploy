import {
  linesForHindi,
  readHindiSetup,
} from '../../../hindi-typing/frontend/js/hindi-setup'

const HINDI = /\\texthindi\{([^{}]*)\}/g

/**
 * The slide with Hindi as this document prints it, and the lines that its main
 * file lacks for that.
 */
export function withHindi(
  code: string,
  main: string
): { code: string; lines: string[] } {
  if (!code.includes('\\texthindi{')) return { code, lines: [] }
  const setup = readHindiSetup(main)
  if (!setup) return { code, lines: linesForHindi(main) }
  const { open, close } = setup.wrap ?? { open: '', close: '' }
  return {
    code: code.replace(HINDI, (_, words: string) => open + words + close),
    lines: [],
  }
}
