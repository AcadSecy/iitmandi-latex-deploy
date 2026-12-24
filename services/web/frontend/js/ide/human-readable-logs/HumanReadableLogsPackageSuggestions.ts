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

export { packageSuggestionsForCommands, packageSuggestionsForEnvironments }
