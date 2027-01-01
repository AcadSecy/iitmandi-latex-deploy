import { Fragment, useMemo } from 'react'
import type {
  Block,
  Inline,
} from '../../../../text-converter/frontend/js/model'
import { parseMarkdown } from '../../../../text-converter/frontend/js/markdown'
import Math from '../../../../formula-library/frontend/js/components/math'
import { PLACE } from '../notebook'

function InlineView({
  nodes,
  pictureUrl,
}: {
  nodes: Inline[]
  pictureUrl: (id: string) => string | undefined
}) {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={i}>{node.text}</Fragment>
      case 'code':
        return <code key={i}>{node.text}</code>
      case 'math':
        return <Math key={i} tex={node.tex} display={node.isBlock} />
      case 'break':
        return <br key={i} />
      case 'image': {
        const url = node.src.startsWith(PLACE)
          ? pictureUrl(node.src.slice(PLACE.length))
          : undefined
        return url ? <img key={i} src={url} alt={node.alt} /> : null
      }
      default: {
        const inner = (
          <InlineView nodes={node.children} pictureUrl={pictureUrl} />
        )
        switch (node.type) {
          case 'strong':
            return <strong key={i}>{inner}</strong>
          case 'em':
            return <em key={i}>{inner}</em>
          case 'sup':
            return <sup key={i}>{inner}</sup>
          case 'sub':
            return <sub key={i}>{inner}</sub>
          case 'footnote':
            return <small key={i}> ({inner})</small>
          case 'link':
            return <u key={i}>{inner}</u>
          default:
            return <span key={i}>{inner}</span>
        }
      }
    }
  })
}

function Blocks({
  blocks,
  pictureUrl,
}: {
  blocks: Block[]
  pictureUrl: (id: string) => string | undefined
}) {
  const inline = (nodes: Inline[]) => (
    <InlineView nodes={nodes} pictureUrl={pictureUrl} />
  )
  return blocks.map((block, i) => {
    switch (block.type) {
      case 'heading':
        return (
          <p
            key={i}
            className="notebook-import-heading"
            data-level={block.level}
          >
            {inline(block.children)}
          </p>
        )
      case 'paragraph':
        return <p key={i}>{inline(block.children)}</p>
      case 'code':
        return <pre key={i}>{block.text}</pre>
      case 'quote':
        return (
          <blockquote key={i}>
            <Blocks blocks={block.blocks} pictureUrl={pictureUrl} />
          </blockquote>
        )
      case 'list': {
        const List = block.isNumbered ? 'ol' : 'ul'
        return (
          <List key={i}>
            {block.items.map((item, n) => (
              <li key={n}>
                <Blocks blocks={item.blocks} pictureUrl={pictureUrl} />
              </li>
            ))}
          </List>
        )
      }
      case 'table':
        return (
          <div key={i} className="notebook-import-table">
            <table>
              <tbody>
                {[...(block.header ? [block.header] : []), ...block.rows].map(
                  (row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c}>{inline(cell)}</td>
                      ))}
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )
      default:
        return null
    }
  })
}

/** The text of a cell, drawn from its own parts and never as HTML */
export default function BlockView({
  source,
  pictureUrl,
}: {
  source: string
  pictureUrl: (id: string) => string | undefined
}) {
  const blocks = useMemo(() => parseMarkdown(source).blocks, [source])
  return <Blocks blocks={blocks} pictureUrl={pictureUrl} />
}
