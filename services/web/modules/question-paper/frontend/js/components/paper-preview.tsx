import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  answerKey,
  hasParts,
  LETTERS,
  marksText,
  Paper,
  Question,
  Space,
  totalMarks,
  versionOf,
} from '../paper'
import Words from './words'

/** The height of one cm beside the size of the letters */
const CM = 2.3

function AnswerSpace({ space: { look, cm } }: { space: Space }) {
  if (look === 'none') return null
  const height = `${cm * CM}em`
  if (look !== 'lines') {
    return (
      <div
        className="question-paper-space"
        data-look={look}
        style={{ height }}
      />
    )
  }
  return (
    <div className="question-paper-space" data-look="lines">
      {Array.from({ length: Math.max(1, Math.floor(cm / 0.85)) }, (_, line) => (
        <div key={line} />
      ))}
    </div>
  )
}

function Solution({ text }: { text: string }) {
  return (
    <div className="question-paper-solution">
      <strong>Solution:</strong> <Words text={text} />
    </div>
  )
}

const Marks = ({ marks }: { marks: number }) =>
  marks > 0 ? (
    <span className="question-paper-marks">[{marksText(marks)}]</span>
  ) : null

function QuestionView({
  question,
  number,
  withSolutions,
  isCurrent,
  onOpen,
}: {
  question: Question
  number: number
  withSolutions: boolean
  isCurrent: boolean
  onOpen: (id: string) => void
}) {
  const { t } = useTranslation()
  const isSplit = hasParts(question)
  const answer = (space: Space, solution: string) =>
    withSolutions && solution.trim() ? (
      <Solution text={solution} />
    ) : (
      <AnswerSpace space={space} />
    )
  return (
    // the card of the question is the way for the keyboard
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <li
      data-current={isCurrent || undefined}
      data-question={question.id}
      onClick={() => onOpen(question.id)}
    >
      <span className="question-paper-number">{number}.</span>
      <div className="question-paper-body">
        {question.text.trim() ? (
          <Words text={question.text} withAnswers={withSolutions} />
        ) : (
          <p className="question-paper-nothing">
            {t('question_paper_no_text_yet')}
          </p>
        )}
        {isSplit && (
          <ol>
            {question.parts.map((part, index) => (
              <li key={part.id}>
                <span className="question-paper-number">
                  ({String.fromCharCode(97 + index)})
                </span>
                <div className="question-paper-body">
                  <Words text={part.text} withAnswers={withSolutions} />
                  {answer(part.space, part.solution)}
                </div>
                <Marks marks={part.marks} />
              </li>
            ))}
          </ol>
        )}
        {question.kind === 'choice' && (
          <ol data-row={question.inOneRow || undefined}>
            {question.options.map((option, index) => (
              <li
                key={option.id}
                data-right={(withSolutions && option.isRight) || undefined}
              >
                <span className="question-paper-number">
                  {String.fromCharCode(65 + index)}.
                </span>
                <div className="question-paper-body">
                  <Words text={option.text} />
                </div>
              </li>
            ))}
          </ol>
        )}
        {question.kind === 'truefalse' && (
          <p className="question-paper-true">
            {[true, false].map(value => {
              const isRight = withSolutions && question.isTrue === value
              return (
                <span key={String(value)} data-right={isRight || undefined}>
                  {isRight ? '✓' : '○'} {value ? 'True' : 'False'}
                </span>
              )
            })}
          </p>
        )}
        {question.kind === 'open' && !isSplit
          ? answer(question.space, question.solution)
          : withSolutions &&
            question.solution.trim() && <Solution text={question.solution} />}
      </div>
      {!isSplit && <Marks marks={question.marks} />}
    </li>
  )
}

/** The paper about as the PDF shows it, on one long sheet */
function PaperPreview({
  paper,
  current,
  onOpen,
}: {
  paper: Paper
  current: string | null
  onOpen: (id: string) => void
}) {
  const { t } = useTranslation()
  const { heading, versions, withSolutions } = paper
  const version = Math.min(paper.printed, versions - 1)
  const isMixed = versions > 1
  const total = totalMarks(paper)
  const marks = heading.marks.trim() || (total > 0 ? marksText(total) : '')
  const instructions = heading.instructions
    .split('\n')
    .filter(line => line.trim())
  const key = isMixed && withSolutions ? answerKey(paper, version) : []
  let number = 0
  return (
    <section
      className="question-paper-sheet"
      aria-label={t('question_paper_preview')}
    >
      <header>
        {heading.course.trim() && (
          <div className="question-paper-course">
            <Words text={heading.course} />
          </div>
        )}
        {heading.title.trim() && (
          <div className="question-paper-title">
            <Words text={heading.title} />
          </div>
        )}
        {isMixed && <div>Version {LETTERS[version]}</div>}
      </header>
      {(heading.date.trim() || heading.time.trim() || marks) && (
        <div className="question-paper-facts">
          {heading.date.trim() && <span>Date: {heading.date}</span>}
          {heading.time.trim() && <span>Time: {heading.time}</span>}
          {marks && <span>Maximum marks: {marks}</span>}
        </div>
      )}
      {heading.hasNameLine && (
        <div className="question-paper-name">
          <span>Name:</span>
          <i />
          <span>Roll number:</span>
          <i />
        </div>
      )}
      {instructions.length > 0 && (
        <>
          <strong>Instructions</strong>
          <ul>
            {instructions.map((line, index) => (
              <li key={index}>
                <Words text={line} />
              </li>
            ))}
          </ul>
        </>
      )}
      {versionOf(paper, version).map(({ section, questions }, index) => (
        <div key={section?.id ?? index}>
          {section && (
            <div className="question-paper-section">
              <strong>
                <Words text={section.title} />
              </strong>
              {section.note.trim() && <Words text={section.note} />}
            </div>
          )}
          <ol className="question-paper-questions">
            {questions.map(question => (
              <QuestionView
                key={question.id}
                question={question}
                number={++number}
                withSolutions={withSolutions}
                isCurrent={question.id === current}
                onOpen={onOpen}
              />
            ))}
          </ol>
        </div>
      ))}
      {key.length > 0 && (
        <div className="question-paper-printed-key">
          <strong>Answer key, version {LETTERS[version]}</strong>
          <p>
            {key.map(({ number, answer }) => (
              <span key={number}>
                {number}. <strong>{answer}</strong>
              </span>
            ))}
          </p>
        </div>
      )}
    </section>
  )
}

export default memo(PaperPreview)
