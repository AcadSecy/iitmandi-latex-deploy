import { loadMathJax } from '@/features/mathjax/load-mathjax'
import { writeOutUnits } from '@/features/mathjax/siunitx'

export type Drawn = {
  /** An <svg>, to be copied; null when MathJax can't read the formula */
  svg: SVGElement | null
  /** How wide it is, in em */
  width: number
}

// One line whatever the width, so that it can be compared with the page
const OPTIONS = { display: true, em: 16, ex: 8, containerWidth: 1e6 }
// how high an x is in the font that MathJax draws with
const EM_PER_EX = 0.442

let load: typeof loadMathJax = loadMathJax
const cache = new Map<string, Promise<Drawn>>()
let defined: string | null = null

/** For tests, which have no browser to load the MathJax of the site */
export function setMathJaxLoader(loader: typeof loadMathJax | null) {
  load = loader ?? loadMathJax
  cache.clear()
  defined = null
}

async function typeset(latex: string, definitions: string): Promise<Drawn> {
  const MathJax = await load()
  MathJax.texReset([0])
  if (definitions && defined !== definitions) {
    defined = definitions
    try {
      await MathJax.tex2svgPromise(writeOutUnits(definitions, definitions))
    } catch {
      // as in the preview of the editor: what can't be read shows in the formula
    }
  }
  const element: Element = await MathJax.tex2svgPromise(
    writeOutUnits(latex, definitions),
    OPTIONS
  )
  const svg = element.querySelector('svg')
  if (!svg || element.querySelector('[data-mjx-error]')) {
    return { svg: null, width: 0 }
  }
  return {
    svg: svg as SVGElement,
    width: parseFloat(svg.getAttribute('width') ?? '0') * EM_PER_EX,
  }
}

/** Draws a formula on a line of its own, as MathJax shows it in the editor */
export function draw(latex: string, definitions = '') {
  const key = `${definitions}\n${latex}`
  let drawn = cache.get(key)
  if (!drawn) {
    if (cache.size > 1000) cache.clear()
    drawn = typeset(latex, definitions)
    cache.set(key, drawn)
    drawn.catch(() => cache.delete(key))
  }
  return drawn
}

/** Without what stands beside a formula on the page */
export const withoutLabels = (latex: string) =>
  latex
    .replace(/\\(?:label|tag\*?)\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:nonumber|notag)(?![a-zA-Z])/g, '')
    .replace(/\n[^\S\n]*(?=\n)/g, '')
