import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ImageSquare } from '@phosphor-icons/react'
import type { Macro } from '../macros'
import {
  Block,
  Inline,
  parseLatexLine,
  parseLatexText,
  Style,
} from '../latex-text'
import { typeset } from '../typeset'

const MacrosContext = createContext<Macro[]>([])
/** The titles that references show, by label */
export const LabelsContext = createContext(new Map<string, string>())

/** A formula; its LaTeX shows until it is typeset, and stays if it cannot be */
export function Formula({
  tex,
  display = false,
  oneLine = false,
  macros,
}: {
  tex: string
  display?: boolean
  oneLine?: boolean
  macros?: Macro[]
}) {
  const inherited = useContext(MacrosContext)
  const own = macros ?? inherited
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    let wanted = true
    element.textContent = tex
    element.dataset.state = 'source'
    typeset(tex, {
      display,
      macros: own,
      element,
      oneLine,
      isWanted: () => wanted && element.isConnected,
    })
      .then(math => {
        if (!math || !wanted) return
        element.replaceChildren(math)
        element.dataset.state = 'typeset'
      })
      .catch(() => {
        // the LaTeX stays
      })
    return () => {
      wanted = false
    }
  }, [tex, display, oneLine, own])

  return (
    <span
      ref={ref}
      role="math"
      aria-label={tex}
      className={display ? 'latex-formula latex-display' : 'latex-formula'}
    />
  )
}

const TAGS: Record<Style, keyof JSX.IntrinsicElements> = {
  strong: 'strong',
  em: 'em',
  code: 'code',
  underline: 'u',
  'small-caps': 'span',
  sup: 'sup',
  sub: 'sub',
}

function Reference({ label, words }: { label: string; words: string }) {
  const macros = useContext(MacrosContext)
  const title = useContext(LabelsContext).get(label)
  const nodes = useMemo(
    () => title && parseLatexLine(title, macros),
    [title, macros]
  )
  return (
    <span className="latex-reference">
      {nodes ? <InlineNodes nodes={nodes} /> : words}
    </span>
  )
}

function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        switch (node.type) {
          case 'text':
            return node.text
          case 'math':
            return <Formula key={index} tex={node.tex} />
          case 'break':
            return <br key={index} />
          case 'reference':
            return <Reference key={index} {...node} />
          case 'style': {
            const Tag = TAGS[node.style] as 'span'
            return (
              <Tag
                key={index}
                className={
                  node.style === 'small-caps' ? 'latex-small-caps' : undefined
                }
              >
                <InlineNodes nodes={node.children} />
              </Tag>
            )
          }
          default:
            return null
        }
      })}
    </>
  )
}

function BlockNode({ block }: { block: Block }) {
  const { t } = useTranslation()
  switch (block.type) {
    case 'paragraph':
      return (
        <p>
          <InlineNodes nodes={block.children} />
        </p>
      )
    case 'math':
      return (
        <div className="latex-display-row">
          <Formula tex={block.tex} display />
        </div>
      )
    case 'list': {
      if (block.kind === 'terms') {
        return (
          <dl>
            {block.items.map((item, index) => (
              <div key={index}>
                <dt>
                  <InlineNodes nodes={item.term ?? []} />
                </dt>
                <dd>
                  <Blocks blocks={item.blocks} />
                </dd>
              </div>
            ))}
          </dl>
        )
      }
      const Tag = block.kind === 'numbers' ? 'ol' : 'ul'
      return (
        <Tag
          style={
            block.kind === 'numbers'
              ? { listStyleType: block.numbers }
              : undefined
          }
        >
          {block.items.map((item, index) => (
            <li
              key={index}
              className={item.term ? 'latex-own-mark' : undefined}
            >
              {item.term && (
                <span className="latex-mark">
                  <InlineNodes nodes={item.term} />{' '}
                </span>
              )}
              <Blocks blocks={item.blocks} />
            </li>
          ))}
        </Tag>
      )
    }
    case 'table':
      return (
        <div className="latex-table">
          <table>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>
                      <InlineNodes nodes={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'code':
      return <pre>{block.text}</pre>
    case 'quote':
      return (
        <blockquote>
          <Blocks blocks={block.blocks} />
        </blockquote>
      )
    case 'picture':
      return (
        <p className="latex-picture">
          <ImageSquare size={18} aria-hidden />
          {t('revision_cards_picture')}
        </p>
      )
    default:
      return null
  }
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, index) => (
        <BlockNode key={index} block={block} />
      ))}
    </>
  )
}

/** LaTeX text as elements: paragraphs, lists, tables and formulas */
export function LatexText({ tex, macros }: { tex: string; macros: Macro[] }) {
  const blocks = useMemo(() => parseLatexText(tex, macros), [tex, macros])
  return (
    <MacrosContext.Provider value={macros}>
      <div className="latex-text">
        <Blocks blocks={blocks} />
      </div>
    </MacrosContext.Provider>
  )
}

/** The LaTeX of a title or heading, on one line */
export function LatexLine({ tex, macros }: { tex: string; macros: Macro[] }) {
  const nodes = useMemo(() => parseLatexLine(tex, macros), [tex, macros])
  return (
    <MacrosContext.Provider value={macros}>
      <InlineNodes nodes={nodes} />
    </MacrosContext.Provider>
  )
}
