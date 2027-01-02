import type { Formula, FormulaText, SubjectId } from '../formula'
import { algebra } from './algebra'
import { trigonometry } from './trigonometry'
import { calculus } from './calculus'
import { linearAlgebra } from './linear-algebra'
import { probability } from './probability'
import { differentialEquations } from './differential-equations'
import { transforms } from './transforms'
import { complex } from './complex'
import { vectorCalculus } from './vector-calculus'
import { mechanics } from './mechanics'
import { waves } from './waves'
import { electromagnetism } from './electromagnetism'
import { thermodynamics } from './thermodynamics'
import { quantum } from './quantum'
import { circuits } from './circuits'
import { control } from './control'
import { fluids } from './fluids'
import { materials } from './materials'
import { chemistry } from './chemistry'

const of = (subject: SubjectId, formulas: FormulaText[]): Formula[] =>
  formulas.map(formula => ({ ...formula, subject }))

/** The whole library, in the order of the subjects */
export const FORMULAS: Formula[] = [
  ...of('algebra', algebra),
  ...of('trigonometry', trigonometry),
  ...of('calculus', calculus),
  ...of('linear-algebra', linearAlgebra),
  ...of('probability', probability),
  ...of('differential-equations', differentialEquations),
  ...of('transforms', transforms),
  ...of('complex', complex),
  ...of('vector-calculus', vectorCalculus),
  ...of('mechanics', mechanics),
  ...of('waves', waves),
  ...of('electromagnetism', electromagnetism),
  ...of('thermodynamics', thermodynamics),
  ...of('quantum', quantum),
  ...of('circuits', circuits),
  ...of('control', control),
  ...of('fluids', fluids),
  ...of('materials', materials),
  ...of('chemistry', chemistry),
]
