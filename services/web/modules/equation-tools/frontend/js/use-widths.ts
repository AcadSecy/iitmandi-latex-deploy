import { useEffect, useMemo, useState } from 'react'
import { draw } from './draw'
import { Analysis, toMeasure, WidthOf } from './layouts'

/**
 * Measures the pieces of the formulas, one after the other. Until a width is
 * known, or when MathJax can't read a piece, it is undefined.
 */
export function useWidths(
  analyses: (Analysis | null)[],
  definitions: string,
  size: number
): { widthOf: WidthOf; isReady: boolean } {
  const [known, setKnown] = useState<{ widths: Map<string, number | null> }>(
    () => ({ widths: new Map() })
  )
  const wanted = useMemo(
    () => [
      ...new Set(
        analyses.flatMap(analysis => (analysis ? toMeasure(analysis) : []))
      ),
    ],
    [analyses]
  )
  const missing = wanted.some(latex => latex && !known.widths.has(latex))

  useEffect(() => {
    if (!missing) return
    let isCurrent = true
    const measure = async () => {
      const { widths } = known
      for (const latex of wanted) {
        if (!latex || widths.has(latex)) continue
        const drawn = await draw(latex, definitions).catch(() => null)
        widths.set(latex, drawn?.svg ? drawn.width : null)
        if (!isCurrent) return
      }
      setKnown({ widths })
    }
    measure()
    return () => {
      isCurrent = false
    }
  }, [definitions, known, missing, wanted])

  const widthOf = useMemo<WidthOf>(
    () => latex => {
      if (!latex) return 0
      const width = known.widths.get(latex)
      return width === null || width === undefined ? undefined : width * size
    },
    [known, size]
  )
  return { widthOf, isReady: !missing }
}
