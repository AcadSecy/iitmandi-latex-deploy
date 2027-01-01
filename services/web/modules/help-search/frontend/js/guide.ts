// Reads the guide page of this site into sections of plain text. Nothing of
// the page is ever put into the editor as HTML.

export type Run = {
  text: string
  strong?: boolean
  code?: boolean
  /** Another section of the guide */
  section?: string
  /** An address on this site or elsewhere */
  href?: string
}

export type Block =
  | { type: 'text'; runs: Run[] }
  | { type: 'list'; numbered: boolean; items: Block[][] }
  | { type: 'code'; text: string }

export type Section = {
  /** The place in the page: /learn#id */
  id: string
  title: string
  /** The title of the part that it belongs to, or '' for a part itself */
  parent: string
  blocks: Block[]
  /** All its words, for the search */
  text: string
}

export const GUIDE_URL = '/learn'

const SKIPPED =
  /^(?:figure|img|nav|script|style|svg|button|template|picture|iframe)$/
const INLINE = /^(?:a|strong|b|em|i|code|kbd|span|small|abbr|sub|sup|br)$/

const tag = (node: Node) => node.nodeName.toLowerCase()

function link(element: Element): Pick<Run, 'section' | 'href'> {
  const href = element.getAttribute('href')?.trim() ?? ''
  if (/^#[\w-]+$/.test(href)) return { section: href.slice(1) }
  // no javascript: and the like
  return /^(?:https?:\/\/|\/(?!\/)|mailto:)/.test(href) ? { href } : {}
}

function readRuns(node: Node, style: Omit<Run, 'text'>, into: Run[]) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.textContent ?? '').replace(/\s+/g, ' ')
      if (text) into.push({ ...style, text })
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const name = tag(child)
    if (SKIPPED.test(name)) continue
    if (name === 'br') {
      into.push({ text: ' ' })
      continue
    }
    readRuns(
      child,
      {
        ...style,
        ...(name === 'strong' || name === 'b' ? { strong: true } : {}),
        ...(name === 'code' || name === 'kbd' ? { code: true } : {}),
        ...(name === 'a' ? link(child as Element) : {}),
      },
      into
    )
  }
}

/** Without spaces at the ends and twice in a row */
function tidy(runs: Run[]) {
  const result: Run[] = []
  for (const run of runs) {
    const before = result.at(-1)
    const text =
      !before || before.text.endsWith(' ') ? run.text.trimStart() : run.text
    if (text) result.push({ ...run, text })
  }
  const last = result.at(-1)
  if (last) last.text = last.text.trimEnd()
  return result.filter(({ text }) => text)
}

export function readBlocks(nodes: Iterable<Node>): Block[] {
  const blocks: Block[] = []
  let words: Run[] = []
  const flush = () => {
    const runs = tidy(words)
    if (runs.length > 0) blocks.push({ type: 'text', runs })
    words = []
  }
  for (const node of nodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      words.push({ text: (node.textContent ?? '').replace(/\s+/g, ' ') })
      continue
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const name = tag(node)
    if (SKIPPED.test(name)) continue
    if (INLINE.test(name)) {
      const holder = node.ownerDocument!.createElement('span')
      holder.append(node.cloneNode(true))
      readRuns(holder, {}, words)
      continue
    }
    flush()
    if (name === 'pre') {
      const text = (node.textContent ?? '').replace(/^\n|\s+$/g, '')
      if (text) blocks.push({ type: 'code', text })
    } else if (name === 'ul' || name === 'ol') {
      const items = Array.from((node as Element).children)
        .filter(child => tag(child) === 'li')
        .map(item => readBlocks(item.childNodes))
        .filter(item => item.length > 0)
      if (items.length > 0) {
        blocks.push({ type: 'list', numbered: name === 'ol', items })
      }
    } else if (/^(?:p|h[4-6]|dt|dd|td|th|summary)$/.test(name)) {
      readRuns(node, {}, words)
      flush()
    } else {
      blocks.push(...readBlocks(node.childNodes))
    }
  }
  flush()
  return blocks
}

export function textOf(blocks: Block[]): string {
  return blocks
    .map(block => {
      if (block.type === 'text') {
        return block.runs.map(({ text }) => text).join('')
      }
      if (block.type === 'code') return block.text
      return block.items.map(textOf).join(' ')
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const headingOf = (element: Element) =>
  (element.textContent ?? '').replace(/\s+/g, ' ').trim()

/** Splits the page at its headings and its questions */
export function readGuide(html: string): Section[] {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const article = page.querySelector('.help-article')
  if (!article) return []
  const sections: Section[] = []
  let part = ''
  let nodes: Node[] = []
  let open: Omit<Section, 'blocks' | 'text'> | null = null
  const close = () => {
    if (open) {
      const blocks = readBlocks(nodes)
      sections.push({ ...open, blocks, text: textOf(blocks) })
    }
    nodes = []
    open = null
  }
  for (const node of article.childNodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) {
      nodes.push(node)
      continue
    }
    const element = node as Element
    const name = tag(element)
    if ((name === 'h2' || name === 'h3') && element.id) {
      close()
      const title = headingOf(element)
      open = { id: element.id, title, parent: name === 'h2' ? '' : part }
      if (name === 'h2') part = title
    } else if (name === 'details') {
      const summary = element.querySelector('summary')
      if (!element.id || !summary) continue
      // the questions come after the text of the section that they are in
      const blocks = readBlocks(
        Array.from(element.childNodes).filter(child => child !== summary)
      )
      const question = {
        id: element.id,
        title: headingOf(summary),
        parent: part,
        blocks,
        text: textOf(blocks),
      }
      close()
      sections.push(question)
    } else {
      nodes.push(node)
    }
  }
  close()
  // what this dialog does not have opens in the page itself
  const ids = new Set(sections.map(({ id }) => id))
  const mend = (blocks: Block[]) => {
    for (const block of blocks) {
      if (block.type === 'list') block.items.forEach(mend)
      if (block.type !== 'text') continue
      for (const run of block.runs) {
        if (!run.section || ids.has(run.section)) continue
        run.href = `${GUIDE_URL}#${run.section}`
        delete run.section
      }
    }
  }
  sections.forEach(({ blocks }) => mend(blocks))
  return sections
}

let loaded: Promise<Section[]> | null = null

/** The guide, loaded once; after a failure the next call tries again */
export function loadGuide(): Promise<Section[]> {
  loaded ??= (async () => {
    const response = await fetch(GUIDE_URL, {
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout?.(20_000),
    })
    if (!response.ok) throw new Error(`guide: ${response.status}`)
    const sections = readGuide(await response.text())
    if (sections.length === 0) throw new Error('guide: no sections')
    return sections
  })()
  loaded.catch(() => {
    loaded = null
  })
  return loaded
}

export function forgetGuide() {
  loaded = null
}
