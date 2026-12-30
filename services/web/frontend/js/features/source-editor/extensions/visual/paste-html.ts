import { EditorView } from '@codemirror/view'
import { Prec } from '@codemirror/state'
import {
  insertPastedContent,
  pastedContent,
  storePastedContent,
} from './pasted-content'
import { debugConsole } from '@/utils/debugging'
import { escapeLatex } from '../../utils/escape-latex'
import {
  isBlockContainingElement,
  isBlockElement,
  isElementNode,
  isInlineElement,
  isTextNode,
  shouldRemoveEmptyBlockElement,
} from './html-elements'

export const pasteHtml = [
  Prec.highest(
    EditorView.domEventHandlers({
      paste(event, view) {
        const { clipboardData } = event

        if (!clipboardData) {
          return false
        }

        // only handle pasted HTML
        if (!clipboardData.types.includes('text/html')) {
          return false
        }

        // ignore text/html from VS Code
        if (
          clipboardData.types.includes('application/vnd.code.copymetadata') ||
          clipboardData.types.includes('vscode-editor-data')
        ) {
          return false
        }

        const html = clipboardData.getData('text/html').trim()
        const text = clipboardData.getData('text/plain').trim()

        if (html.length === 0) {
          return false
        }

        try {
          const latex = convertHtmlStringToLatex(
            html,
            clipboardData.files.length
          )

          // if there's no latex conversion, use plain text version
          if (latex === null) {
            return false
          }

          // if there's no formatting, use the plain text version
          if (latex === text && clipboardData.files.length === 0) {
            return false
          }

          view.dispatch(insertPastedContent(view, { latex, text }))
          view.dispatch(storePastedContent({ latex, text }, true))

          return true
        } catch (error) {
          debugConsole.error(error)

          // fall back to the default paste handler
          return false
        }
      },
    })
  ),
  pastedContent,
]

export function convertHtmlStringToLatex(
  html: string,
  filesLength: number
): string | null {
  const parser = new DOMParser()
  const { documentElement } = parser.parseFromString(html, 'text/html')

  // Do not process HTML as LaTeX when the clipboard contains files (e.g. images),
  // unless the HTML is from an Office application or is a table-only selection.
  if (
    filesLength > 0 &&
    !hasProgId(documentElement) &&
    !isOnlyTable(documentElement)
  ) {
    return null
  }

  const bodyElement = documentElement.querySelector('body')
  // DOMParser should always create a body element, so this is mostly for TypeScript
  if (!bodyElement) {
    return null
  }

  // If the only content is a code block, skip latex conversion
  if (onlyCode(bodyElement)) {
    return null
  }

  return htmlToLaTeX(bodyElement)
}

const removeUnwantedElements = (
  documentElement: HTMLElement,
  selector: string
) => {
  for (const element of documentElement.querySelectorAll(selector)) {
    element.remove()
  }
}

const findCodeContainingElement = (documentElement: HTMLElement) => {
  let result: HTMLElement | null

  // a code element
  result = documentElement.querySelector<HTMLElement>('code')
  if (result) {
    return result
  }

  // text that is laid out already, such as a .bib or .tex file in a browser
  return documentElement.querySelector<HTMLPreElement>('pre')
}

// return true if the text content of the first <code> element
// is the same as the text content of the whole document element
const onlyCode = (documentElement: HTMLElement) => {
  const codeElement = findCodeContainingElement(documentElement)

  return (
    codeElement?.textContent?.trim() === documentElement.textContent?.trim()
  )
}

const hasProgId = (documentElement: HTMLElement) => {
  const meta = documentElement.querySelector<HTMLMetaElement>(
    'meta[name="ProgId"]'
  )
  return meta && meta.content.trim().length > 0
}

// detect a table (probably pasted from desktop Excel)
const isOnlyTable = (documentElement: HTMLElement) => {
  const body = documentElement.querySelector<HTMLBodyElement>('body')

  return (
    body &&
    body.childElementCount === 1 &&
    body.firstElementChild!.nodeName === 'TABLE'
  )
}

const htmlToLaTeX = (bodyElement: HTMLElement) => {
  // remove style elements
  removeUnwantedElements(bodyElement, 'style')

  let before: string | null = null
  let after: string | null = null

  processFormulas(bodyElement)

  // formatting can't go across paragraphs in LaTeX
  splitFormattingAtBlocks(bodyElement)

  // repeat until the content stabilises
  do {
    before = bodyElement.textContent

    // normalise whitespace in text
    normaliseWhitespace(bodyElement)

    // replace unwanted whitespace in blocks
    processWhitespaceInBlocks(bodyElement)

    after = bodyElement.textContent
  } while (before !== after)

  // pre-process what a table cell can't hold
  processTableCells(bodyElement)

  // pre-process table elements
  processTables(bodyElement)

  // pre-process lists
  processLists(bodyElement)

  // keep the text of neighbouring blocks apart
  separateBlocks(bodyElement)

  // protect special characters in non-LaTeX text nodes
  protectSpecialCharacters(bodyElement)

  processMatchedElements(bodyElement)

  const text = bodyElement.textContent

  if (!text) {
    return ''
  }

  return (
    text
      // remove zero-width spaces (e.g. those added by Powerpoint)
      .replaceAll('​', '')
      // normalise multiple newlines
      .replaceAll(/\n{2,}/g, '\n\n')
      // only allow a single newline at the start and end
      .replaceAll(/(^\n+|\n+$)/g, '\n')
      // replace tab with 4 spaces (hard-coded indent unit)
      .replaceAll('\t', '    ')
  )
}

const trimInlineElements = (
  element: HTMLElement,
  precedingSpace = true
): boolean => {
  for (const node of element.childNodes) {
    if (isTextNode(node)) {
      let text = node.textContent!

      if (precedingSpace) {
        text = text.replace(/^\s+/, '')
      }

      if (text === '') {
        node.remove()
      } else {
        node.textContent = text
        precedingSpace = /\s$/.test(text)
      }
    } else if (isInlineElement(node)) {
      precedingSpace = trimInlineElements(node, precedingSpace)
    } else if (isBlockElement(node)) {
      precedingSpace = true // TODO
    } else {
      precedingSpace = false // TODO
    }
  }

  // TODO: trim whitespace at the end

  return precedingSpace
}

const processWhitespaceInBlocks = (documentElement: HTMLElement) => {
  trimInlineElements(documentElement)

  const walker = document.createTreeWalker(
    documentElement,
    NodeFilter.SHOW_ELEMENT,
    node =>
      isElementNode(node) && isFinishedText(node)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT
  )

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // TODO: remove leading newline from pre, code and textarea?
    if (isBlockContainingElement(node)) {
      // remove all text nodes directly inside elements that should only contain blocks
      for (const childNode of node.childNodes) {
        if (isTextNode(childNode)) {
          childNode.remove()
        }
      }
    }

    if (isBlockElement(node)) {
      trimInlineElements(node)

      if (shouldRemoveEmptyBlockElement(node)) {
        node.remove()
        // TODO: and parents?
      }
    }
  }
}

const normaliseWhitespace = (documentElement: HTMLElement) => {
  const walker = document.createTreeWalker(
    documentElement,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    node =>
      isElementNode(node) && isFinishedText(node)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT
  )

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isTextNode(node)) continue
    const text = node.textContent
    if (text !== null) {
      if (/^\s+$/.test(text)) {
        // replace nodes containing only whitespace (including non-breaking space) with a single space
        node.textContent = ' '
      } else {
        // collapse contiguous whitespace (except for non-breaking space) to a single space
        node.textContent = text.replaceAll(/[\n\r\f\t \u2028\u2029]+/g, ' ')
      }
    }
  }
}

const isElementContainingCode = (element: HTMLElement) =>
  element.nodeName === 'CODE' ||
  (element.nodeName === 'PRE' && element.style.fontFamily.includes('monospace'))

// code, and formulas that are LaTeX already
const isFinishedText = (element: HTMLElement) =>
  isElementContainingCode(element) || !!element.dataset.olFormula

const protectSpecialCharacters = (documentElement: HTMLElement) => {
  const walker = document.createTreeWalker(
    documentElement,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    node =>
      isElementNode(node) && isFinishedText(node)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT
  )

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (isTextNode(node)) {
      const text = node.textContent
      if (text) {
        node.textContent = escapeLatex(text)
      }
    }
  }
}

const processMatchedElements = (documentElement: HTMLElement) => {
  for (const item of selectors) {
    for (const element of documentElement.querySelectorAll<any>(
      item.selector
    )) {
      if (!item.match || item.match(element)) {
        // start the markup
        if (item.start) {
          const start = document.createTextNode(item.start(element))
          if (item.inside) {
            element.prepend(start)
          } else {
            element.before(start)
          }
        }

        // end the markup
        if (item.end) {
          const end = document.createTextNode(item.end(element))
          if (item.inside) {
            element.append(end)
          } else {
            element.after(end)
          }
        }
      }
    }
  }
}

const matchingParents = (element: HTMLElement, selector: string) => {
  const matches = []

  for (
    let ancestor = element.parentElement?.closest(selector);
    ancestor;
    ancestor = ancestor.parentElement?.closest(selector)
  ) {
    matches.push(ancestor)
  }

  return matches
}

const urlCharacterReplacements = new Map<string, string>([
  ['\\', '\\\\'],
  ['#', '\\#'],
  ['%', '\\%'],
  ['{', '%7B'],
  ['}', '%7D'],
])

const protectUrlCharacters = (url: string) => {
  // NOTE: add new characters to both this regex and urlCharacterReplacements
  return url.replaceAll(/[\\#%{}]/g, match => {
    const replacement = urlCharacterReplacements.get(match)
    if (!replacement) {
      throw new Error(`No replacement found for ${match}`)
    }
    return replacement
  })
}

const isSingleBraceGroup = (text: string) => {
  if (!text.startsWith('{') || !text.endsWith('}')) return false
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '\\') {
      i++
    } else if (char === '{') {
      depth++
    } else if (char === '}') {
      depth--
      if (depth === 0) return i === text.length - 1
    }
  }
  return false
}

const stripFormulaComments = (latex: string) =>
  latex
    .split('\n')
    .map(line => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '\\') {
          i++
        } else if (line[i] === '%') {
          return line.slice(0, i)
        }
      }
      return line
    })
    .join('\n')

/**
 * A formula of KaTeX, MathJax or Wikipedia holds the same formula several
 * times, for the eye and for screen readers, and often the LaTeX it was
 * written in. Only the LaTeX is wanted here.
 */
const processFormulas = (documentElement: HTMLElement) => {
  for (const source of documentElement.querySelectorAll(
    'annotation[encoding="application/x-tex"]'
  )) {
    const raw = source.textContent?.trim() ?? ''
    const unwrapped = isSingleBraceGroup(raw)
      ? raw.replace(/^\{\\(?:displaystyle|textstyle) ([^]*)\}$/, '$1')
      : raw
    // comments and empty lines break a formula once flattened onto one line
    const latex = stripFormulaComments(unwrapped)
      .replace(/\s*\n\s*/g, ' ')
      .trim()
    const inline =
      source.closest('.katex, mjx-container, .mwe-math-element') ??
      source.closest('math')
    if (!latex || !inline) continue
    const formula = inline.closest('.katex-display') ?? inline
    const isDisplay =
      formula.matches(
        '.katex-display, mjx-container[display="true"], .mwe-math-element-block'
      ) || source.closest('math')?.getAttribute('display') === 'block'
    const text = document.createElement('span')
    text.dataset.olFormula = 'true'
    if (/^\\begin\{(align|alignat|equation|gather|multline)\*?\}/.test(latex)) {
      text.textContent = latex
    } else {
      text.textContent = isDisplay ? `\\[${latex}\\]` : `\\(${latex}\\)`
    }
    formula.replaceWith(text)
  }
}

const formattingSelector = 'a,b,em,i,span,strong,sub,sup'

const isBreak = (node: Node) => isBlockElement(node) || node.nodeName === 'BR'

/**
 * Closes formatting before each block or line break inside it and opens it
 * again after, so that <b><p>one</p><p>two</p></b> becomes
 * <p><b>one</b></p><p><b>two</b></p>.
 */
const splitFormattingAtBlocks = (documentElement: HTMLElement) => {
  // Bold or italic set in the style of a block that holds other blocks
  for (const element of documentElement.querySelectorAll<HTMLElement>(
    '[style]'
  )) {
    if (isBlockElement(element) && [...element.childNodes].some(isBreak)) {
      const { fontWeight, fontStyle } = element.style
      const isBold = fontWeight === 'bold' || parseInt(fontWeight) >= 700
      const isItalic = fontStyle === 'italic'
      if (!isBold && !isItalic) continue
      const formatting = document.createElement('span')
      if (isBold) {
        formatting.style.fontWeight = fontWeight
        element.style.fontWeight = ''
      }
      if (isItalic) {
        formatting.style.fontStyle = fontStyle
        element.style.fontStyle = ''
      }
      formatting.append(...element.childNodes)
      element.append(formatting)
    }
  }

  const split = (element: HTMLElement) => {
    const isSplit = [...element.childNodes].some(isBreak)
    if (!isSplit) return
    let run: HTMLElement | null = null
    for (const child of [...element.childNodes]) {
      if (child.nodeName === 'BR' || child.nodeName === 'PRE') {
        run = null
        element.before(child)
      } else if (isBlockElement(child)) {
        run = null
        const inner = element.cloneNode(false) as HTMLElement
        inner.append(...child.childNodes)
        child.append(inner)
        element.before(child)
        split(inner)
      } else {
        if (!run) {
          run = element.cloneNode(false) as HTMLElement
          element.before(run)
        }
        run.append(child)
      }
    }
    element.remove()
  }

  // the innermost first, so that a break moves out one level at a time
  const elements = [
    ...documentElement.querySelectorAll<HTMLElement>(formattingSelector),
  ].reverse()
  for (const element of elements) {
    if (!element.closest('pre')) split(element)
  }
}

/** Writes what is a block in a cell as text: a cell holds one paragraph */
const processTableCells = (documentElement: HTMLElement) => {
  for (const table of [
    ...documentElement.querySelectorAll('td table, th table'),
  ].reverse()) {
    const text = document.createElement('span')
    for (const cell of table.querySelectorAll('caption, td, th')) {
      if (text.hasChildNodes()) text.append(' ')
      text.append(...cell.childNodes)
    }
    table.replaceWith(' ', text, ' ')
  }
  for (const list of [
    ...documentElement.querySelectorAll('td ol, td ul, th ol, th ul'),
  ].reverse()) {
    const text = document.createElement('span')
    const items = [...list.children].filter(child => child.nodeName === 'LI')
    items.forEach((item, index) => {
      if (index > 0) text.append(' ')
      if (items.length > 1) {
        text.append(list.nodeName === 'OL' ? `${index + 1}. ` : '• ')
      }
      text.append(...item.childNodes)
    })
    list.replaceWith(' ', text, ' ')
  }
  for (const lineBreak of documentElement.querySelectorAll(
    'caption br, td br, th br, h1 br, h2 br, h3 br, h4 br, h5 br'
  )) {
    lineBreak.replaceWith(' ')
  }
}

// blocks that are written without anything around them
const plainBlockSelector =
  'address,article,aside,dd,div,dt,figcaption,figure,footer,header,main,p,pre,section'

const siblingWithContent = (
  element: HTMLElement,
  direction: 'previousSibling' | 'nextSibling'
) => {
  let sibling = element[direction]
  while (sibling && !sibling.textContent?.trim()) sibling = sibling[direction]
  return sibling
}

/** Separates blocks from the text before and after them */
const separateBlocks = (documentElement: HTMLElement) => {
  for (const element of documentElement.querySelectorAll<HTMLElement>(
    plainBlockSelector
  )) {
    if (!hasContent(element) || element.dataset.olListItem) continue
    const separator = element.closest('caption,td,th') ? ' ' : '\n\n'
    const previous = siblingWithContent(element, 'previousSibling')
    // loose text with a space before a paragraph stays on its line
    const isApart =
      element.nodeName === 'P' && /\s$/.test(previous?.textContent ?? '')
    if (previous && !(isTextNode(previous) && isApart)) {
      element.before(separator)
    }
    const next = siblingWithContent(element, 'nextSibling')
    if (next && !isBlockElement(next)) {
      element.after(separator)
    }
  }
}

const processLists = (element: HTMLElement) => {
  for (const list of element.querySelectorAll('ol,ul')) {
    // if the list has only one item, replace the list with an element containing the contents of the item
    if (list.childElementCount === 1) {
      const div = document.createElement('div')
      div.dataset.olListItem = 'true'
      div.append(...list.firstElementChild!.childNodes)
      list.before('\n', div, '\n')
      list.remove()
    }
  }
}

const MAX_TABLE_SPAN = 200
const MAX_ROWSPAN = 65534 // as in browsers; it ends with the table anyway
const MAX_ROWSPAN_FILLERS = 10_000

const parseTableSpan = (value: string | null, max = MAX_TABLE_SPAN) => {
  const parsed = Number(value || '1')
  return Number.isFinite(parsed) && parsed >= 1
    ? Math.min(Math.floor(parsed), max)
    : 1
}

const processTables = (element: HTMLElement) => {
  for (const table of element.querySelectorAll('table')) {
    // create a wrapper element for the table and the caption
    const container = document.createElement('div')
    container.className = 'ol-table-wrap'
    table.after(container)

    // move the caption (if it exists) into the container before the table
    const caption = table.querySelector('caption')
    if (caption) {
      container.append(caption)
    }

    // move the table into the container
    container.append(table)

    // add empty cells to account for rowspan
    let fillerCount = 0
    for (const cell of table.querySelectorAll<HTMLTableCellElement>(
      'th[rowspan],td[rowspan]'
    )) {
      const rowspan = parseTableSpan(cell.getAttribute('rowspan'), MAX_ROWSPAN)
      const colspan = parseTableSpan(cell.getAttribute('colspan'))

      let row: HTMLTableRowElement | null = cell.closest('tr')
      if (row) {
        let position = 0
        for (const child of row.cells) {
          if (child === cell) {
            break
          }
          position += parseTableSpan(child.getAttribute('colspan'))
        }
        for (let i = 1; i < rowspan; i++) {
          const nextElement: Element | null = row?.nextElementSibling
          if (
            !isTableRow(nextElement) ||
            fillerCount + colspan > MAX_ROWSPAN_FILLERS
          ) {
            break
          }
          row = nextElement

          let targetCell: HTMLTableCellElement | undefined
          let targetPosition = 0
          for (const child of row.cells) {
            if (targetPosition === position) {
              targetCell = child
              break
            }
            targetPosition += parseTableSpan(child.getAttribute('colspan'))
          }

          fillerCount += colspan
          const fillerCells = Array.from({ length: colspan }, () =>
            document.createElement('td')
          )

          if (targetCell) {
            targetCell.before(...fillerCells)
          } else {
            row.append(...fillerCells)
          }
        }
      }
    }
  }
}

const isTableRow = (element: Element | null): element is HTMLTableRowElement =>
  element?.nodeName === 'TR'

const cellAlignment = new Map([
  ['left', 'l'],
  ['center', 'c'],
  ['right', 'r'],
])

const tabular = (element: HTMLTableElement) => {
  const definitions: Array<{
    alignment: string
    borderLeft: boolean
    borderRight: boolean
    inferred?: boolean
  }> = []

  const rows = element.querySelectorAll('tr')

  for (const row of rows) {
    const cells = [...row.childNodes].filter(
      element => element.nodeName === 'TD' || element.nodeName === 'TH'
    ) as Array<HTMLTableCellElement>

    let index = 0

    for (const cell of cells) {
      // NOTE: reading the alignment and borders from the first cell definition in each column
      const colspan = parseTableSpan(cell.getAttribute('colspan'))
      const { textAlign, borderLeftStyle, borderRightStyle } = cell.style

      for (let i = 0; i < colspan; i++) {
        if (
          // There's no definition for this column
          definitions[index + i] === undefined ||
          // There's an inferred definition of the column, and we're a cell that
          // can accurately represent the whole column, since we're not a
          // multicolumn cell ourselves.
          (colspan === 1 && definitions[index + i].inferred)
        ) {
          definitions[index + i] = {
            alignment: textAlign,
            borderLeft: visibleBorderStyle(borderLeftStyle),
            borderRight: visibleBorderStyle(borderRightStyle),
            // We can't trust the details from a multicolumn cell to represent the
            // whole column, so we mark it as inferred.
            inferred: colspan > 1,
          }
        }
      }
      index += colspan
    }
  }

  for (let index = 0; index <= definitions.length; index++) {
    // fill in missing definitions
    const item = definitions[index] || {
      alignment: 'left',
      borderLeft: false,
      borderRight: false,
    }

    // remove left border if previous column had a right border
    if (item.borderLeft && index > 0 && definitions[index - 1]?.borderRight) {
      item.borderLeft = false
    }
  }

  return definitions
    .flatMap(definition => [
      definition.borderLeft ? '|' : '',
      cellAlignment.get(definition.alignment) ?? 'l',
      definition.borderRight ? '|' : '',
    ])
    .filter(Boolean)
    .join(' ')
}

const listDepth = (element: HTMLElement): number =>
  Math.max(0, matchingParents(element, 'ul,ol').length)

const indentUnit = '    ' // TODO: replace hard-coded indent unit?

const listIndent = (element: HTMLElement | null): string =>
  element ? indentUnit.repeat(listDepth(element)) : ''

type ElementSelector<T extends string, E extends HTMLElement = HTMLElement> = {
  selector: T
  match?: (element: E) => boolean
  start?: (element: E) => string
  end?: (element: E) => string
  inside?: boolean
}

const createSelector = <
  T extends string,
  E extends HTMLElement = T extends keyof HTMLElementTagNameMap
    ? Extract<HTMLElementTagNameMap[T], HTMLElement>
    : HTMLElement,
>({
  selector,
  ...elementSelector
}: ElementSelector<T, E>) => ({
  selector,
  ...elementSelector,
})

const headings = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6']

const isHeading = (element: HTMLElement | null) => {
  return element && headings.includes(element.nodeName)
}

const hasContent = (element: HTMLElement): boolean => {
  return Boolean(element.textContent && element.textContent.trim().length > 0)
}

type BorderStyle =
  | 'borderTopStyle'
  | 'borderRightStyle'
  | 'borderBottomStyle'
  | 'borderLeftStyle'

const visibleBorderStyle = (style: CSSStyleDeclaration[BorderStyle]): boolean =>
  !!style && style !== 'none' && style !== 'hidden'

const rowHasBorderStyle = (
  element: HTMLTableRowElement,
  style: BorderStyle
): boolean => {
  if (visibleBorderStyle(element.style[style])) {
    return true
  }

  const cells = element.querySelectorAll<HTMLTableCellElement>('th,td')

  return [...cells].every(cell => visibleBorderStyle(cell.style[style]))
}

const isTableRowElement = (
  element: Element | null
): element is HTMLTableRowElement => element?.nodeName === 'TR'

const nextRowHasBorderStyle = (
  element: HTMLTableRowElement,
  style: BorderStyle
) => {
  const { nextElementSibling } = element
  return (
    isTableRowElement(nextElementSibling) &&
    rowHasBorderStyle(nextElementSibling, style)
  )
}

const startMulticolumn = (element: HTMLTableCellElement): string => {
  const { textAlign, borderLeftStyle, borderRightStyle } = element.style
  const colspan = parseTableSpan(element.getAttribute('colspan'))
  const alignment = cellAlignment.get(textAlign) ?? 'l'
  const borderLeft = visibleBorderStyle(borderLeftStyle)
  const borderRight = visibleBorderStyle(borderRightStyle)
  return `\\multicolumn{${colspan}}{${borderLeft ? '|' : ''}${alignment}${borderRight ? '|' : ''}}{`
}

const startMultirow = (element: HTMLTableCellElement): string => {
  const rowspan = parseTableSpan(element.getAttribute('rowspan'), MAX_ROWSPAN)
  // NOTE: it would be useful to read cell width if specified, using `*` as a starting point
  return `\\multirow{${rowspan}}{*}{`
}

const listPrefix = (element: HTMLOListElement | HTMLUListElement) => {
  if (isListOrListItemElement(element.parentElement)) {
    // within a list = newline
    return '\n'
  }
  // outside a list = double newline
  return '\n\n'
}

const listSuffix = (element: HTMLOListElement | HTMLUListElement) => {
  if (listDepth(element) === 0) {
    // a top-level list => newline
    return '\n'
  } else {
    // a nested list => no extra newline
    return ''
  }
}

const isListElement = (
  element: Element | null
): element is HTMLOListElement | HTMLUListElement =>
  element !== null && listNodeNames.includes(element.nodeName)

const isListOrListItemElement = (
  element: Element | null
): element is HTMLOListElement | HTMLUListElement =>
  element !== null && (isListElement(element) || element.nodeName === 'LI')

const listNodeNames = ['OL', 'UL']

// Characters to put around \\verb, the first that is not in the code is used
const verbDelimiters = ['|', '!', '+', '/', '"', '=', '@']

const verbDelimiter = (code: string) =>
  /[\r\n]/.test(code)
    ? undefined
    : verbDelimiters.find(char => !code.includes(char))

const inlineCode = (element: HTMLElement) => {
  const delimiter = verbDelimiter(element.textContent ?? '')!
  return { start: `\\verb${delimiter}`, end: delimiter }
}

// \\verb can't be used in the argument of another command
const isInsideArgument = (element: HTMLElement) => {
  if (
    element.parentElement?.closest(
      'a,b,caption,em,h1,h2,h3,h4,h5,h6,i,strong,sub,sup,[style*="font-weight"],[style*="font-style"],[colspan],[rowspan]'
    )
  ) {
    return true
  }
  for (
    let ancestor = element.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    const { verticalAlign } = ancestor.style
    if (verticalAlign === 'super' || verticalAlign === 'sub') {
      return true
    }
  }
  return false
}

const useTexttt = (element: HTMLElement) =>
  isInsideArgument(element) ||
  verbDelimiter(element.textContent ?? '') === undefined

/** An optional argument is read after \\item and \\\\, unless a group is first */
const protectStart = (element: HTMLElement) =>
  /^\s*[[*]/.test(element.textContent ?? '') ? '{}' : ''

const selectors = [
  createSelector({
    selector: 'b',
    match: element =>
      !element.style.fontWeight &&
      !isHeading(element.parentElement) &&
      hasContent(element),
    start: () => '\\textbf{',
    end: () => '}',
  }),
  createSelector({
    selector: '*',
    match: element =>
      (element.style.fontWeight === 'bold' ||
        parseInt(element.style.fontWeight) >= 700) &&
      hasContent(element),
    start: () => '\\textbf{',
    end: () => '}',
    inside: true,
  }),
  createSelector({
    selector: 'strong',
    match: element => !element.style.fontWeight && hasContent(element),
    start: () => '\\textbf{',
    end: () => '}',
  }),
  createSelector({
    selector: 'i',
    match: element => !element.style.fontStyle && hasContent(element),
    start: () => '\\textit{',
    end: () => '}',
  }),
  createSelector({
    selector: '*',
    match: element =>
      element.style.fontStyle === 'italic' && hasContent(element),
    start: () => '\\textit{',
    end: () => '}',
    inside: true,
  }),
  createSelector({
    selector: 'em',
    match: element => !element.style.fontStyle && hasContent(element),
    start: () => '\\textit{',
    end: () => '}',
  }),
  createSelector({
    selector: 'sup',
    match: element => !element.style.verticalAlign && hasContent(element),
    start: () => '\\textsuperscript{',
    end: () => '}',
  }),
  createSelector({
    selector: 'span',
    match: element =>
      element.style.verticalAlign === 'super' && hasContent(element),
    start: () => '\\textsuperscript{',
    end: () => '}',
  }),
  createSelector({
    selector: 'sub',
    match: element => !element.style.verticalAlign && hasContent(element),
    start: () => '\\textsubscript{',
    end: () => '}',
  }),
  createSelector({
    selector: 'span',
    match: element =>
      element.style.verticalAlign === 'sub' && hasContent(element),
    start: () => '\\textsubscript{',
    end: () => '}',
  }),
  createSelector({
    selector: 'a',
    // a link to a place in the page it was copied from leads nowhere, and
    // code/verbatim blocks cannot contain \href
    match: element =>
      !!element.href &&
      !element.getAttribute('href')?.startsWith('#') &&
      !element.closest('code,pre') &&
      hasContent(element),
    start: (element: HTMLAnchorElement) => {
      const url = protectUrlCharacters(element.href)
      return `\\href{${url}}{`
    },
    end: () => `}`,
  }),
  createSelector({
    selector: 'h1',
    match: element => !element.closest('table') && hasContent(element),
    start: () => `\n\n\\section{`,
    end: () => `}\n\n`,
  }),
  createSelector({
    selector: 'h2',
    match: element => !element.closest('table') && hasContent(element),
    start: () => `\n\n\\subsection{`,
    end: () => `}\n\n`,
  }),
  createSelector({
    selector: 'h3',
    match: element => !element.closest('table') && hasContent(element),
    start: () => `\n\n\\subsubsection{`,
    end: () => `}\n\n`,
  }),
  createSelector({
    selector: 'h4',
    match: element => !element.closest('table') && hasContent(element),
    start: () => `\n\n\\paragraph{`,
    end: () => `}\n\n`,
  }),
  createSelector({
    selector: 'h5',
    match: element => !element.closest('table') && hasContent(element),
    start: () => `\n\n\\subparagraph{`,
    end: () => `}\n\n`,
  }),
  // TODO: h6?
  createSelector({
    selector: 'br',
    match: element => !element.closest('table'),
    start: () => `\n\n`,
  }),
  createSelector({
    selector: 'code',
    match: element =>
      element.parentElement?.nodeName !== 'PRE' &&
      useTexttt(element) &&
      hasContent(element),
    start: element => {
      element.dataset.olTexttt = 'true'
      const text = (element.textContent ?? '').replace(/\s*\n\s*/g, ' ')
      element.textContent = escapeLatex(text)
      return '\\texttt{'
    },
    end: () => '}',
  }),
  createSelector({
    selector: 'code',
    match: element =>
      element.parentElement?.nodeName !== 'PRE' &&
      !element.dataset.olTexttt &&
      !useTexttt(element) &&
      hasContent(element),
    start: element => inlineCode(element).start,
    end: element => inlineCode(element).end,
  }),
  createSelector({
    selector: 'pre > code',
    match: element => hasContent(element),
    start: () => `\n\n\\begin{verbatim}\n`,
    end: () => `\n\\end{verbatim}\n\n`,
  }),
  createSelector({
    selector: 'pre',
    match: element =>
      element.style.fontFamily.includes('monospace') &&
      element.firstElementChild?.nodeName !== 'CODE' &&
      hasContent(element),
    start: () => `\n\n\\begin{verbatim}\n`,
    end: () => `\n\\end{verbatim}\n\n`,
  }),
  createSelector({
    selector: '.ol-table-wrap',
    start: () => `\n\n\\begin{table}\n\\centering\n`,
    end: () => `\n\\end{table}\n\n`,
  }),
  createSelector({
    selector: 'table',
    start: element => `\n\\begin{tabular}{${tabular(element)}}`,
    end: () => `\\end{tabular}\n`,
  }),
  createSelector({
    selector: 'thead',
    start: () => `\n`,
    end: () => `\n`,
  }),
  createSelector({
    selector: 'tfoot',
    start: () => `\n`,
    end: () => `\n`,
  }),
  createSelector({
    selector: 'tbody',
    start: () => `\n`,
    end: () => `\n`,
  }),
  createSelector({
    selector: 'tr',
    start: element => {
      const borderTop = rowHasBorderStyle(element, 'borderTopStyle')
      return borderTop ? '\\hline\n' : ''
    },
    end: element => {
      const borderBottom = rowHasBorderStyle(element, 'borderBottomStyle')
      return borderBottom && !nextRowHasBorderStyle(element, 'borderTopStyle')
        ? '\n\\hline\n'
        : '\n'
    },
  }),
  createSelector({
    selector: 'tr > td, tr > th',
    start: (element: HTMLTableCellElement) => {
      let output = element.previousElementSibling ? '' : protectStart(element)
      const colspan = element.getAttribute('colspan')
      if (colspan && Number(colspan) > 1) {
        // it has to be the first thing in the cell
        output = startMulticolumn(element)
      }
      // NOTE: multirow is nested inside multicolumn
      const rowspan = element.getAttribute('rowspan')
      if (rowspan && Number(rowspan) > 1) {
        output += startMultirow(element)
      }
      return output
    },
    end: element => {
      let output = ''
      // NOTE: multirow is nested inside multicolumn
      const rowspan = element.getAttribute('rowspan')
      if (rowspan && Number(rowspan) > 1) {
        output += '}'
      }
      const colspan = element.getAttribute('colspan')
      if (colspan && Number(colspan) > 1) {
        output += '}'
      }
      const row = element.parentElement as HTMLTableRowElement
      const isLastChild = row.cells.item(row.cells.length - 1) === element
      return output + (isLastChild ? ' \\\\' : ' & ')
    },
  }),
  createSelector({
    selector: 'caption',
    start: () => `\n\n\\caption{`,
    end: () => `}\n\n`,
  }),
  createSelector({
    // selector: 'ul:has(> li:nth-child(2))', // only select lists with at least 2 items (once Firefox supports :has())
    selector: 'ul',
    start: element => {
      return `${listPrefix(element)}${listIndent(element)}\\begin{itemize}`
    },
    end: element => {
      return `\n${listIndent(element)}\\end{itemize}${listSuffix(element)}`
    },
  }),
  createSelector({
    // selector: 'ol:has(> li:nth-child(2))', // only select lists with at least 2 items (once Firefox supports :has())
    selector: 'ol',
    start: element => {
      return `${listPrefix(element)}${listIndent(element)}\\begin{enumerate}`
    },
    end: element => {
      return `\n${listIndent(element)}\\end{enumerate}${listSuffix(element)}`
    },
  }),
  createSelector({
    selector: 'li',
    start: element => {
      return `\n${listIndent(element.parentElement)}${indentUnit}\\item ${protectStart(element)}`
    },
  }),
  createSelector({
    selector: 'p',
    match: element => {
      // must have content
      if (!hasContent(element)) {
        return false
      }

      // inside tables, a cell holds one paragraph
      if (element.closest('table')) {
        return false
      }

      // inside lists, must precede another paragraph
      if (element.closest('li')) {
        return element.nextElementSibling?.nodeName === 'P'
      }

      return true
    },
    end: () => '\n\n',
  }),
  createSelector({
    selector: 'blockquote',
    start: () => `\n\n\\begin{quote}\n`,
    end: () => `\n\\end{quote}\n\n`,
  }),
]
