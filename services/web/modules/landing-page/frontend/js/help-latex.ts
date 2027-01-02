// Writes the help page as a LaTeX document. It reads the page itself and not a
// .tex file, because the settings of the site decide which parts are there.

export type SourceLine = { text: string; element: Element | null }

const PREAMBLE = String.raw`% !TEX program = xelatex
\documentclass{article}
\usepackage[a4paper,margin=2.5cm]{geometry}
\usepackage{fontspec,graphicx,float,xurl}
\usepackage[hidelinks]{hyperref}
\IfFontExistsTF{FreeSerif.otf}
  {\newfontfamily\devanagarifont[Script=Devanagari]{FreeSerif.otf}}
  {\newfontfamily\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}}
\setcounter{secnumdepth}{0}
\sloppy
% Shows the picture, or its description while the file is not in the project
\newcommand{\screenshot}[2]{%
  \IfFileExists{#1.png}{%
    \includegraphics[width=0.8\linewidth,
      height=0.4\textheight,keepaspectratio]{#1.png}%
  }{\fbox{\parbox{0.8\linewidth}{#2}}}}

\begin{document}`.split('\n')

const SPECIAL: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '"': '\\textquotedbl{}',
  '⋮': '\\ensuremath{\\vdots}',
  '\u00a0': '~',
}

const HEADINGS: Record<string, string> = {
  H2: 'section',
  H3: 'subsection',
  H4: 'subsubsection',
  // a question that unfolds
  SUMMARY: 'subsection',
}

const INLINE = new Set(['A', 'BR', 'CODE', 'EM', 'SPAN', 'STRONG'])
const LABEL = /^[\w:.-]+$/

function escapeText(text: string) {
  return text
    .replace(/\s*\n\s*/g, ' ')
    .replace(/[\\~^"⋮\u00a0{}$&#_%]/g, char => SPECIAL[char] ?? `\\${char}`)
    .replace(/\p{Script=Devanagari}+/gu, '{\\devanagarifont $&}')
}

function writeInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeText(node.textContent!)
  if (!(node instanceof Element)) return ''
  const content = Array.from(node.childNodes, writeInline).join('')
  switch (node.tagName) {
    case 'STRONG':
      return `\\textbf{${content}}`
    case 'EM':
      return `\\emph{${content}}`
    case 'CODE':
      return `\\texttt{${content}}`
    case 'BR':
      return '\\newline '
    case 'A': {
      const link = node as HTMLAnchorElement
      const target = link.getAttribute('href') ?? ''
      if (target.startsWith('#')) {
        const label = target.slice(1)
        return LABEL.test(label) ? `\\hyperref[${label}]{${content}}` : content
      }
      if (!/^(?:https?:\/\/|mailto:)/i.test(link.href)) return content
      const address = link.href
        .replace(
          /[\\{}^]/g,
          char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
        )
        .replace(/[%#&]/g, '\\$&')
      return `\\href{${address}}{${content}}`
    }
    default:
      return content
  }
}

export function writeHelpAsLatex(article: Element): SourceLine[] {
  const lines: SourceLine[] = PREAMBLE.map(text => ({ text, element: null }))

  function add(element: Element | null, ...texts: string[]) {
    for (const text of texts) lines.push({ text, element })
  }

  // Runs of text become lines of their own, between the blocks around them
  function writeContent(parent: Element, indent: string, before = '') {
    let text = ''
    function flush() {
      const line = (before + text.trimStart()).replace(/ +/g, ' ').trim()
      if (line) add(parent, indent + line)
      text = before = ''
    }
    for (const child of parent.childNodes) {
      if (child instanceof Element && !INLINE.has(child.tagName)) {
        flush()
        writeBlock(child, indent)
      } else {
        text += writeInline(child)
      }
    }
    flush()
  }

  function writeBlock(element: Element, indent: string) {
    if (element.matches('.help-back-to-top')) return
    if (element.matches('.help-contents')) {
      add(null, '')
      add(element, '\\tableofcontents')
      return
    }
    switch (element.tagName) {
      case 'H1':
        add(element, `\\title{${writeInline(element)}}`, '\\date{}')
        add(element, '\\maketitle')
        break
      case 'H2':
      case 'H3':
      case 'H4':
      case 'SUMMARY': {
        const id = element.id || element.closest('details')?.id
        const title = writeInline(element).trim()
        add(null, '')
        add(
          element,
          `\\${HEADINGS[element.tagName]}{${title}}` +
            (id && LABEL.test(id) ? `\\label{${id}}` : '')
        )
        break
      }
      case 'UL':
      case 'OL': {
        const list = element.tagName === 'UL' ? 'itemize' : 'enumerate'
        add(element, `${indent}\\begin{${list}}`)
        for (const item of element.children) {
          writeContent(item, `${indent}  `, '\\item ')
        }
        add(element, `${indent}\\end{${list}}`)
        break
      }
      case 'PRE': {
        const text = element.textContent!
        const code = text.split('\n')
        if (text.includes('\\end{verbatim}')) {
          add(
            element,
            ...code.map(line => `\\texttt{${escapeText(line)}}\\par`)
          )
        } else {
          add(element, '\\begin{verbatim}', ...code, '\\end{verbatim}')
        }
        break
      }
      case 'FIGURE': {
        const image = element.querySelector('img')
        if (!image) break
        const name = image.src.replace(/^.*\/|\.\w+(\?.*)?$/g, '')
        const alt = escapeText(image.alt)
        const caption = element.querySelector('figcaption')
        add(
          element,
          `${indent}\\begin{figure}[H]`,
          `${indent}  \\centering`,
          `${indent}  ${/^[\w.-]+$/.test(name) ? `\\screenshot{${name}}{${alt}}` : alt}`,
          `${indent}  \\caption{${caption ? writeInline(caption) : ''}}`,
          `${indent}\\end{figure}`
        )
        break
      }
      case 'P':
        add(null, '')
        writeContent(element, indent)
        add(null, '')
        break
      default:
        writeContent(element, indent)
    }
  }

  writeContent(article, '')
  add(null, '', '\\end{document}')
  // Parts that each ask for an empty line around them need only one
  return lines.filter(
    ({ text, element }, i) =>
      text !== '' || element || lines[i - 1]?.text !== ''
  )
}
