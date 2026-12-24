import { useEffect, useRef } from 'react'
import { loadMathJax } from '@/features/mathjax/load-mathjax'

// Typesets LaTeX; reports which text MathJax checked and whether it parsed, so
// a result for older text is never taken for the current one
export default function TypesetMath({
  latex,
  onChecked,
  ...props
}: {
  latex: string
  onChecked?: (latex: string, ok: boolean) => void
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>) {
  const ref = useRef<HTMLDivElement>(null)
  const onCheckedRef = useRef(onChecked)
  onCheckedRef.current = onChecked

  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (!latex.trim()) {
      element.textContent = ''
      onCheckedRef.current?.(latex, true)
      return
    }
    let cancelled = false
    loadMathJax()
      .then(async MathJax => {
        MathJax.texReset([0])
        const math = await MathJax.tex2svgPromise(latex, {
          ...MathJax.getMetricsFor(element, true),
          display: true,
        })
        if (cancelled) return
        element.textContent = ''
        element.append(math)
        onCheckedRef.current?.(
          latex,
          !math.querySelector('[data-mml-node="merror"]')
        )
      })
      .catch(() => {
        if (!cancelled) onCheckedRef.current?.(latex, false)
      })
    return () => {
      cancelled = true
    }
  }, [latex])

  return <div ref={ref} {...props} />
}
