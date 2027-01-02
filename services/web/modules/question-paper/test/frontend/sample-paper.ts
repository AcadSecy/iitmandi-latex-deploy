import {
  Kind,
  newOption,
  newPaper,
  newPart,
  newQuestion,
  newSection,
  Paper,
  Question,
  shuffle,
} from '../../frontend/js/paper'

/** The same "random" numbers every time */
export function seeded(seed = 7) {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

export const question = (
  kind: Kind,
  text: string,
  more: Partial<Question> = {}
): Question => ({ ...newQuestion(kind, seeded()), text, ...more })

export const options = (...texts: string[]) =>
  texts.map(text =>
    text.startsWith('*')
      ? newOption(seeded(), text.slice(1), true)
      : newOption(seeded(), text)
  )

export function samplePaper(more: Partial<Paper> = {}): Paper {
  return shuffle(
    {
      ...newPaper(),
      heading: {
        course: 'EE 201: Circuits & Signals',
        title: 'Mid-semester examination',
        date: '12 March 2027',
        time: '2 hours',
        marks: '',
        instructions:
          'Answer all questions.\nCalculators are allowed, phones are not.\n[1] means one mark.',
        hasNameLine: true,
      },
      items: [
        newSection('Section A: 100% objective'),
        question('choice', 'The SI unit of force is', {
          options: options('joule', '*newton', 'watt', 'None of the above'),
          solution: "By Newton's second law, $F = ma$.",
        }),
        question('choice', 'Which value is the largest?', {
          options: options('$\\frac12$', '$0.4$', '*50% of 2', '$2^{-3}$'),
          inOneRow: true,
          marks: 1.5,
        }),
        question('truefalse', 'The set [0, 1] is "closed" in $\\mathbb{R}$.', {
          isTrue: true,
        }),
        question('truefalse', '[0, 1) is closed.', { isTrue: false, marks: 0 }),
        question(
          'blank',
          'The capital of India is [[New Delhi]], and $e^{i\\pi} + 1 =$ [[$0$]]. The process is called [[photosynthesis in green plants]].',
          { marks: 3 }
        ),
        { ...newSection('Section B'), note: 'Answer any two of these_three.' },
        question(
          'open',
          'Consider the matrix\n\n$$A = \\begin{pmatrix} 2 & 1 \\\\ 1 & 2 \\end{pmatrix}$$',
          {
            parts: [
              {
                ...newPart('Find its eigenvalues.'),
                marks: 2,
                space: { look: 'lines', cm: 3 },
                solution: 'They are $1$ and $3$.\n\nBoth are real.',
              },
              {
                ...newPart('Is it positive definite?'),
                marks: 0.5,
                space: { look: 'box', cm: 2 },
              },
            ],
          }
        ),
        question(
          'open',
          'Explain in your own words why the sum of the currents that flow into a node of a circuit is zero, and name the law of physics (conservation of a quantity) behind it. Use {at most} 5 lines & ~50 words.',
          {
            marks: 5,
            space: { look: 'blank', cm: 4 },
            solution: 'Charge is conserved.',
          }
        ),
        question('open', 'Sketch the signal $x(t) = \\sin(2\\pi f t)$.', {
          marks: 4,
          space: { look: 'box', cm: 5 },
        }),
      ],
      ...more,
    },
    seeded(11)
  )
}
