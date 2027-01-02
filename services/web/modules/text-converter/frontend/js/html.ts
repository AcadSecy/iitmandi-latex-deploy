import type { Align, Block, Inline, Item } from './model'
import { parseMarkdown } from './markdown'
import { plainInline } from './model'
import type { Notes } from './notes'

const BLOCKS = new Set(
  'ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CENTER DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR HTML LI MAIN NAV OL P PRE SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL'.split(
    ' '
  )
)
const SKIPPED = new Set(
  'SCRIPT STYLE NOSCRIPT TEMPLATE HEAD TITLE META LINK BUTTON SELECT OPTION TEXTAREA IFRAME OBJECT VIDEO AUDIO CANVAS SVG INPUT MAP'.split(
    ' '
  )
)
const MAX_DEPTH = 60

const styleOf = (element: Element) =>
  (element.getAttribute('style') ?? '').toLowerCase().replace(/\s+/g, '')

const isHidden = (element: Element) =>
  /display:none|visibility:hidden|mso-hide:all/.test(styleOf(element)) ||
  element.getAttribute('hidden') !== null

/** Without the scripts that a page hangs on its elements; they never run here */
const parsePage = (source: string) =>
  new DOMParser().parseFromString(
    source.replace(/<[a-zA-Z][^<>]*>/g, tag =>
      tag.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    ),
    'text/html'
  )

/** A page or a Word text from the clipboard. It is read and never shown. */
export function parseHtml(source: string, notes: Notes): Block[] {
  const page = parsePage(source)
  return tidy(new HtmlReader(page, notes).blocks(page.body, 0))
}

/** Whether the clipboard holds more than plain lines of text */
export function hasFormat(source: string) {
  const page = parsePage(source)
  return (
    page.querySelector(
      'h1,h2,h3,h4,h5,h6,ul,ol,table,strong,em,b:not([style*="normal"]),i,sup,sub,a[href],blockquote,pre,code,math,.katex,mjx-container,[class*="MsoList"],[class*="MsoHeading"]'
    ) !== null ||
    [...page.querySelectorAll('[style]')].some(element =>
      /font-weight:(?:bold|[6-9]00)|font-style:italic|vertical-align:su/.test(
        styleOf(element)
      )
    )
  )
}

class HtmlReader {
  constructor(
    private page: Document,
    private notes: Notes
  ) {}

  blocks(parent: Element, depth: number): Block[] {
    const result: Block[] = []
    let inline: Inline[] = []
    const flush = () => {
      const children = trimInline(inline)
      inline = []
      if (children.length > 0) result.push({ type: 'paragraph', children })
    }
    // lists of Word are paragraphs with a level
    let word: { level: number; items: Item[]; block: Block }[] = []

    for (const child of parent.childNodes) {
      if (child.nodeType === 3) {
        inline.push(...this.textNode(child.textContent ?? ''))
        continue
      }
      if (child.nodeType !== 1) continue
      const element = child as Element
      const name = element.tagName.toUpperCase()
      if (
        SKIPPED.has(name) ||
        isHidden(element) ||
        this.isFootnoteList(element)
      )
        continue
      const math = this.formula(element)
      if (math) {
        inline.push(math)
        continue
      }
      const holdsBlocks =
        !BLOCKS.has(name) &&
        depth < MAX_DEPTH &&
        element.querySelector(
          'p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,pre,blockquote'
        ) !== null
      if (!BLOCKS.has(name) && !holdsBlocks) {
        inline.push(...this.inline(element, depth + 1))
        continue
      }
      if (depth >= MAX_DEPTH) {
        inline.push(...this.textNode(element.textContent ?? ''))
        continue
      }

      const listLevel = /mso-list:\s*l\d+level(\d+)/.exec(styleOf(element))
      if (listLevel) {
        flush()
        const level = Number(listLevel[1])
        const sign = this.wordMarker(element)
        const item: Item = { blocks: this.blocks(element, depth + 1) }
        while (word.length > 0 && word[word.length - 1].level > level)
          word.pop()
        const top = word.at(-1)
        if (top && top.level === level) {
          top.items.push(item)
        } else {
          const items = [item]
          const block: Block = {
            type: 'list',
            isNumbered: /[\da-z]/i.test(sign) && sign.trim().length > 1,
            start: 1,
            items,
          }
          if (top) top.items.at(-1)!.blocks.push(block)
          else result.push(block)
          word.push({ level, items, block })
        }
        continue
      }
      word = []

      const heading =
        /^H([1-6])$/.exec(name) ??
        /MsoHeading(\d)/.exec(element.className) ??
        (element.getAttribute('role') === 'heading'
          ? ['', element.getAttribute('aria-level') ?? '2']
          : null)
      if (heading || /\bMsoTitle\b/.test(element.className)) {
        flush()
        const children = trimInline(unstyled(this.inlineOf(element, depth + 1)))
        if (children.length > 0) {
          result.push({
            type: 'heading',
            level: heading ? Math.min(6, Number(heading[1]) || 2) : 1,
            children,
          })
        }
        continue
      }
      switch (name) {
        case 'UL':
        case 'OL':
          flush()
          result.push(...this.list(element, depth + 1))
          break
        case 'PRE': {
          flush()
          const code = element.querySelector('code') ?? element
          const language = /(?:language|lang|highlight-source)-([\w+#-]+)/.exec(
            `${code.className} ${element.className} ${element.parentElement?.className ?? ''}`
          )?.[1]
          const text = (code.textContent ?? '')
            .replace(/\u00a0/g, ' ')
            .replace(/^\n|\s+$/g, '')
          if (text)
            result.push({
              type: 'code',
              text,
              language: language?.toLowerCase() ?? '',
            })
          break
        }
        case 'BLOCKQUOTE': {
          flush()
          const blocks = this.blocks(element, depth + 1)
          if (blocks.length > 0) result.push({ type: 'quote', blocks })
          break
        }
        case 'TABLE':
          flush()
          result.push(...this.table(element, depth + 1))
          break
        case 'HR':
          flush()
          result.push({ type: 'rule' })
          break
        case 'DT': {
          flush()
          const children = trimInline(this.inlineOf(element, depth + 1))
          if (children.length > 0)
            result.push({
              type: 'paragraph',
              children: [{ type: 'strong', children }],
            })
          break
        }
        default:
          flush()
          result.push(...this.blocks(element, depth + 1))
      }
    }
    flush()
    return result
  }

  /** The sign or number that Word writes before an item, taken out of it */
  private wordMarker(element: Element) {
    for (const span of element.querySelectorAll('[style]')) {
      if (/mso-list:ignore/.test(styleOf(span))) {
        const sign = (span.textContent ?? '').replace(/\u00a0/g, ' ').trim()
        span.remove()
        return sign
      }
    }
    return ''
  }

  private list(element: Element, depth: number): Block[] {
    const items: Item[] = []
    for (const node of element.childNodes) {
      if (node.nodeType === 3) {
        const children = trimInline(this.textNode(node.textContent ?? ''))
        if (children.length > 0)
          items.push({ blocks: [{ type: 'paragraph', children }] })
        continue
      }
      if (node.nodeType !== 1) continue
      const child = node as Element
      if (isHidden(child)) continue
      if (/^(?:UL|OL)$/i.test(child.tagName)) {
        // a list right inside a list belongs to the item before
        const inner = this.list(child, depth + 1)
        if (items.length > 0) items[items.length - 1].blocks.push(...inner)
        else items.push({ blocks: inner })
        continue
      }
      const box = child.querySelector('input[type="checkbox"]')
      const blocks = this.blocks(child, depth + 1)
      if (blocks.length > 0) {
        items.push({
          blocks,
          done: box ? box.hasAttribute('checked') : undefined,
        })
      }
    }
    if (items.length === 0) return []
    const isNumbered =
      element.tagName.toUpperCase() === 'OL' &&
      !/list-style-type:(?:disc|circle|square|none)/.test(styleOf(element))
    return [
      {
        type: 'list',
        isNumbered,
        start: Number(element.getAttribute('start')) || 1,
        items,
      },
    ]
  }

  private table(element: Element, depth: number): Block[] {
    const grid: Inline[][][] = []
    const heads: boolean[] = []
    const align: Align[] = []
    const rows = [...element.querySelectorAll('tr')].filter(
      row => row.closest('table') === element
    )
    let isMerged = false
    rows.forEach((row, r) => {
      grid[r] ??= []
      let c = 0
      const cells = [...row.children].filter(cell =>
        /^T[DH]$/i.test(cell.tagName)
      )
      heads[r] =
        cells.length > 0 &&
        (cells.every(cell => /^TH$/i.test(cell.tagName)) ||
          row.parentElement?.tagName.toUpperCase() === 'THEAD')
      for (const cell of cells) {
        while (grid[r][c]) c++
        const { colSpan, rowSpan } = cell as HTMLTableCellElement
        const width = Math.min(50, colSpan)
        const height = Math.min(200, rowSpan || 1)
        if (width > 1 || height > 1) isMerged = true
        const content = cellInline(this.blocks(cell, depth + 1))
        for (let y = 0; y < height && r + y < rows.length; y++) {
          grid[r + y] ??= []
          for (let x = 0; x < width; x++)
            grid[r + y][c + x] = x + y === 0 ? content : []
        }
        const side =
          /text-align:(center|right)/.exec(styleOf(cell))?.[1] ??
          cell.getAttribute('align')
        if (side && !align[c] && r > 0)
          align[c] = side === 'center' ? 'c' : side === 'right' ? 'r' : 'l'
        c += width
      }
    })
    const caption = [...element.children].find(
      child => /^CAPTION$/i.test(child.tagName) && !isHidden(child)
    )
    const title = caption ? this.blocks(caption, depth + 1) : []
    const width = Math.max(0, ...grid.map(row => row.length))
    const filled = grid.filter(row => row.some(cell => cell && cell.length > 0))
    if (width === 0 || filled.length === 0) return title
    // a table of one cell is only a frame around something
    if (width === 1 && rows.length === 1) {
      const cell = rows[0].children[0]
      return cell ? [...title, ...this.blocks(cell, depth + 1)] : title
    }
    if (isMerged) this.notes.add('merged')
    const full = filled.map(row =>
      Array.from({ length: width }, (_, n) => row[n] ?? [])
    )
    const hasHeader =
      heads[0] ||
      full[0].every(
        cell => cell.length > 0 && cell.every(node => node.type === 'strong')
      )
    return [
      ...title,
      {
        type: 'table',
        align: Array.from({ length: width }, (_, n) => align[n] ?? 'l'),
        header: hasHeader ? full[0].map(unstyled) : null,
        rows: hasHeader ? full.slice(1) : full,
      },
    ]
  }

  private textNode(text: string): Inline[] {
    const clean = text.replace(/[ \t\r\n\f]+/g, ' ')
    if (!clean) return []
    // formulas that a page shows as they were typed
    if (/\\\(|\\\[|\$\$|\$[^$\s][^$]*[\\^_][^$]*\$/.test(clean)) {
      const [block] = parseMarkdown(
        clean.replace(/([*_`#>~[\]])(?![^$]*\$)/g, '$1')
      ).blocks
      if (
        block?.type === 'paragraph' &&
        block.children.some(node => node.type === 'math')
      ) {
        const lead = /^ /.test(clean)
          ? [{ type: 'text' as const, text: ' ' }]
          : []
        const tail = / $/.test(clean)
          ? [{ type: 'text' as const, text: ' ' }]
          : []
        return [...lead, ...block.children, ...tail]
      }
    }
    return [{ type: 'text', text: clean }]
  }

  private inlineOf(element: Element, depth: number): Inline[] {
    const result: Inline[] = []
    for (const child of element.childNodes) {
      if (child.nodeType === 3)
        result.push(...this.textNode(child.textContent ?? ''))
      else if (child.nodeType === 1)
        result.push(...this.inline(child as Element, depth + 1))
    }
    return result
  }

  private inline(element: Element, depth: number): Inline[] {
    const name = element.tagName.toUpperCase()
    if (SKIPPED.has(name) || isHidden(element)) return []
    if (depth > MAX_DEPTH) return this.textNode(element.textContent ?? '')
    const math = this.formula(element)
    if (math) return [math]
    if (name === 'BR') return [{ type: 'break' }]
    if (name === 'IMG') {
      return [
        {
          type: 'image',
          alt: element.getAttribute('alt') ?? '',
          src: element.getAttribute('src') ?? '',
        },
      ]
    }
    if (name === 'CODE' || name === 'KBD' || name === 'SAMP' || name === 'TT') {
      const text = element.textContent ?? ''
      return text.trim() ? [{ type: 'code', text }] : []
    }
    let children = this.inlineOf(element, depth)
    if (BLOCKS.has(name)) children = [...children, { type: 'text', text: ' ' }]
    if (children.length === 0) return []
    if (name === 'A') {
      const note = this.footnote(element, depth)
      if (note) return [note]
      const href = element.getAttribute('href') ?? ''
      return href && plainInline(children).trim()
        ? [{ type: 'link', href, children }]
        : children
    }
    const style = styleOf(element)
    const isNormal = /(?<![\w-])font-weight:(?:normal|[1-5]00)/.test(style)
    const wrap = (
      type: 'strong' | 'em' | 'strike' | 'underline' | 'sup' | 'sub'
    ) => {
      if (
        plainInline(children).trim() ||
        children.some(node => node.type === 'math')
      )
        children = spaced(type, children)
    }
    if (name === 'SUP' || /vertical-align:super/.test(style)) {
      if (
        children.every(
          node =>
            node.type === 'footnote' ||
            (node.type === 'text' && !node.text.trim())
        )
      )
        return children
      wrap('sup')
    } else if (name === 'SUB' || /vertical-align:sub/.test(style)) wrap('sub')
    if (/^(?:S|DEL|STRIKE)$/.test(name) || /line-through/.test(style))
      wrap('strike')
    if (
      /^(?:U|INS)$/.test(name) ||
      /text-decoration(?:-line)?:underline/.test(style)
    )
      wrap('underline')
    if (
      (/^(?:I|EM|CITE|DFN|VAR)$/.test(name) &&
        !/font-style:normal/.test(style)) ||
      /font-style:italic/.test(style)
    )
      wrap('em')
    if (
      (/^(?:B|STRONG)$/.test(name) && !isNormal) ||
      /(?<![\w-])font-weight:(?:bold|[6-9]00)/.test(style)
    )
      wrap('strong')
    return children
  }

  /** Formulas of web pages carry their LaTeX with them */
  private formula(element: Element): Inline | null {
    const name = element.tagName.toUpperCase()
    const isMath =
      name === 'MATH' ||
      name === 'MJX-CONTAINER' ||
      /(?:^|\s)(?:katex|katex-display|MathJax|mwe-math-element|math-inline|math-block|math-display)(?:\s|$)/.test(
        element.getAttribute('class') ?? ''
      )
    const isPicture =
      name === 'IMG' &&
      /tex|math|latex/i.test(
        `${element.className} ${element.getAttribute('src') ?? ''}`
      ) &&
      /[\\^_=]/.test(element.getAttribute('alt') ?? '')
    if (!isMath && !isPicture) return null
    const isBlock =
      /katex-display|math-block|math-display|mwe-math-fallback-image-display/.test(
        element.getAttribute('class') ?? ''
      ) ||
      element.getAttribute('display') === 'true' ||
      element.getAttribute('display') === 'block' ||
      element.querySelector('math[display="block"], .katex-display') !== null ||
      element.closest('.katex-display') !== null
    const annotation = element.querySelector(
      'annotation[encoding*="tex" i]'
    )?.textContent
    let tex =
      annotation ??
      (isPicture ? element.getAttribute('alt') : null) ??
      element.getAttribute('data-math') ??
      element.getAttribute('data-tex')
    if (!tex) {
      const tree = name === 'MATH' ? element : element.querySelector('math')
      tex = tree ? tight(mathmlToTex(tree)) : null
    }
    if (!tex) return null
    tex = tex
      .trim()
      .replace(/^\{\\(?:display|text)style([^]*)\}$/, '$1')
      .trim()
    return tex ? { type: 'math', tex, isBlock, source: tex } : null
  }

  /** The mark of a footnote of Word, with the note from the end of the page */
  private footnote(link: Element, depth: number): Inline | null {
    const target = /^#_(ftn|edn)(\d+)$/.exec(link.getAttribute('href') ?? '')
    if (!target) return null
    const body = this.page.getElementById(target[1] + target[2])
    if (!body || depth > MAX_DEPTH - 20)
      return { type: 'footnote', children: [] }
    const copy = body.cloneNode(true) as Element
    copy
      .querySelectorAll('a[href^="#_ftnref"], a[href^="#_ednref"]')
      .forEach(back => back.remove())
    return {
      type: 'footnote',
      children: trimInline(this.inlineOf(copy, MAX_DEPTH - 20)),
    }
  }

  private isFootnoteList(element: Element) {
    return (
      /^(?:ftn|edn)\d+$/.test(element.id) ||
      /mso-element:(?:foot|end)note-list/.test(styleOf(element))
    )
  }
}

/** Bold and the like around the words only, with the spaces outside */
function spaced(
  type: 'strong' | 'em' | 'strike' | 'underline' | 'sup' | 'sub',
  children: Inline[]
): Inline[] {
  const first = children[0]
  const last = children[children.length - 1]
  const lead = first.type === 'text' && /^\s/.test(first.text)
  const tail = last.type === 'text' && /\s$/.test(last.text)
  const inner = trimInline(children)
  const space: Inline = { type: 'text', text: ' ' }
  return [
    ...(lead ? [space] : []),
    { type, children: inner },
    ...(tail ? [space] : []),
  ]
}

/** Without bold, for headings that are bold anyway */
const unstyled = (nodes: Inline[]): Inline[] =>
  nodes.flatMap(node =>
    node.type === 'strong' ? unstyled(node.children) : [node]
  )

/** Without spaces and breaks at both ends */
export function trimInline(nodes: Inline[]): Inline[] {
  const result = nodes.filter(node => node.type !== 'text' || node.text !== '')
  while (
    result[0]?.type === 'break' ||
    (result[0]?.type === 'text' && !result[0].text.trim())
  )
    result.shift()
  for (;;) {
    const last = result.at(-1)
    if (last?.type === 'break' || (last?.type === 'text' && !last.text.trim()))
      result.pop()
    else break
  }
  const first = result[0]
  if (first?.type === 'text')
    result[0] = { type: 'text', text: first.text.trimStart() }
  const last = result.at(-1)
  if (last?.type === 'text')
    result[result.length - 1] = { type: 'text', text: last.text.trimEnd() }
  return result
}

/** What a cell holds, in one line of text with breaks */
function cellInline(blocks: Block[]): Inline[] {
  const parts: Inline[][] = []
  for (const block of blocks) {
    if (block.type === 'paragraph' || block.type === 'heading')
      parts.push(block.children)
    else if (block.type === 'list') {
      for (const item of block.items)
        parts.push([{ type: 'text', text: '• ' }, ...cellInline(item.blocks)])
    } else if (block.type === 'quote') parts.push(cellInline(block.blocks))
    else if (block.type === 'code')
      parts.push([{ type: 'code', text: block.text }])
    else if (block.type === 'table') {
      for (const row of block.header
        ? [block.header, ...block.rows]
        : block.rows)
        parts.push(
          row.flatMap(cell => [...cell, { type: 'text' as const, text: ' ' }])
        )
    }
  }
  return parts.flatMap((part, i) =>
    i === 0 ? part : [{ type: 'break' as const }, ...part]
  )
}

/** Puts text that only differs in its place into one piece */
function tidy(blocks: Block[]): Block[] {
  return blocks.map(block => {
    if (block.type !== 'paragraph') return block
    const children: Inline[] = []
    for (const node of block.children) {
      const last = children.at(-1)
      if (node.type === 'text' && last?.type === 'text') {
        children[children.length - 1] = {
          type: 'text',
          text: (last.text + node.text).replace(/ {2,}/g, ' '),
        }
      } else if (
        node.type !== 'text' &&
        last?.type === node.type &&
        (node.type === 'strong' || node.type === 'em')
      ) {
        children[children.length - 1] = {
          type: node.type,
          children: [...(last as typeof node).children, ...node.children],
        }
      } else {
        children.push(node)
      }
    }
    return { type: 'paragraph', children }
  })
}

// ---- MathML ----

const OPERATORS: Record<string, string> = {
  '\u2061': '',
  '\u2062': '',
  '\u2063': '',
  '\u2064': '',
  '{': '\\{',
  '}': '\\}',
  '‖': '\\|',
  '&': '\\&',
  '%': '\\%',
  '#': '\\#',
  $: '\\$',
  _: '\\_',
}
const ACCENTS: Record<string, string> = {
  '¯': 'bar',
  '‾': 'overline',
  '^': 'hat',
  '̂': 'hat',
  ˆ: 'hat',
  '~': 'tilde',
  '˜': 'tilde',
  '→': 'vec',
  '⃗': 'vec',
  '˙': 'dot',
  '¨': 'ddot',
  _: 'underline',
  '⏞': 'overbrace',
  '⏟': 'underbrace',
  '̇': 'dot',
}

/** The LaTeX of a formula in MathML, as far as it can be written */
export function mathmlToTex(element: Element, depth = 0): string {
  if (depth > MAX_DEPTH) return ''
  const name = element.tagName.toLowerCase().replace(/^\w+:/, '')
  const parts = [...element.children].filter(
    child => !/annotation/i.test(child.tagName)
  )
  const at = (i: number) => (parts[i] ? mathmlToTex(parts[i], depth + 1) : '')
  const all = () =>
    parts
      .map((_, i) => at(i))
      .join(' ')
      .replace(/ {2,}/g, ' ')
      .trim()
  const text = (element.textContent ?? '').trim()
  switch (name) {
    case 'mi':
      return text.length > 1 && /^[a-zA-Z]+$/.test(text)
        ? `\\mathrm{${text}}`
        : text
    case 'mn':
      return text
    case 'mo':
      return OPERATORS[text] ?? text
    case 'mtext':
    case 'ms':
      return text ? `\\text{${text.replace(/[\\{}]/g, '')}}` : ''
    case 'mspace':
      return ''
    case 'mfrac':
      return `\\frac{${at(0)}}{${at(1)}}`
    case 'msqrt':
      return `\\sqrt{${all()}}`
    case 'mroot':
      return `\\sqrt[${at(1)}]{${at(0)}}`
    case 'msup':
      return `{${at(0)}}^{${at(1)}}`
    case 'msub':
      return `{${at(0)}}_{${at(1)}}`
    case 'msubsup':
      return `{${at(0)}}_{${at(1)}}^{${at(2)}}`
    case 'mover':
    case 'munder': {
      const accent = ACCENTS[(parts[1]?.textContent ?? '').trim()]
      if (accent) return `\\${accent}{${at(0)}}`
      if (
        /^(?:[∑∏∫⋃⋂]|lim|max|min|sup|inf)$/.test(
          (parts[0]?.textContent ?? '').trim()
        )
      ) {
        return `${limitBase(parts[0], at(0))}${name === 'mover' ? '^' : '_'}{${at(1)}}`
      }
      return `\\${name === 'mover' ? 'overset' : 'underset'}{${at(1)}}{${at(0)}}`
    }
    case 'munderover':
      return `${limitBase(parts[0], at(0))}_{${at(1)}}^{${at(2)}}`
    case 'mfenced': {
      const open = element.getAttribute('open') ?? '('
      const close = element.getAttribute('close') ?? ')'
      const side = (sign: string) =>
        sign === '' ? '.' : sign === '{' ? '\\{' : sign === '}' ? '\\}' : sign
      return `\\left${side(open)}${parts.map((_, i) => at(i)).join(',')}\\right${side(close)}`
    }
    case 'mtable':
      return `\\begin{matrix} ${parts.map((_, i) => at(i)).join(' \\\\ ')} \\end{matrix}`
    case 'mtr':
    case 'mlabeledtr':
      return parts.map((_, i) => at(i)).join(' & ')
    case 'mphantom':
    case 'merror':
      return ''
    default:
      return parts.length > 0 ? all() : text
  }
}

/** x^2 and not {x}^{2} */
const tight = (tex: string) =>
  tex
    .replace(/\{([a-zA-Z0-9])\}(?=[\^_])/g, '$1')
    .replace(/([\^_])\{([a-zA-Z0-9])\}/g, '$1$2')

const limitBase = (element: Element | undefined, tex: string) => {
  const text = (element?.textContent ?? '').trim()
  return /^(?:lim|max|min|sup|inf)$/.test(text) ? `\\${text}` : tex
}
