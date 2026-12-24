export type Point = { x: number; y: number }
export type Stroke = Point[]
export type Recognition = {
  latex: string
  confidence: number | null
  // [start, end] of each part of `latex` the recognizer is not sure of
  unsure?: [number, number][]
  // Its next readings, best first
  others?: string[]
}
export type Recognize = (strokes: Stroke[]) => Promise<Recognition>
export type Outcome =
  | { status: 'result'; result: Recognition }
  | { status: 'error'; error: unknown }

type Timers = {
  set: (fn: () => void, ms: number) => unknown
  clear: (id: unknown) => void
}

export const PAUSE_MS = 600

const browserTimers: Timers = {
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: id => window.clearTimeout(id as number),
}

// Asks for a recognition once the writer pauses. A late answer is dropped
// when newer ink exists or the user has edited the LaTeX since, so it can
// never overwrite either.
export function createRecognitionScheduler(
  recognize: Recognize,
  onOutcome: (outcome: Outcome) => void,
  timers: Timers = browserTimers,
  pauseMs = PAUSE_MS
) {
  let inkVersion = 0
  let editedByUser = false
  let timer: unknown

  async function run(strokes: Stroke[], version: number) {
    let outcome: Outcome
    try {
      outcome = { status: 'result', result: await recognize(strokes) }
    } catch (error) {
      outcome = { status: 'error', error }
    }
    if (version !== inkVersion || editedByUser) return
    onOutcome(outcome)
  }

  return {
    inkChanged(strokes: Stroke[]) {
      inkVersion++
      editedByUser = false
      timers.clear(timer)
      if (strokes.length === 0) return
      const version = inkVersion
      timer = timers.set(() => run(strokes, version), pauseMs)
    },
    userEdited() {
      editedByUser = true
      timers.clear(timer)
    },
    dispose() {
      inkVersion++
      timers.clear(timer)
    },
  }
}
