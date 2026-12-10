// Splits LaTeX source into prose and markup, for a grammar checker.
//
// annotate(source) returns LanguageTool's annotation list: {text} for prose,
// {markup, interpretAs} for everything else. interpretAs stands in for the
// markup inside a sentence: "x" for math and code, "1" for a reference,
// "[1]" for a citation, a blank line after a heading.
//
// plain(annotation) gives the same prose as one string of exactly the
// source's length (markup is replaced by its stand-in, padded with spaces),
// so a checker's offsets point straight back into the source.

const TEXT_ARG = new Set([
  'section',
  'subsection',
  'subsubsection',
  'chapter',
  'paragraph',
  'subparagraph',
  'part',
  'caption',
  'footnote',
  'title',
  'emph',
  'textbf',
  'textit',
  'textsl',
  'textsc',
  'underline',
  'textrm',
  'textsf',
  'mbox',
  'text',
  'author',
  'date',
  'alert',
  'textup',
  'textmd',
])
const HEADING = new Set([
  'section',
  'subsection',
  'subsubsection',
  'chapter',
  'paragraph',
  'subparagraph',
  'part',
  'caption',
  'title',
  'author',
  'date',
])
const REF = new Set([
  'ref',
  'eqref',
  'autoref',
  'cref',
  'Cref',
  'pageref',
  'nameref',
])
const CITE = new Set([
  'cite',
  'citep',
  'citet',
  'parencite',
  'textcite',
  'autocite',
])
const CODE = new Set([
  'texttt',
  'url',
  'path',
  'verb',
  'lstinline',
  'code',
  'SI',
  'si',
  'num',
])

// A one-word stand-in for math or code that keeps "a" or "an" right: the
// sound the content starts with when read aloud. A math letter is read by
// its name ("an n", "a k"), a word as a word ("an index", "a file").
function standIn(content, math) {
  const body = content.replace(/^[\\${(\[\s]+/, '')
  const first = body[0]?.toLowerCase() ?? ''
  const letterName = math && !/^[a-z]{2}/i.test(body)
  const vowel = letterName
    ? 'aefhilmnorsx'.includes(first)
    : 'aeiou'.includes(first)
  return vowel ? 'item' : 'value'
}
const SKIP_ENV = new Set([
  'verbatim',
  'lstlisting',
  'minted',
  'comment',
  'equation',
  'equation*',
  'align',
  'align*',
  'gather',
  'gather*',
  'multline',
  'multline*',
  'displaymath',
  'math',
  'tikzpicture',
  'filecontents',
])
const MATH_ENV = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'gather',
  'gather*',
  'multline',
  'multline*',
  'displaymath',
  'math',
])
const ESCAPES = {
  '%': '%',
  '&': '&',
  _: '_',
  '#': '#',
  $: '$',
  '{': '{',
  '}': '}',
}

export function annotate(src) {
  const out = []
  const text = t => {
    if (!t) return
    const last = out[out.length - 1]
    if (last && 'text' in last) last.text += t
    else out.push({ text: t })
  }
  const markup = (m, as = '') => {
    if (m) out.push({ markup: m, interpretAs: as })
  }

  // Index just past the brace group that opens at i, or -1.
  const group = (i, open = '{', close = '}') => {
    if (src[i] !== open) return -1
    let depth = 0
    for (let j = i; j < src.length; j++) {
      if (src[j] === '\\') {
        j++
        continue
      }
      if (src[j] === open) depth++
      else if (src[j] === close && --depth === 0) return j + 1
    }
    return src.length
  }

  let i = 0
  let tableDepth = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '%') {
      const end = src.indexOf('\n', i)
      const stop = end === -1 ? src.length : end
      markup(src.slice(i, stop))
      i = stop
    } else if (c === '$') {
      const display = src[i + 1] === '$'
      const close = src.indexOf(display ? '$$' : '$', i + (display ? 2 : 1))
      const stop = close === -1 ? src.length : close + (display ? 2 : 1)
      markup(src.slice(i, stop), standIn(src.slice(i, stop), true))
      i = stop
    } else if (c === '\\') {
      const next = src[i + 1]
      if (next === '(' || next === '[') {
        const closer = next === '(' ? '\\)' : '\\]'
        const close = src.indexOf(closer, i + 2)
        const stop = close === -1 ? src.length : close + 2
        markup(src.slice(i, stop), standIn(src.slice(i, stop), true))
        i = stop
        continue
      }
      if (next === '\\') {
        markup('\\\\', '\n')
        i += 2
        continue
      }
      if (next && ESCAPES[next]) {
        markup(src.slice(i, i + 2), ESCAPES[next])
        i += 2
        continue
      }
      if (next === ' ' || next === ',' || next === ';' || next === '!') {
        markup(src.slice(i, i + 2), ' ')
        i += 2
        continue
      }
      const m = /^\\([A-Za-z@]+)(\*?)/.exec(src.slice(i))
      if (!m) {
        markup(src.slice(i, i + 2))
        i += 2
        continue
      }
      const name = m[1]
      let j = i + m[0].length
      if (name === 'verb' || name === 'lstinline') {
        const delim = src[j]
        const close = src.indexOf(delim, j + 1)
        const stop = close === -1 ? src.length : close + 1
        markup(src.slice(i, stop), standIn(src.slice(j + 1, stop - 1), false))
        i = stop
        continue
      }
      if (name === 'begin' || name === 'end') {
        const stop = group(j)
        const env = stop === -1 ? '' : src.slice(j + 1, stop - 1)
        if (name === 'begin' && SKIP_ENV.has(env)) {
          const endTag = `\\end{${env}}`
          const close = src.indexOf(endTag, stop)
          const finish = close === -1 ? src.length : close + endTag.length
          markup(src.slice(i, finish), MATH_ENV.has(env) ? 'value' : '\n\n')
          i = finish
          continue
        }
        if (env.startsWith('tabular')) tableDepth += name === 'begin' ? 1 : -1
        // Skip an environment's own arguments, such as tabular's column spec.
        let finish = stop === -1 ? j : stop
        while (
          name === 'begin' &&
          (src[finish] === '{' || src[finish] === '[')
        ) {
          finish = group(finish, src[finish], src[finish] === '{' ? '}' : ']')
        }
        markup(src.slice(i, finish), '\n\n')
        i = finish
        continue
      }
      // Optional arguments are never prose here.
      while (src[j] === '[') j = group(j, '[', ']')
      if (TEXT_ARG.has(name) && src[j] === '{') {
        const stop = group(j)
        markup(src.slice(i, j + 1), HEADING.has(name) ? '\n\n' : '')
        out.push(...annotate(src.slice(j + 1, stop - 1)))
        markup('}', HEADING.has(name) ? '\n\n' : '')
        i = stop
        continue
      }
      if (name === 'href' && src[j] === '{') {
        const urlEnd = group(j)
        const stop = group(urlEnd)
        markup(src.slice(i, urlEnd + 1))
        out.push(...annotate(src.slice(urlEnd + 1, stop - 1)))
        markup('}')
        i = stop
        continue
      }
      let stop = j
      while (src[stop] === '{') stop = group(stop)
      const as = REF.has(name)
        ? '1'
        : CITE.has(name)
          ? '[1]'
          : CODE.has(name)
            ? standIn(src.slice(j + 1, stop), false)
            : name === 'item'
              ? '\n'
              : name === 'ldots' || name === 'dots'
                ? '...'
                : name === 'LaTeX' || name === 'TeX'
                  ? name
                  : name === 'textbar'
                    ? '|'
                    : ''
      markup(src.slice(i, stop), as)
      i = stop
    } else if (c === '~') {
      markup('~', ' ')
      i++
    } else if (c === '{' || c === '}') {
      markup(c)
      i++
    } else if (c === '&' && tableDepth > 0) {
      markup('&', '\n')
      i++
    } else if (src.startsWith('``', i) || src.startsWith("''", i)) {
      markup(src.slice(i, i + 2), '"')
      i += 2
    } else {
      let j = i
      while (j < src.length && !"%$\\~{}&`'".includes(src[j])) j++
      if (j === i) j++
      text(src.slice(i, j))
      i = j
    }
  }
  return out
}

export function plain(annotation) {
  return annotation
    .map(part => {
      if ('text' in part) return part.text
      const as = part.interpretAs.slice(0, part.markup.length)
      return as + ' '.repeat(part.markup.length - as.length)
    })
    .join('')
}

export function wordCount(annotation) {
  return annotation
    .filter(p => 'text' in p)
    .map(p => p.text.split(/\s+/).filter(w => /[A-Za-z]/.test(w)).length)
    .reduce((a, b) => a + b, 0)
}

// The prose with each piece of markup replaced by its stand-in only, and a
// map from each position in that text to a position in the source, so a
// checker's spans can be moved back. No padding, so no stray spaces before
// punctuation.
export function compact(annotation) {
  let text = ''
  const map = []
  let at = 0
  for (const part of annotation) {
    if ('text' in part) {
      for (let k = 0; k < part.text.length; k++) map.push(at + k)
      text += part.text
      at += part.text.length
    } else {
      for (let k = 0; k < part.interpretAs.length; k++) map.push(at)
      text += part.interpretAs
      at += part.markup.length
    }
  }
  map.push(at)
  return { text, map }
}
