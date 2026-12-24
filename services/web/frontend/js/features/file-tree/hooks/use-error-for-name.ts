import { useState } from 'react'

/**
 * The error of the last attempt is about the name that was submitted, so it no
 * longer applies once that name is changed.
 */
export function useErrorForName<T>(error: T, name: string): T | null {
  const [last, setLast] = useState({ error, name })

  if (last.error !== error) {
    setLast({ error, name })
    return error
  }

  return last.name === name ? error : null
}
