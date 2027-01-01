import { loadMathJax } from '@/features/mathjax/load-mathjax'
import { writeOutUnits } from '@/features/mathjax/siunitx'
import { forPreview, Macro } from './macros'

// What formulas of projects use, some of it from mathtools, and MathJax does
// not have without an extension
const BASE = [
  '\\newcommand{\\ensuremath}[1]{#1}',
  '\\newcommand{\\xspace}{}',
  '\\newcommand{\\coloneqq}{\\mathrel{:=}}',
  '\\newcommand{\\eqqcolon}{\\mathrel{=:}}',
  '\\newcommand{\\mathclap}[1]{#1}',
]

/** Formulas typeset without giving the browser time for anything else */
const AT_ONCE = 8

let queue: Promise<unknown> = Promise.resolve()
let count = 0
let defined = ''
// \let runs only once: with two that swap commands, the second time would swap
// them back
const aliases = new Set<string>()

type Options = {
  display: boolean
  macros: Macro[]
  /** Gives the size of the text and the width; must be in the page */
  element: HTMLElement
  /** Never breaks the formula into lines */
  oneLine?: boolean
  /** Whether the result is still needed when its turn comes */
  isWanted: () => boolean
}

async function run(tex: string, options: Options): Promise<Element | null> {
  const { display, macros, element, oneLine, isWanted } = options
  if (++count % AT_ONCE === 0) {
    await new Promise(resolve => window.setTimeout(resolve))
  }
  if (!isWanted()) return null
  const MathJax = await loadMathJax()
  const { tex: source, definitions } = forPreview(tex, macros)
  const all = definitions.join('\n')

  MathJax.texReset([0])
  if (all !== defined) {
    defined = all
    for (const definition of [...BASE, ...definitions]) {
      if (definition.startsWith('\\let')) {
        if (aliases.has(definition)) continue
        aliases.add(definition)
      }
      try {
        await MathJax.tex2svgPromise(writeOutUnits(definition, all))
      } catch {
        // the other definitions can still be right
      }
    }
  }
  if (!isWanted()) return null
  const metrics = MathJax.getMetricsFor(element, display)
  const math = await MathJax.tex2svgPromise(writeOutUnits(source, all), {
    ...metrics,
    ...(oneLine ? { containerWidth: 1e6 } : {}),
    display,
  })
  return math.querySelector('[data-mml-node="merror"]') ? null : math
}

/**
 * Typesets one formula after the other. Null when it is not needed any more or
 * when MathJax cannot read it, so that the text of the formula stays.
 */
export function typeset(tex: string, options: Options) {
  const result = queue.then(() => run(tex, options))
  queue = result.catch(() => {})
  return result
}
