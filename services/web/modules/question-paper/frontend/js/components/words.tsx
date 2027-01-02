import { Fragment, memo, useMemo } from 'react'
import {
  LatexLine,
  LatexText,
} from '../../../../revision-cards/frontend/js/components/latex-content'
import { blankLength, typedToLatex } from '../typed-text'

const NO_MACROS: [] = []

const latexOf = (typed: string) =>
  typedToLatex(typed).tex.replace(/\\texthindi\{([^{}]*)\}/g, '$1')

/** What was typed, as the PDF shows it */
function Words({
  text,
  withAnswers = false,
}: {
  text: string
  /** Whether the blanks are filled in */
  withAnswers?: boolean
}) {
  const hasBlanks = text.includes('[[')
  const whole = useMemo(
    () => (hasBlanks ? '' : latexOf(text)),
    [hasBlanks, text]
  )
  if (!hasBlanks) return <LatexText tex={whole} macros={NO_MACROS} />
  return (
    <div className="latex-text">
      {text
        .trim()
        .split(/\n\s*\n/)
        .map((paragraph, index) => (
          <p key={index}>
            {paragraph.split(/\[\[([^]*?)\]\](?!\])/).map((part, at) =>
              at % 2 === 0 ? (
                <Fragment key={at}>
                  {/^\s/.test(part) && ' '}
                  <LatexLine tex={latexOf(part)} macros={NO_MACROS} />
                  {/\S\s$/.test(part) && ' '}
                </Fragment>
              ) : (
                <span
                  key={at}
                  className="question-paper-blank"
                  style={{
                    minWidth: `${Math.max(2.5, blankLength(part)) * 2.5}em`,
                  }}
                >
                  {withAnswers && (
                    <LatexLine tex={latexOf(part)} macros={NO_MACROS} />
                  )}
                </span>
              )
            )}
          </p>
        ))}
    </div>
  )
}

export default memo(Words)
