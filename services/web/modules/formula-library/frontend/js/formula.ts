export const SUBJECTS = [
  { id: 'algebra', name: 'Algebra' },
  { id: 'trigonometry', name: 'Trigonometry' },
  { id: 'calculus', name: 'Calculus' },
  { id: 'linear-algebra', name: 'Linear algebra' },
  { id: 'probability', name: 'Probability and statistics' },
  { id: 'differential-equations', name: 'Differential equations' },
  { id: 'transforms', name: 'Fourier and Laplace' },
  { id: 'complex', name: 'Complex analysis' },
  { id: 'vector-calculus', name: 'Vector calculus' },
  { id: 'mechanics', name: 'Mechanics' },
  { id: 'waves', name: 'Waves and optics' },
  { id: 'electromagnetism', name: 'Electromagnetism' },
  { id: 'thermodynamics', name: 'Thermodynamics' },
  { id: 'quantum', name: 'Quantum and modern physics' },
  { id: 'circuits', name: 'Signals and circuits' },
  { id: 'control', name: 'Control' },
  { id: 'fluids', name: 'Fluid mechanics' },
  { id: 'materials', name: 'Strength of materials' },
  { id: 'chemistry', name: 'Chemistry' },
] as const

export type SubjectId = (typeof SUBJECTS)[number]['id']

export type FormulaText = {
  /** Also the label: eq:id */
  id: string
  name: string
  tex: string
  /** Goes on after "where": text with math between dollar signs */
  where: string
  /** Goes on after "This holds" */
  holds?: string
  /** Other words people search with */
  words?: string
}

export type Formula = FormulaText & { subject: SubjectId }
