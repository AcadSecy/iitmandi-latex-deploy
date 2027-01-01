// Which words in capitals are abbreviations, and which are units, formulas of
// chemistry, Roman numbers, names or simply loud.

/** Abbreviations that need no explanation in most texts */
const KNOWN = new Set(
  'PhD BTech MTech BSc MSc BA MA BE ME MBA MBBS BArch LLB USA US UK UN EU UAE IIT IITs NIT IISc ISRO DRDO CSIR UGC AICTE PDF URL ISBN ISSN DOI HTML TV PC AM PM OK ID CV AD BC CE BCE GMT UTC IST CEO DNA RNA GPS USB LED CPU RAM COVID UNESCO UNICEF NASA LASER RADAR CD DVD SMS QR ISO NaN'.split(
    ' '
  )
)

/** Names of programs and the like, whose letters stand for nothing here */
const NO_ABBREVIATION = new Set(
  'LaTeX TeX BibTeX XeLaTeX LuaLaTeX pdfLaTeX TikZ MATLAB GitHub GitLab YouTube PyTorch TensorFlow NumPy SciPy OpenCV JavaScript TypeScript PowerPoint LinkedIn WhatsApp AutoCAD SolidWorks LabVIEW ThingSpeak ImageNet OpenAI ChatGPT macOS iOS iPhone iPad eBay FIGURE TABLE NOTE TODO FIXME XXX TBD THE AND OR NOT NO YES ALL ONLY MUST NEVER ALWAYS NEW OLD IF THEN ELSE END TRUE FALSE NULL FOR WITH FROM BY IN ON OF TO AT AS IS ARE BE AN WE HERE THIS THAT VERY'.split(
    ' '
  )
)

// As they are written on forms here: Asha KUMAR
const SURNAMES = new Set(
  'KUMAR SHARMA SINGH VERMA GUPTA RAO PATEL REDDY IYER NAIR DAS ROY SEN MEHTA JAIN SHAH YADAV MISHRA MISRA KHAN THAKUR NEGI RANA CHAUHAN RATHORE PANDEY TIWARI DUBEY JOSHI BHATT BOSE GHOSH DUTTA BANERJEE PILLAI MENON NAIDU RAJ KAUR GILL DEVI SAXENA AGARWAL AGRAWAL GOYAL BANSAL MITTAL CHOPRA KAPOOR MALHOTRA ARORA SETHI BHATIA'.split(
    ' '
  )
)

const ROMAN = /^X{0,3}(?:IX|IV|V?I{0,3})$/

const UNIT_BASE =
  'Hz|Pa|eV|Wh|VAR?|Ah|bps|Bq|Gy|Sv|Wb|mol|bar|[WVAJNBbFHCKTSLmgsΩ]'
const UNIT = new RegExp(`^[fpnumkMGTPEYZµ]?(?:${UNIT_BASE})$`)
/** Units that can be nothing else, also without a number before them */
const SURE_UNIT =
  /^(?:[kMGT]Hz|[kMGT]Pa|[kMGT]eV|[kMGT]Wh|[kMG]VA|mAh|[kKMGT]i?B|[kMG]bps|[kMG]Bq|dB[mAiVc]?|RPM)$/

const ELEMENTS = new Set(
  'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Th U Pu'.split(
    ' '
  )
)
/** Formulas in capitals only, which could also be abbreviations */
const SURE_FORMULAS = new Set(
  'KOH HF KI HCN KCN KF BN CO NO OH HNO NH CN HI HCO CHO CNO SCN'.split(' ')
)
const NO_FORMULA = /^(?:P2P|B2B|B2C|C2C|I2C|H1N1|H5N1|V2V|V2I|O2O|S2S|N2N|K2K)$/

export function isFormulaOfChemistry(word: string) {
  if (NO_FORMULA.test(word)) return false
  if (SURE_FORMULAS.has(word)) return true
  // NOx and SOx, and "Fe2O3" as it is typed without subscripts
  const text = word.replace(/x$/, '')
  const parts = text.match(/[A-Z][a-z]?\d*/g)
  if (!parts || parts.join('') !== text) return false
  if (!parts.every(part => ELEMENTS.has(part.replace(/\d+/, '')))) return false
  return /\d|[a-z]/.test(word)
}

export const isRomanNumber = (word: string) => ROMAN.test(word)

/** "5 MW", "20 GPa"; `before` is the text in front of the word */
export const isUnit = (word: string, before: string) =>
  SURE_UNIT.test(word) ||
  (UNIT.test(word) && /(?:\d|\d\s?[-–]\s?\d*)\s*$/.test(before))

export const isKnown = (word: string) => KNOWN.has(word)

const capitals = (word: string) => word.replace(/[^A-Z]/g, '').length
const letters = (word: string) => word.replace(/[^A-Za-z]/g, '').length

/** MRI, mRNA and PhD look like abbreviations; GitHub and McRae do not */
export function looksShort(word: string) {
  const plain = word.replace(/\\?&/g, '')
  const own = letters(plain)
  if (own < 2) return false
  if (capitals(plain) === own) return own <= 6
  if (/^[a-z]{1,2}[A-Z]{2,5}\d*$/.test(plain)) return true
  return own <= 5 && capitals(plain) / own >= 0.6
}

/**
 * Names and headings in capitals, and words that are only loud. `words` are
 * the words of the document as they are written elsewhere.
 */
export function isLoudWord(
  word: string,
  before: string,
  after: string,
  isNameElsewhere: (word: string) => boolean
) {
  if (NO_ABBREVIATION.has(word) || SURNAMES.has(word)) return true
  if (!/^[A-Z]{2,}$/.test(word)) return false
  // A. RAO and RAO, A.
  if (word.length > 2) {
    if (/(?<![A-Za-z.])[A-Z]\.[\s~]*$/.test(before)) return true
    if (/^,\s*[A-Z]\.(?:\s|,|$)/.test(after)) return true
    if (isNameElsewhere(word)) return true
  }
  // RESULTS AND DISCUSSION
  const left = /((?:\b[A-Z]{2,}\b[\s-]+)*)$/.exec(before)![1]
  const right = /^((?:[\s-]+[A-Z]{2,}\b)*)/.exec(after)![1]
  const run = `${left} ${right}`.match(/[A-Z]{2,}/g) ?? []
  return (
    run.length >= 2 ||
    run.some(other => other.length >= 7 || NO_ABBREVIATION.has(other))
  )
}
