import { loadMathJax } from '@/features/mathjax/load-mathjax'
import { writeOutUnits } from '@/features/mathjax/siunitx'
import { Drawing, flatDrawing } from './flat-drawing'
import { withoutNumbers } from './formula-source'

export type Typeset = {
  drawing: Drawing | null
  /** What MathJax could not read, in its words */
  error: string | null
  /** Commands that it does not know and shows in red */
  unknown: string[]
}

// One line whatever the width, so that the look does not depend on the window
const OPTIONS = { display: true, em: 16, ex: 8, containerWidth: 1e6 }

let load: typeof loadMathJax = loadMathJax

/** For tests, which have no browser to load the MathJax of the site */
export function setMathJaxLoader(loader: typeof loadMathJax | null) {
  load = loader ?? loadMathJax
}

/** Draws a formula with the MathJax and the commands that the preview uses */
export async function typeset(
  latex: string,
  definitions: string
): Promise<Typeset> {
  const MathJax = await load()
  MathJax.texReset([0])
  if (definitions) {
    try {
      await MathJax.tex2svgPromise(writeOutUnits(definitions, definitions))
    } catch {
      // as in the preview: one that can't be read shows in the formula
    }
  }
  const element: Element = await MathJax.tex2svgPromise(
    writeOutUnits(withoutNumbers(latex), definitions),
    OPTIONS
  )
  const svg = element.querySelector('svg')
  const error =
    element.querySelector('[data-mjx-error]')?.getAttribute('data-mjx-error') ??
    null
  const unknown = [
    ...element.querySelectorAll(
      '[data-mml-node="mtext"][fill="red"][data-latex]'
    ),
  ]
    .map(node => node.getAttribute('data-latex') ?? '')
    .filter(name => /^\\[a-zA-Z]+$/.test(name))
  return {
    drawing: svg && !error ? flatDrawing(svg) : null,
    error,
    unknown: [...new Set(unknown)],
  }
}
