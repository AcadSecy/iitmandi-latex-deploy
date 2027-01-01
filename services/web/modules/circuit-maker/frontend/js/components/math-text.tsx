import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { loadMathJax } from '@/features/mathjax/load-mathjax'
import { FONT_SIZE, textStart, TextSpot } from '../circuit-layout'

type Typeset = {
  svg: SVGSVGElement
  /** In units of the text size */
  width: number
  height: number
  depth: number
}

const cache = new Map<string, Typeset>()

async function typeset(tex: string): Promise<Typeset | null> {
  const known = cache.get(tex)
  if (known) return known
  const MathJax = await loadMathJax()
  MathJax.texReset([0])
  const container: HTMLElement = await MathJax.tex2svgPromise(tex, {
    // in one piece: text between lines may be split for line breaks
    display: true,
    em: 16,
    ex: 8,
    containerWidth: 1e6,
  })
  const svg = container.querySelector('svg')
  const box = svg?.getAttribute('viewBox')?.split(/\s+/).map(Number)
  if (!svg || box?.length !== 4 || box.some(value => !Number.isFinite(value))) {
    return null
  }
  const [, top, width, height] = box
  const result = {
    svg,
    width: width / 1000,
    height: -top / 1000,
    depth: (height + top) / 1000,
  }
  if (cache.size > 500) cache.clear()
  cache.set(tex, result)
  return result
}

// What to show until the math is ready
const plain = (tex: string) =>
  tex
    .replace(/\\(?:mathrm|text)\{([^{}]*)\}/g, '$1')
    .replaceAll('\\,', ' ')
    .replace(/[\\{}_^]/g, '')

/** Math in the drawing, placed like circuitikz places it */
function MathText({ spot }: { spot: TextSpot }) {
  const { tex } = spot
  const ref = useRef<SVGGElement>(null)
  const [ready, setReady] = useState<{ tex: string; math: Typeset } | null>(
    () => {
      const math = cache.get(tex)
      return math ? { tex, math } : null
    }
  )

  useLayoutEffect(() => {
    let current = true
    typeset(tex)
      .then(math => {
        if (current) setReady(math && { tex, math })
      })
      // without MathJax the plain text stays
      .catch(() => {})
    return () => {
      current = false
    }
  }, [tex])

  // the math before the last key is shown until the new one is ready
  const math = ready?.math
  const place = useMemo(() => {
    const size = math
      ? {
          width: math.width * FONT_SIZE,
          height: math.height * FONT_SIZE,
          depth: math.depth * FONT_SIZE,
        }
      : {
          width: plain(tex).length * FONT_SIZE * 0.5,
          height: FONT_SIZE * 0.7,
          depth: FONT_SIZE * 0.15,
        }
    return { size, start: textStart(spot, size) }
  }, [math, spot, tex])

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !math) return
    const { size, start } = place
    const svg = math.svg.cloneNode(true) as SVGSVGElement
    svg.removeAttribute('style')
    svg.setAttribute('x', String(start.x))
    svg.setAttribute('y', String(-start.y - size.height))
    svg.setAttribute('width', String(size.width))
    svg.setAttribute('height', String(size.height + size.depth))
    svg.setAttribute('overflow', 'visible')
    element.replaceChildren(svg)
  }, [math, place])

  if (!tex) return null
  const turned = spot.rotate
    ? `rotate(${-spot.rotate} ${spot.x} ${-spot.y})`
    : undefined
  return math ? (
    <g key="math" ref={ref} transform={turned} aria-hidden="true" />
  ) : (
    <text
      key="plain"
      transform={turned}
      x={place.start.x}
      y={-place.start.y}
      fontSize={FONT_SIZE}
      aria-hidden="true"
    >
      {plain(tex)}
    </text>
  )
}

export default memo(MathText)
