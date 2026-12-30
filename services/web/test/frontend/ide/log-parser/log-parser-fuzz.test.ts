import { expect } from 'chai'
import LatexLogParser, {
  findRunawayArgumentLine,
} from '@/ide/log-parser/latex-log-parser'
import { splitFilePath } from '@/ide/log-parser/log-text-utils'
import HumanReadableLogs from '@/ide/human-readable-logs/HumanReadableLogs'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const LOG_LINES = [
  'This is pdfTeX, Version 3.141592653',
  '(./main.tex (./a (copy).tex',
  '! Undefined control sequence.',
  'l.10 \\foo',
  'Runaway argument?',
  '{hello ^^M \\par \\end{document}',
  '! File ended while scanning use of \\foo.',
  'Package a(b Warning: weird name',
  '(a(b) continuation line',
  'Package a+b Warning: plus name',
  '(a+b) next line',
  'Missing character: There is no 😀 in font cmr10!',
  'क्ष\u200Dत्र مرحبا \u2028 \\',
  '',
]

describe('log parser random cut-off logs and hostile lines', function () {
  this.timeout(3000)

  it('handles cut-off logs, regex metacharacters in package names, 200kB lines, and long runaway snippets', function () {
    const rng = mulberry32(77777)
    for (let i = 0; i < 300; i++) {
      const n = 1 + Math.floor(rng() * 14)
      const sep = ['\n', '\r\n', '\r'][Math.floor(rng() * 3)]
      let log = Array.from(
        { length: n },
        () => LOG_LINES[Math.floor(rng() * LOG_LINES.length)]
      ).join(sep)
      if (rng() < 0.7 && log.length > 0) {
        log = log.slice(0, Math.floor(rng() * log.length))
      }
      HumanReadableLogs.parse(log, { ignoreDuplicates: rng() < 0.5 })
    }

    const parenPkg = new LatexLogParser(
      '\nPackage a(b Warning: hi\n(a(b) line2\n\n'
    ).parse()
    expect(parenPkg.warnings[0].message).to.equal(
      'Package a(b Warning: hi line2'
    )

    const redosPkg = new LatexLogParser(
      `\nPackage a(a+)+b Warning: hi\n(a${'a'.repeat(40)}!\n\n`
    ).parse()
    expect(redosPkg.warnings).to.have.length(1)

    const hugePkg = new LatexLogParser(
      `\nPackage ${'a'.repeat(200_000)} Warning: x\n\n`
    ).parse()
    expect(hugePkg.warnings).to.have.length(1)

    expect(splitFilePath('./chapters/chapter (copy).tex [1]')).to.deep.equal([
      './chapters/chapter (copy).tex',
      ' [1]',
    ])
    expect(splitFilePath('a/b (c) '.repeat(25_000))[0]).to.equal('a/b')

    expect(
      findRunawayArgumentLine(
        {
          raw: 'Runaway argument?',
          content: `{${'a '.repeat(5000)}\n! File ended while scanning use of \\foo.`,
        },
        `{${'a  '.repeat(5000)}`
      )
    ).to.equal(null)
  })
})
