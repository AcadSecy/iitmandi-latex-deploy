import type { MathfieldElement } from 'mathlive'

/**
 * Whether the cursor of a field is behind the end of its formula.
 *
 * Leaving MathLive's entry of a LaTeX command while something in it is selected
 * (\sqrt, Shift+Left, Right) replaces the typed command by its result, but keeps
 * the old selection. When the result is shorter, the selection is outside of
 * the formula. MathLive answers each key after that with an error, and it no
 * longer tells when the formula changes: only a new field works again.
 */
export const isCursorOutside = ({
  position,
  lastOffset,
  selection,
}: Pick<MathfieldElement, 'position' | 'lastOffset' | 'selection'>) =>
  position > lastOffset ||
  selection.ranges.some(range => Math.max(...range) > lastOffset)
