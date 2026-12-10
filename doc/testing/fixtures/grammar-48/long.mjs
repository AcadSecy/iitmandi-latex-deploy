// Times both checkers on a long document, as a whole and one paragraph at a
// time (what an editor would send after an edit). Prints JSON.
// usage: node long.mjs FILE.tex [--lt URL]
import fs from 'node:fs'
import { LocalLinter, Dialect } from 'harper.js'
import { binary } from 'harper.js/binary'
import { annotate, compact, wordCount } from './latex-mask.mjs'

const file = process.argv[2]
const ltUrl = process.argv.includes('--lt')
  ? process.argv[process.argv.indexOf('--lt') + 1]
  : 'http://127.0.0.1:8010'
const src = fs.readFileSync(file, 'utf8')
const paragraphs = src
  .split(/\n\s*\n/)
  .map(p => annotate(p))
  .filter(a => wordCount(a) > 0)

const stats = times => {
  const s = [...times].sort((a, b) => a - b)
  const at = q => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]
  return {
    count: s.length,
    totalMs: Math.round(s.reduce((a, b) => a + b, 0)),
    p50Ms: +at(0.5).toFixed(1),
    p95Ms: +at(0.95).toFixed(1),
    maxMs: +s[s.length - 1].toFixed(1),
  }
}

async function lt(annotation) {
  const body = new URLSearchParams({
    language: 'en-US',
    disabledRules: 'WHITESPACE_RULE,CONSECUTIVE_SPACES',
    data: JSON.stringify({ annotation }),
  })
  const started = performance.now()
  const r = await fetch(ltUrl + '/v2/check', { method: 'POST', body })
  const data = await r.json()
  return { ms: performance.now() - started, matches: data.matches.length }
}

const rssMiB = () => Math.round(process.memoryUsage().rss / 2 ** 20)
const report = {
  file,
  chars: src.length,
  words: wordCount(annotate(src)),
  paragraphs: paragraphs.length,
}
const rssStart = rssMiB()
const harper = new LocalLinter({ binary, dialect: Dialect.American })
const setupStart = performance.now()
await harper.setup()
await harper.setLintConfig({
  ...(await harper.getLintConfig()),
  Spaces: false,
  NoFrenchSpaces: false,
  OxfordComma: false,
})
report.harperSetupMs = Math.round(performance.now() - setupStart)
report.harperRssAfterSetupMiB = rssMiB() - rssStart

async function hp(annotation) {
  const { text } = compact(annotation)
  const started = performance.now()
  const lints = await harper.lint(text, { language: 'plaintext' })
  return { ms: performance.now() - started, matches: lints.length }
}

for (const [name, run] of [
  ['languagetool', lt],
  ['harper', hp],
]) {
  // A first pass warms caches and the JIT; the second is what is reported.
  for (const p of paragraphs.slice(0, 20)) await run(p)
  const whole = await run(annotate(src))
  const times = []
  let matches = 0
  for (const p of paragraphs) {
    const r = await run(p)
    times.push(r.ms)
    matches += r.matches
  }
  report[name] = {
    wholeDocumentMs: Math.round(whole.ms),
    wholeDocumentFindings: whole.matches,
    perParagraph: stats(times),
    perParagraphFindings: matches,
  }
}
report.harperRssAtEndMiB = rssMiB() - rssStart
console.log(JSON.stringify(report, null, 1))
