import { loadMathJax } from '@/features/mathjax/load-mathjax'
import { Drawing, drawingOf } from './compare'
import { waysToFinish } from './tex-input'

export type Typeset = {
  /** The formula as MathJax drew it */
  element: Element
  drawing: Drawing
  /** What MathJax does not understand, in its words */
  error: string | null
  /** A command that neither LaTeX nor its usual packages have */
  unknown: string | null
}

// One line whatever the width, so that the look does not depend on the window
const OPTIONS = { display: true, em: 16, ex: 8, containerWidth: 1e6 }

const loadForGame = loadMathJax
let load: typeof loadMathJax = loadForGame

/** For tests, which have no browser to load the MathJax of the site */
export function setMathJaxLoader(loader: typeof loadMathJax | null) {
  load = loader ?? loadForGame
  goals.clear()
}

async function typeset(tex: string): Promise<Typeset> {
  const MathJax = await load()
  MathJax.texReset([0])
  const element: Element = await MathJax.tex2svgPromise(tex, OPTIONS)
  const drawing = drawingOf(element)
  return {
    element,
    drawing,
    error:
      element
        .querySelector('[data-mjx-error]')
        ?.getAttribute('data-mjx-error') ?? null,
    unknown:
      element.querySelector('[fill="red"]')?.getAttribute('data-latex') ?? null,
  }
}

const goals = new Map<string, Promise<Typeset>>()

/** A formula of the game, typeset once */
export function typesetGoal(tex: string) {
  let goal = goals.get(tex)
  if (!goal) {
    goal = typeset(tex)
    goals.set(tex, goal)
    goal.catch(() => goals.delete(tex))
  }
  return goal
}

/**
 * What the player wrote. While it is not a whole formula yet, `preview` is how
 * it looks with the missing braces added, if that helps.
 */
export async function typesetWritten(
  tex: string
): Promise<Typeset & { preview: Typeset | null }> {
  const written = await typeset(tex)
  if (!written.error) return { ...written, preview: written }
  for (const way of waysToFinish(tex)) {
    const finished = await typeset(way)
    if (!finished.error) return { ...written, preview: finished }
  }
  return { ...written, preview: null }
}

/** The formula as MathML, for screen readers */
export async function mathmlOf(tex: string): Promise<Element | null> {
  const MathJax = await load()
  if (!MathJax.tex2mmlPromise) return null
  const source: string = await MathJax.tex2mmlPromise(tex, { display: true })
  const parsed = new DOMParser().parseFromString(source, 'application/xml')
  const math = parsed.documentElement
  if (math?.localName !== 'math') return null
  // MathJax writes the LaTeX down in each element, which is the answer
  for (const element of [math, ...math.querySelectorAll('*')]) {
    for (const { name } of [...element.attributes]) {
      if (name.startsWith('data-')) element.removeAttribute(name)
    }
  }
  return document.importNode(math, true)
}
