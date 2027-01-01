import { useEffect, useRef, useState } from 'react'
import { loadMathJax } from '@/features/mathjax/load-mathjax'

const cache = new Map<string, Element>()

// In one piece and without MathJax's own line breaks: a wide formula is made
// smaller or scrolls
const OPTIONS = { em: 16, ex: 8, containerWidth: 1e6 }

async function typeset(tex: string, display: boolean) {
  const key = `${display ? 'D' : 'I'}${tex}`
  let drawn = cache.get(key)
  if (!drawn) {
    const MathJax = await loadMathJax()
    MathJax.texReset([0])
    drawn = (await MathJax.tex2svgPromise(tex, {
      ...OPTIONS,
      display,
    })) as Element
    if (cache.size > 2000) cache.clear()
    cache.set(key, drawn)
  }
  return drawn.cloneNode(true) as Element
}

/** A formula; until MathJax has drawn it, its place stays empty */
export default function Math({
  tex,
  display = false,
  label,
}: {
  tex: string
  display?: boolean
  /** What a screen reader says; the LaTeX without one */
  label?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let current = true
    setFailed(false)
    typeset(tex, display).then(
      math => {
        const element = ref.current
        if (!current || !element) return
        const svg = math.querySelector('svg')
        const width = parseFloat(svg?.getAttribute('width') ?? '')
        if (display && svg && width) {
          svg.style.maxWidth = '100%'
          svg.style.height = 'auto'
          // smaller than this can't be read: then it scrolls
          svg.style.minWidth = `${width * 0.66}ex`
        }
        element.replaceChildren(math)
      },
      () => {
        if (current) setFailed(true)
      }
    )
    return () => {
      current = false
    }
  }, [display, tex])

  return failed ? (
    <code>{tex}</code>
  ) : (
    <span
      ref={ref}
      className={display ? 'formula-library-display' : 'formula-library-inline'}
      role="img"
      aria-label={label ?? tex}
    />
  )
}

/** Text with formulas between dollar signs */
export function TextWithMath({ text }: { text: string }) {
  return text
    .split(/(\$[^$]*\$)/)
    .map((part, i) =>
      part.startsWith('$') && part.length > 1 ? (
        <Math key={i} tex={part.slice(1, -1)} />
      ) : (
        part
      )
    )
}
