type Suggestion = [string, { name: string; command: string }]

const suggest = (names: string, name: string, prefix = ''): Suggestion[] =>
  names
    .trim()
    .split(/\s+/)
    .map(item => [prefix + item, { name, command: `\\usepackage{${name}}` }])

// Commands that LaTeX itself does not have, or only as an error
const amsmathCommands = `
  allowdisplaybreaks binom boldsymbol boxed cfrac dbinom ddddot dddot
  DeclareMathOperator dfrac dotsb dotsc dotsi dotsm dotso eqref genfrac
  hdotsfor idotsint iiiint iiint iint impliedby implies injlim intertext lVert
  lvert mspace notag numberwithin operatorname overleftrightarrow overset pmb
  pod projlim rVert rvert sideset substack tag tbinom text tfrac
  underleftarrow underleftrightarrow underrightarrow underset varinjlim
  varliminf varlimsup varprojlim xleftarrow xrightarrow
`
const amssymbCommands = `
  approxeq backepsilon backprime backsim backsimeq barwedge Bbbk because beth
  between bigstar blacklozenge blacksquare blacktriangle blacktriangledown
  blacktriangleleft blacktriangleright Box boxdot boxminus boxplus boxtimes
  Bumpeq bumpeq Cap centerdot checkmark circeq circlearrowleft
  circlearrowright circledast circledcirc circleddash circledR circledS
  complement Cup curlyeqprec curlyeqsucc curlyvee curlywedge curvearrowleft
  curvearrowright daleth dashleftarrow dashrightarrow diagdown diagup Diamond
  digamma divideontimes Doteq doteqdot dotplus doublebarwedge doublecap
  doublecup downdownarrows downharpoonleft downharpoonright eqcirc eqsim
  eqslantgtr eqslantless eth fallingdotseq Finv Game geqq geqslant ggg gggtr
  gimel gnapprox gneq gneqq gnsim gtrapprox gtrdot gtreqless gtreqqless
  gtrless gtrsim gvertneqq hslash intercal Join leadsto leftarrowtail
  leftleftarrows leftrightarrows leftrightharpoons leftrightsquigarrow
  leftthreetimes leqq leqslant lessapprox lessdot lesseqgtr lesseqqgtr lessgtr
  lesssim lhd llcorner Lleftarrow lll llless lnapprox lneq lneqq lnsim
  looparrowleft looparrowright lozenge lrcorner Lsh ltimes lvertneqq maltese
  mathbb mathfrak measuredangle mho multimap ncong nexists ngeq ngeqq
  ngeqslant ngtr nLeftarrow nleftarrow nLeftrightarrow nleftrightarrow nleq
  nleqq nleqslant nless nmid nparallel nprec npreceq nRightarrow nrightarrow
  nshortmid nshortparallel nsim nsubseteq nsubseteqq nsucc nsucceq nsupseteq
  nsupseteqq ntriangleleft ntrianglelefteq ntriangleright ntrianglerighteq
  nVDash nVdash nvDash nvdash pitchfork precapprox preccurlyeq precnapprox
  precneqq precnsim precsim restriction rhd rightarrowtail rightleftarrows
  rightrightarrows rightsquigarrow rightthreetimes risingdotseq Rrightarrow
  Rsh rtimes shortmid shortparallel smallfrown smallsetminus smallsmile
  sphericalangle sqsubset sqsupset square Subset subseteqq subsetneq
  subsetneqq succapprox succcurlyeq succnapprox succneqq succnsim succsim
  Supset supseteqq supsetneq supsetneqq therefore thickapprox thicksim
  triangledown trianglelefteq triangleq trianglerighteq twoheadleftarrow
  twoheadrightarrow ulcorner unlhd unrhd upharpoonleft upharpoonright
  upuparrows urcorner varkappa varnothing varpropto varsubsetneq varsubsetneqq
  varsupsetneq varsupsetneqq vartriangle vartriangleleft vartriangleright
  Vdash vDash veebar Vvdash yen
`
const amsmathEnvironments = `
  align align* alignat alignat* aligned alignedat flalign flalign* gather
  gather* gathered multline multline* split cases subequations smallmatrix
  matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix
`

const commandSuggestions: Suggestion[] = [
  [
    '\\includegraphics',
    { name: 'graphicx', command: '\\usepackage{graphicx}' },
  ],
  ['\\toprule', { name: 'booktabs', command: '\\usepackage{booktabs}' }],
  ['\\midrule', { name: 'booktabs', command: '\\usepackage{booktabs}' }],
  ['\\bottomrule', { name: 'booktabs', command: '\\usepackage{booktabs}' }],
  ['\\cmidrule', { name: 'booktabs', command: '\\usepackage{booktabs}' }],
  ['\\multirow', { name: 'multirow', command: '\\usepackage{multirow}' }],
  ['\\justifying', { name: 'ragged2e', command: '\\usepackage{ragged2e}' }],
  ['\\citep', { name: 'natbib', command: '\\usepackage{natbib}' }],
  ['\\citet', { name: 'natbib', command: '\\usepackage{natbib}' }],
  ['\\citepalias', { name: 'natbib', command: '\\usepackage{natbib}' }],
  ['\\citetalias', { name: 'natbib', command: '\\usepackage{natbib}' }],
  ['\\url', { name: 'url', command: '\\usepackage{url}' }],
  ['\\href', { name: 'hyperref', command: '\\usepackage{hyperref}' }],
  ['\\texorpdfstring', { name: 'hyperref', command: '\\usepackage{hyperref}' }],
  ['\\phantomsection', { name: 'hyperref', command: '\\usepackage{hyperref}' }],
  ['\\arraybackslash', { name: 'array', command: '\\usepackage{array}' }],
  ['\\includesvg', { name: 'svg', command: '\\usepackage{svg}' }],
  ...suggest(amsmathCommands, 'amsmath', '\\'),
  ...suggest(amssymbCommands, 'amssymb', '\\'),
]

const environmentSuggestions: Suggestion[] = [
  ['justify', { name: 'ragged2e', command: '\\usepackage{ragged2e}' }],
  ...suggest(amsmathEnvironments, 'amsmath'),
]

const packageSuggestionsForCommands = new Map(commandSuggestions)
const packageSuggestionsForEnvironments = new Map(environmentSuggestions)

const KNOWN_CLASSES =
  'article report book letter beamer memoir scrartcl scrreprt scrbook extarticle extreport extbook standalone IEEEtran acmart llncs moderncv tikzposter amsart revtex4-2 elsarticle'.split(
    ' '
  )
const KNOWN_PACKAGES =
  'amsmath amssymb amsthm amsfonts mathtools bm graphicx graphics xcolor color geometry hyperref cleveref babel polyglossia fontspec inputenc fontenc lmodern microtype booktabs tabularx tabulary longtable multirow multicol array colortbl float caption subcaption wrapfig sidecap enumitem fancyhdr titlesec tocloft setspace parskip indentfirst lipsum url natbib biblatex cite tikz pgfplots pgf tcolorbox listings minted algorithm2e algorithmicx algpseudocode siunitx chemfig mhchem physics cancel soul ulem pdfpages appendix glossaries nomencl csquotes todonotes framed mdframed epstopdf rotating pdflscape lscape adjustbox etoolbox xparse calc ifthen verbatim fancyvrb comment textcomp eurosym tfrupee unicode-math xeCJK'.split(
    ' '
  )

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (__, j) =>
      i === 0 ? j : j === 0 ? i : 0
    )
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      let best = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        best = Math.min(best, dp[i - 2][j - 2] + 1)
      dp[i][j] = best
    }
  }
  return dp[a.length][b.length]
}

export function findClosestPackageOrClass(
  name: string,
  ext: 'sty' | 'cls'
): string | null {
  if (!name || name.length > 40) return null
  const lower = name.toLowerCase()
  let best: string | null = null
  // two letters off a short name is another word: cover is not color
  let bestDist = (name.length < 7 ? 1 : 2) + 1
  for (const candidate of ext === 'cls' ? KNOWN_CLASSES : KNOWN_PACKAGES) {
    if (candidate === name) continue
    const dist = editDistance(lower, candidate.toLowerCase())
    if (dist < bestDist) [best, bestDist] = [candidate, dist]
  }
  return best
}

export { packageSuggestionsForCommands, packageSuggestionsForEnvironments }
