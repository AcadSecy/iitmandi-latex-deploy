// Each of these was tried with pdfLaTeX (TeX Live 2026)

/** Two packages that give an error together */
export const CLASHES: [string, string, string][] = [
  [
    'cite',
    'biblatex',
    'Both handle the sources, and LaTeX stops with an error. Keep only one of them.',
  ],
  [
    'natbib',
    'biblatex',
    'Both handle the sources, and LaTeX stops with an error. biblatex knows the commands of natbib with the option natbib=true.',
  ],
  [
    'algorithm',
    'algorithm2e',
    'Both make an environment with the name algorithm. Keep only one of them.',
  ],
  [
    'algorithmic',
    'algpseudocode',
    'Both make an environment with the name algorithmic. Keep only one of them.',
  ],
  [
    'amsthm',
    'ntheorem',
    'Both make theorems in their own way, and this gives errors. Keep only one of them.',
  ],
  [
    'units',
    'siunitx',
    'Both make the command \\unit, and siunitx stops with an error. Keep siunitx.',
  ],
  [
    'physics',
    'siunitx',
    'Both make the command \\qty, so one of the two meanings is lost.',
  ],
]

/** Two packages that do the same job */
export const SAME_JOB: [string, string][] = [
  ['subfigure', 'subcaption'],
  ['subfig', 'subcaption'],
  ['subfigure', 'subfig'],
  ['cite', 'natbib'],
  ['enumerate', 'enumitem'],
  ['color', 'xcolor'],
  ['graphics', 'graphicx'],
  ['times', 'mathptmx'],
  ['times', 'newtxtext'],
  ['mathptmx', 'newtxtext'],
  ['mathptmx', 'mathpazo'],
  ['palatino', 'mathpazo'],
  ['fullpage', 'geometry'],
  ['a4wide', 'geometry'],
  ['lscape', 'pdflscape'],
  ['babel', 'polyglossia'],
  ['epsfig', 'graphicx'],
  ['acronym', 'glossaries'],
  ['framed', 'mdframed'],
  ['makeidx', 'imakeidx'],
]

/** The first has to be loaded before the second */
export const ORDER: [string, string, string][] = [
  [
    'hyperref',
    'cleveref',
    'LaTeX stops with an error when cleveref comes first.',
  ],
  [
    'amsmath',
    'cleveref',
    'LaTeX stops with an error when cleveref comes first.',
  ],
  [
    'varioref',
    'cleveref',
    'LaTeX stops with an error when cleveref comes first.',
  ],
  [
    'enumerate',
    'enumitem',
    'In the other order lists with options give errors. enumerate is not needed beside enumitem.',
  ],
  [
    'amssymb',
    'newtxmath',
    'In the other order LaTeX says that \\Bbbk is already defined.',
  ],
  ['hyperref', 'glossaries', 'Otherwise the words of the list are no links.'],
]

/** What works with hyperref in front of it */
export const AFTER_HYPERREF = new Set([
  'cleveref',
  'bookmark',
  'glossaries',
  'algorithm',
  'nameref',
  'url',
  'hyperxmp',
  'hypcap',
  'geometry',
])

/** A document class that does not go with a package */
export const CLASS_CLASHES: [RegExp, string, string][] = [
  [
    /^beamer$/,
    'enumitem',
    'It breaks the lists of beamer, and LaTeX stops with an error. Beamer has its own settings for lists.',
  ],
  [
    /^scr/,
    'titlesec',
    'It gives errors with this class, which has its own commands for headings, such as \\addtokomafont.',
  ],
]

/** Packages that take other options when they are loaded again */
export const TAKES_LATE_OPTIONS = new Set([
  'bookmark',
  'caption',
  'fontenc',
  'siunitx',
  'subcaption',
  'xcolor',
])

/** What a document class loads by itself */
export const CLASS_LOADS: [RegExp, string[]][] = [
  [
    /^beamer$/,
    ['amsmath', 'amssymb', 'amsthm', 'graphicx', 'hyperref', 'xcolor'],
  ],
]

/** What a package loads by itself */
export const PACKAGE_LOADS: Record<string, string[]> = {
  amssymb: ['amsfonts'],
  mathtools: ['amsmath'],
  hyperref: ['url', 'nameref'],
}
