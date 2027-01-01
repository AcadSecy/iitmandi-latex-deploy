import { useEffect, useRef, useState } from 'react'
import classNames from 'classnames'
import { mathmlOf, typesetGoal } from '../typeset'

/** Shows what MathJax drew. The same picture may be on the page twice. */
export function DrawnMath({
  element,
  className,
}: {
  element: Element | null
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    ref.current?.replaceChildren(...(element ? [element.cloneNode(true)] : []))
  }, [element])
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={classNames('latex-practice-math', className)}
    />
  )
}

/** A formula of the game, for the eyes and for screen readers */
export function MathView({
  tex,
  className,
}: {
  tex: string
  className?: string
}) {
  const [drawn, setDrawn] = useState<{ tex: string; element: Element } | null>(
    null
  )
  const spokenRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let current = true
    typesetGoal(tex)
      .then(({ element }) => current && setDrawn({ tex, element }))
      .catch(() => {})
    mathmlOf(tex)
      .then(math => {
        if (current) spokenRef.current?.replaceChildren(...(math ? [math] : []))
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [tex])

  return (
    <>
      <DrawnMath
        element={drawn?.tex === tex ? drawn.element : null}
        className={className}
      />
      <span ref={spokenRef} className="visually-hidden" />
    </>
  )
}
