// Runs LanguageTool (HTTP) and Harper (WebAssembly, in this process) over
// LaTeX files and prints every finding with its rule, category and text.
//
// usage: node check.mjs [--lt URL] [--raw] [--expected FILE] FILE.tex...
//   --raw sends the LaTeX source as it is, without separating prose
//   --expected marks which findings hit a seeded error
//
// Spelling findings are counted apart: the editor's Hunspell checker already
// covers spelling, so grammar is judged on the rest.
import fs from 'node:fs'
import { LocalLinter, Dialect } from 'harper.js'
import { binary } from 'harper.js/binary'
import { annotate, compact, wordCount } from './latex-mask.mjs'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  if (i === -1) return fallback
  const [value] = args.splice(i, 2).slice(1)
  return value
}
const flag = name => {
  const i = args.indexOf(name)
  if (i !== -1) args.splice(i, 1)
  return i !== -1
}
const ltUrl = opt('--lt', 'http://127.0.0.1:8010')
const expectedFile = opt('--expected')
const raw = flag('--raw')
const files = args

const expected = expectedFile
  ? JSON.parse(fs.readFileSync(expectedFile, 'utf8'))
  : []

async function languageTool(src, annotation) {
  // LaTeX ignores repeated spaces, so the whitespace rule only adds noise.
  const body = new URLSearchParams({
    language: 'en-US',
    disabledRules: 'WHITESPACE_RULE,CONSECUTIVE_SPACES',
  })
  if (raw) body.set('text', src)
  else body.set('data', JSON.stringify({ annotation }))
  const started = performance.now()
  const r = await fetch(ltUrl + '/v2/check', { method: 'POST', body })
  const data = await r.json()
  const ms = performance.now() - started
  return {
    ms,
    findings: data.matches.map(m => ({
      start: m.offset,
      end: m.offset + m.length,
      rule: m.rule.id,
      spelling: m.rule.id.startsWith('MORFOLOGIK_RULE'),
      category: m.rule.category.id,
      message: m.shortMessage || m.message,
      suggestion: m.replacements[0]?.value,
    })),
  }
}

const harper = new LocalLinter({ binary, dialect: Dialect.American })
await harper.setup()
// LaTeX ignores repeated spaces; the Oxford comma is a house-style choice.
await harper.setLintConfig({
  ...(await harper.getLintConfig()),
  Spaces: false,
  NoFrenchSpaces: false,
  OxfordComma: false,
})
async function harperCheck(src, annotation) {
  const { text, map } = raw
    ? { text: src, map: [...src, ''].map((_, k) => k) }
    : compact(annotation)
  const started = performance.now()
  const lints = await harper.lint(text, { language: 'plaintext' })
  const ms = performance.now() - started
  return {
    ms,
    findings: lints.map(l => {
      const span = l.span()
      return {
        start: map[span.start],
        end: map[span.end],
        rule: l.lint_kind(),
        spelling: l.lint_kind() === 'Spelling',
        category: l.lint_kind(),
        message: l.message(),
        suggestion: l.suggestions()[0]?.get_replacement_text?.(),
      }
    }),
  }
}

// Harper reports positions in characters; LanguageTool in UTF-16 code units.
// The fixtures are ASCII, where the two agree.
function hits(src, finding) {
  return expected.filter(e => {
    const at = src.indexOf(e.snippet)
    return (
      at !== -1 && finding.start < at + e.snippet.length && finding.end > at
    )
  })
}

const report = { raw, files: [] }
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  const annotation = annotate(src)
  const entry = { file, words: wordCount(annotation), tools: {} }
  for (const [name, run] of [
    ['languagetool', languageTool],
    ['harper', harperCheck],
  ]) {
    const { ms, findings } = await run(src, annotation)
    for (const f of findings) {
      f.text = src.slice(f.start, f.end).replace(/\s+/g, ' ')
      f.line = src.slice(0, f.start).split('\n').length
      f.hits = hits(src, f).map(e => e.id)
    }
    const found = new Set(findings.flatMap(f => f.hits))
    entry.tools[name] = {
      ms: Math.round(ms),
      findings,
      spelling: findings.filter(f => f.spelling).length,
      grammar: findings.filter(f => !f.spelling).length,
      seededFound: expected.length
        ? [...found].sort((a, b) => a - b)
        : undefined,
      grammarNotSeeded: findings.filter(f => !f.spelling && !f.hits.length)
        .length,
    }
  }
  report.files.push(entry)
}
console.log(JSON.stringify(report, null, 1))
