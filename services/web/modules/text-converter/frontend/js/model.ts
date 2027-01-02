/** A document between what was pasted and LaTeX */
export type Inline =
  | { type: 'text'; text: string }
  | {
      type: 'strong' | 'em' | 'strike' | 'underline' | 'sup' | 'sub'
      children: Inline[]
    }
  | { type: 'code'; text: string }
  | { type: 'math'; tex: string; isBlock: boolean; source: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'image'; alt: string; src: string }
  | { type: 'footnote'; children: Inline[] }
  | { type: 'break' }

export type Item = { blocks: Block[]; done?: boolean }

export type Block =
  | { type: 'heading'; level: number; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; isNumbered: boolean; start: number; items: Item[] }
  | { type: 'code'; text: string; language: string }
  | { type: 'quote'; blocks: Block[] }
  | {
      type: 'table'
      align: Align[]
      header: Inline[][] | null
      rows: Inline[][][]
    }
  | { type: 'rule' }

export type Align = 'l' | 'c' | 'r'

/** The words of some text, without how they look */
export function plainInline(nodes: Inline[]): string {
  return nodes
    .map(node => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.text
        case 'math':
          return node.tex
        case 'image':
          return ''
        case 'break':
          return ' '
        case 'footnote':
          return ''
        default:
          return plainInline(node.children)
      }
    })
    .join('')
}
