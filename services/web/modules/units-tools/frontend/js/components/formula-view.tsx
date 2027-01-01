import { useEffect, useRef, useState } from 'react'
import { loadMathJax } from '@/features/mathjax/load-mathjax'
import { debugConsole } from '@/utils/debugging'

/**
 * A formula that follows what is typed: the old one stays until the new one
 * is there, and a wide one gets smaller down to a size that can be read.
 */
export default function FormulaView({
  latex,
  label,
  className,
}: {
  latex: string
  /** What a screen reader says */
  label: string
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const typeset = async () => {
      const MathJax = await loadMathJax()
      const element = ref.current
      if (cancelled || !element) return
      MathJax.texReset([0])
      const math = await MathJax.tex2svgPromise(latex, {
        ...MathJax.getMetricsFor(element, true),
        display: true,
        // no line breaks that the page would not have
        containerWidth: 10000,
      })
      if (cancelled) return
      const svg = math.querySelector('svg')
      const width = parseFloat(svg?.getAttribute('width') ?? '')
      if (svg && width) {
        svg.style.maxWidth = '100%'
        svg.style.height = 'auto'
        svg.style.minWidth = `${width * 0.55}ex`
      }
      element.replaceChildren(math)
      setFailed(false)
    }
    const timer = window.setTimeout(() => {
      typeset().catch(error => {
        debugConsole.error(error)
        if (!cancelled) setFailed(true)
      })
    }, 60)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [latex])

  return (
    <span className={className}>
      {/* the text stands in until the formula is there, or if it never is */}
      {failed && <span>{label}</span>}
      <span ref={ref} role="img" aria-label={label} hidden={failed} />
    </span>
  )
}
