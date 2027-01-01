import { useEffect, useRef } from 'react'
import { loadMathJax } from '@/features/mathjax/load-mathjax'

// Typesets a formula that changes while the user types: the old one stays
// until the new one is there, and a wide one is made smaller to fit
export default function MathPreview({
  latex,
  display = false,
  onChecked,
}: {
  latex: string
  display?: boolean
  /** Whether MathJax could read the formula */
  onChecked?: (ok: boolean) => void
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const onCheckedRef = useRef(onChecked)
  onCheckedRef.current = onChecked

  useEffect(() => {
    let cancelled = false
    const typeset = async () => {
      const MathJax = await loadMathJax()
      const element = ref.current
      if (cancelled || !element) return
      MathJax.texReset([0])
      const math = await MathJax.tex2svgPromise(latex, {
        ...MathJax.getMetricsFor(element, display),
        display,
        // no line breaks of its own: the preview is as the page will be
        containerWidth: 10000,
      })
      if (cancelled) return
      const svg = math.querySelector('svg')
      const width = parseFloat(svg?.getAttribute('width') ?? '')
      if (display && svg && width) {
        svg.style.maxWidth = '100%'
        svg.style.height = 'auto'
        // smaller than this can't be read: then the preview scrolls
        svg.style.minWidth = `${width * 0.7}ex`
      }
      element.replaceChildren(math)
      onCheckedRef.current?.(!math.querySelector('[data-mml-node="merror"]'))
    }
    // long derivations wait for a pause in the typing
    const wait = !display ? 0 : latex.length > 3000 ? 300 : 80
    const timer = window.setTimeout(() => {
      typeset().catch(() => {
        if (!cancelled) onCheckedRef.current?.(false)
      })
    }, wait)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [latex, display])

  return (
    <span
      ref={ref}
      className={display ? 'matrix-tools-math-display' : undefined}
      role="img"
      aria-label={latex}
    />
  )
}
