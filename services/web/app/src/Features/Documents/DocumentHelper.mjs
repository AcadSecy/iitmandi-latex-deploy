/* eslint-disable
    max-len,
    no-cond-assign,
*/
// TODO: This file was created by bulk-decaffeinate.
// Fix any style issues and re-enable lint.
/*
 * decaffeinate suggestions:
 * DS101: Remove unnecessary use of Array.from
 * DS102: Remove unnecessary code created because of implicit returns
 * DS207: Consider shorter variations of null checks
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
let DocumentHelper

// LaTeX's accent commands, as the characters that Unicode puts after a letter
const ACCENTS = {
  '`': '\u0300',
  "'": '\u0301',
  '^': '\u0302',
  '~': '\u0303',
  '=': '\u0304',
  u: '\u0306',
  '.': '\u0307',
  '"': '\u0308',
  r: '\u030a',
  H: '\u030b',
  v: '\u030c',
  d: '\u0323',
  c: '\u0327',
  k: '\u0328',
  b: '\u0331',
}

/**
 * Write \"o, \'{e} and \c{c} as ö, é and ç
 */
function composeAccents(string) {
  return string
    .replace(
      /\\([`'^"~=.])\s*(?:{\s*\\?([a-zA-Z])\s*}|\\?([a-zA-Z]))/g,
      (command, accent, inBraces, letter) =>
        (inBraces ?? letter) + ACCENTS[accent]
    )
    .replace(
      /\\([uvHcdbkr])(?:\s*{\s*([a-zA-Z])\s*}|\s+([a-zA-Z]))/g,
      (command, accent, inBraces, letter) =>
        (inBraces ?? letter) + ACCENTS[accent]
    )
    .normalize('NFC')
}

export default DocumentHelper = {
  getTitleFromTexContent(content, maxContentToScan) {
    if (maxContentToScan == null) {
      maxContentToScan = 30000
    }
    const lines = DocumentHelper._getLinesFromContent(content, maxContentToScan)
    // a comment often holds an older title, so look there last
    const linesWithoutComments = lines.map(line =>
      line.replace(/((?:^|[^\\])(?:\\\\)*)%.*$/, '$1')
    )
    return (
      DocumentHelper._findTitle(linesWithoutComments.join('\n')) ??
      DocumentHelper._findTitle(lines.join('\n'))
    )
  },

  _findTitle(text) {
    const TITLE = /\\[tT]itle\*?\s*(?:\[([^\]]*)\]\s*(?={)|\[([^\]]+)\]|(?={))/g
    for (const match of text.matchAll(TITLE)) {
      let backslashes = 0
      for (let i = match.index - 1; i >= 0 && text[i] === '\\'; i--) {
        backslashes++
      }
      if (backslashes % 2 === 1) {
        continue
      }
      // prefer {full title} over [short title], falling back to [short title]
      const candidates =
        match[2] != null
          ? [match[2]]
          : [
              DocumentHelper._getArgument(
                text,
                match.index + match[0].length
              ) ?? '',
              ...(match[1] != null ? [match[1]] : []),
            ]
      for (const title of candidates) {
        const detexed = DocumentHelper.detex(
          composeAccents(
            DocumentHelper._removeFootnotes(title)
              // handle line breaks before accents and \& so "\\" never runs into what follows
              .replace(/\\\\(?:\*?\s*\[[^\]]*\])?/g, ' ')
          )
            // detex takes "\&" and "\%" for commands
            .replace(/\\([&%#_])/g, '$1')
            // a title can be over several lines
            .replace(/\s+/g, ' ')
        )
        if (detexed) {
          return detexed
        }
      }
    }
    return null
  },

  /**
   * The text between the brace at `start` and the one that closes it
   */
  _getArgument(text, start) {
    let depth = 0
    for (let i = start; i < Math.min(text.length, start + 5000); i++) {
      if (text[i] === '\\') {
        i++
      } else if (text[i] === '{') {
        depth++
      } else if (text[i] === '}') {
        depth--
        if (depth === 0) {
          return text.slice(start + 1, i)
        }
      }
    }
    return null
  },

  _removeFootnotes(title) {
    let match
    while (
      (match = title.match(/\\(?:thanks|footnote)\s*(?:\[[^\]]*\]\s*)?(?={)/))
    ) {
      const start = match.index + match[0].length
      const note = DocumentHelper._getArgument(title, start)
      const end = note == null ? title.length : start + note.length + 2
      title = title.slice(0, match.index) + title.slice(end)
    }
    return title
  },

  contentHasDocumentclass(content, maxContentToScan) {
    if (maxContentToScan == null) {
      maxContentToScan = 30000
    }
    for (const line of Array.from(
      DocumentHelper._getLinesFromContent(content, maxContentToScan)
    )) {
      // We've had problems with this regex locking up CPU.
      // Previously /.*\\documentclass/ would totally lock up on lines of 500kb (data text files :()
      // This regex will only look from the start of the line, including whitespace so will return quickly
      // regardless of line length.
      // \documentstyle is what documents from before 1994 have.
      if (line.match(/^\s*\\document(?:class|style)/)) {
        return true
      }
    }

    return false
  },

  detex(string) {
    return string
      .replace(/\\LaTeX/g, 'LaTeX')
      .replace(/\\TeX/g, 'TeX')
      .replace(/\\TikZ/g, 'TikZ')
      .replace(/\\BibTeX/g, 'BibTeX')
      .replace(/\\\[[A-Za-z0-9. ]*\]/g, ' ') // line spacing
      .replace(/\\(?:[a-zA-Z]+|.|)/g, '')
      .replace(/{}|~/g, ' ')
      .replace(/[${}]/g, '')
      .replace(/ +/g, ' ')
      .trim()
  },

  _getLinesFromContent(content, maxContentToScan) {
    if (typeof content === 'string') {
      return content.substring(0, maxContentToScan).split('\n')
    } else {
      return content
    }
  },
}
