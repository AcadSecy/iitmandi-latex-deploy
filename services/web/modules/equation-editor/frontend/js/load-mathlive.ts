import type { MathfieldElement } from 'mathlive'

export type MathLive = { MathfieldElement: typeof MathfieldElement }

let loading: Promise<MathLive> | null = null

/**
 * MathLive (about 830 kB minified, 225 kB gzipped) and its fonts are only
 * downloaded when the equation editor is first opened: the dynamic import
 * puts them in their own chunks, outside the editor bundle.
 */
export function loadMathLive(): Promise<MathLive> {
  if (!loading) {
    loading = import(/* webpackChunkName: "mathlive" */ './mathlive-setup')
    // after a failure (offline, say), the next opening tries again
    loading.catch(() => {
      loading = null
    })
  }
  return loading
}
