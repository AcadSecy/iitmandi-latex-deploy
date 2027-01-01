import path from 'node:path'
import { Worker } from 'node:worker_threads'

/** Starts MathJax for a test. Call stop() after the last formula. */
export function startMathJax() {
  const worker = new Worker(path.join(__dirname, 'mathjax-worker.cjs'))
  const waiting = new Map<
    number,
    { resolve: (math: Element) => void; reject: (error: Error) => void }
  >()
  let last = 0
  worker.on('message', ({ id, html, error }) => {
    const { resolve, reject } = waiting.get(id)!
    waiting.delete(id)
    if (error) reject(new Error(error))
    else {
      resolve(
        new DOMParser().parseFromString(html, 'text/html').body
          .firstElementChild!
      )
    }
  })
  worker.on('error', error => {
    for (const { reject } of waiting.values()) reject(error)
  })

  const tex2svgPromise = (tex: string, options: object = { display: true }) =>
    new Promise<Element>((resolve, reject) => {
      const id = ++last
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, tex, options })
    })

  return {
    /** What loadMathJax gives the game, as far as it uses it */
    MathJax: { tex2svgPromise, texReset() {} },
    stop: () => worker.terminate(),
  }
}
