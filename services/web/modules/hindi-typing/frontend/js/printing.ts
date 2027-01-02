import { documentBodyStart } from '../../../page-setup/frontend/js/preamble'
import { hasPreamble } from '../../../insert-plot/frontend/js/block-insertion'
import {
  compilerState,
  HindiSetup,
  linesForHindi,
  readHindiSetup,
  TEXT_HINDI,
  wholePreamble,
} from './hindi-setup'

export type MainFile = {
  path: string
  text: string
  read: (path: string) => string | null
}

/** Whether the PDF will show Hindi, and how it has to be written for that */
export type Printing = {
  /** The font: there, to be added to this file, or to another file */
  font: 'ready' | 'here' | 'elsewhere'
  setup: HindiSetup
  lines: string[]
  compiler: ReturnType<typeof compilerState>
  compilerName: string | undefined
  mainPath: string | null
}

export function checkPrinting(
  doc: string,
  compilerName: string | undefined,
  main: MainFile | null
): Printing {
  const here = hasPreamble(doc)
  // the open file may have changes that the project does not have yet
  const mainText = here ? doc : (main?.text ?? '')
  const start = documentBodyStart(mainText)
  const preamble = main
    ? wholePreamble(main, main.path, mainText)
    : mainText.slice(0, start === -1 ? mainText.length : start)
  const setup = readHindiSetup(preamble)
  return {
    font: setup ? 'ready' : here ? 'here' : 'elsewhere',
    setup: setup ?? { wrap: TEXT_HINDI },
    lines: setup ? [] : linesForHindi(preamble),
    compiler: compilerState(compilerName, mainText),
    compilerName,
    mainPath: here ? null : (main?.path ?? null),
  }
}
