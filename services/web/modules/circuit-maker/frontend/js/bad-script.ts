/**
 * Whether math has a _ or ^ with nothing after it, as in V_, or two of them on
 * one letter, as in V_a_b. TeX stops at both.
 */
export function hasBadScript(math: string) {
  const text = math
    // \_ and \^ are signs of their own
    .replace(/\\[_^]/g, 'x')
  return (
    /[_^]\s*(?:$|[_^}&]|\\\\)/.test(text) ||
    /([_^])\s*(?:[^\s{}\\]|\{[^{}]*\}|\\[a-zA-Z]+(?!\s*\{))\s*\1/.test(text)
  )
}

/** Without the _ or ^ at the end that somebody has only begun to type */
export const withoutOpenScript = (math: string) =>
  math.replace(/(?<!\\)[_^]\s*$/, '')
