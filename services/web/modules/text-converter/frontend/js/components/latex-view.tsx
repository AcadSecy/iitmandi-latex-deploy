import { memo, useMemo } from 'react'

const PARTS =
  /((?<!\\)%.*)|(\$[^$\n]+\$)|(\\(?:begin|end)\{[^{}]*\})|(\\(?:[a-zA-Z]+\*?|[^a-zA-Z\s]))/g
/** Colours help in a page or two; a long text is shown at once without */
const MOST = 60_000

/** LaTeX with its commands, formulas and comments in colours */
function LatexView({ latex }: { latex: string }) {
  const parts = useMemo(() => {
    if (latex.length > MOST) return latex
    const result = []
    let from = 0
    for (const match of latex.matchAll(PARTS)) {
      const kind = match[1]
        ? 'comment'
        : match[2]
          ? 'math'
          : match[3]
            ? 'block'
            : 'command'
      result.push(
        latex.slice(from, match.index),
        <span key={match.index} className={`text-converter-${kind}`}>
          {match[0]}
        </span>
      )
      from = match.index + match[0].length
    }
    result.push(latex.slice(from))
    return result
  }, [latex])
  return <code>{parts}</code>
}

export default memo(LatexView)
