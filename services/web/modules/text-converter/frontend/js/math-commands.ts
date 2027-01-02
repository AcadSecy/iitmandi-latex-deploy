const words = (text: string) => new Set(text.trim().split(/\s+/))

/** Commands that LaTeX itself has in math, without an argument */
export const PLAIN = words(String.raw`
alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau
upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min Pr sec sin sinh sup tan tanh
sum prod coprod int oint bigcap bigcup bigsqcup bigvee bigwedge bigodot bigotimes bigoplus biguplus smallint
pm mp times div ast star circ bullet cdot cap cup uplus sqcap sqcup vee wedge land lor setminus wr diamond bigtriangleup bigtriangledown triangleleft
triangleright oplus ominus otimes oslash odot bigcirc dagger ddagger amalg
leq le geq ge equiv models prec succ sim perp preceq succeq simeq mid ll gg asymp parallel subset supset approx bowtie subseteq supseteq cong
neq ne smile sqsubseteq sqsupseteq doteq frown in ni owns propto vdash dashv notin
leftarrow gets rightarrow to leftrightarrow Leftarrow Rightarrow Leftrightarrow longleftarrow longrightarrow longleftrightarrow Longleftarrow
Longrightarrow Longleftrightarrow iff mapsto longmapsto hookleftarrow hookrightarrow uparrow downarrow updownarrow Uparrow Downarrow Updownarrow
nearrow searrow swarrow nwarrow leftharpoonup leftharpoondown rightharpoonup rightharpoondown rightleftharpoons
ldots cdots vdots ddots dots aleph hbar imath jmath ell wp Re Im partial infty prime emptyset nabla surd top bot angle triangle forall exists
neg lnot flat natural sharp clubsuit diamondsuit heartsuit spadesuit backslash langle rangle lceil rceil lfloor rfloor lbrace rbrace lbrack
rbrack vert Vert lgroup rgroup lmoustache rmoustache colon quad qquad displaystyle textstyle scriptstyle scriptscriptstyle S P dag ddag
pounds copyright enspace enskip thinspace negthinspace nobreak allowbreak arrowvert Arrowvert
`)

/** Commands of amsmath without an argument */
export const AMSMATH = words(String.raw`
iint iiint iiiint idotsint lvert rvert lVert rVert dotsc dotsb dotsm dotsi dotso implies impliedby And injlim projlim varlimsup varliminf
varinjlim varprojlim medspace negmedspace thickspace negthickspace
`)

/** Commands of amssymb without an argument */
export const AMSSYMB = words(String.raw`
therefore because nexists varnothing complement eth Finv Game beth gimel daleth digamma varkappa hslash mho square blacksquare blacklozenge lozenge
bigstar blacktriangle blacktriangledown vartriangle triangledown sphericalangle measuredangle checkmark circledR circledS maltese ulcorner
urcorner llcorner lrcorner yen backprime diagup diagdown leqslant geqslant eqslantless eqslantgtr lesssim gtrsim lessapprox gtrapprox approxeq lessdot
gtrdot lll ggg lessgtr gtrless lesseqgtr gtreqless doteqdot Doteq risingdotseq fallingdotseq backsim backsimeq subseteqq supseteqq Subset Supset
sqsubset sqsupset preccurlyeq succcurlyeq precsim succsim vartriangleleft trianglelefteq vartriangleright trianglerighteq vDash Vdash Vvdash
shortmid shortparallel bumpeq Bumpeq triangleq circeq eqcirc pitchfork between varpropto thicksim thickapprox leqq geqq
nless ngtr nleq ngeq nleqslant ngeqslant nsim ncong nmid nparallel nvdash nvDash nVdash nVDash ntriangleleft ntriangleright nsubseteq nsupseteq
subsetneq supsetneq subsetneqq supsetneqq lneq gneq lneqq gneqq nprec nsucc npreceq nsucceq
dashrightarrow dashleftarrow leftleftarrows rightrightarrows leftrightarrows rightleftarrows Lleftarrow Rrightarrow twoheadleftarrow
twoheadrightarrow leftarrowtail rightarrowtail looparrowleft looparrowright leftrightharpoons curvearrowleft curvearrowright circlearrowleft
circlearrowright upuparrows downdownarrows upharpoonleft upharpoonright downharpoonleft downharpoonright multimap rightsquigarrow
leftrightsquigarrow nleftarrow nrightarrow nLeftarrow nRightarrow nleftrightarrow nLeftrightarrow
dotplus smallsetminus Cap Cup barwedge veebar doublebarwedge boxminus boxtimes boxdot boxplus divideontimes ltimes rtimes leftthreetimes
rightthreetimes curlywedge curlyvee circleddash circledast circledcirc centerdot intercal restriction Bbbk
`)

/** Commands with arguments in math: how many, and the package if any */
export const WITH_ARGUMENTS: Record<string, [count: number, pkg?: string]> = {
  frac: [2],
  sqrt: [1],
  hat: [1],
  bar: [1],
  vec: [1],
  dot: [1],
  ddot: [1],
  tilde: [1],
  check: [1],
  breve: [1],
  acute: [1],
  grave: [1],
  mathring: [1],
  widehat: [1],
  widetilde: [1],
  overline: [1],
  underline: [1],
  overbrace: [1],
  underbrace: [1],
  overrightarrow: [1],
  overleftarrow: [1],
  stackrel: [2],
  mathrm: [1],
  mathbf: [1],
  mathit: [1],
  mathsf: [1],
  mathtt: [1],
  mathcal: [1],
  mathnormal: [1],
  mathop: [1],
  mathrel: [1],
  mathbin: [1],
  mathord: [1],
  mathopen: [1],
  mathclose: [1],
  mathpunct: [1],
  mathinner: [1],
  boldsymbol: [1, 'amsmath'],
  pmb: [1, 'amsmath'],
  phantom: [1],
  hphantom: [1],
  vphantom: [1],
  smash: [1],
  dfrac: [2, 'amsmath'],
  tfrac: [2, 'amsmath'],
  cfrac: [2, 'amsmath'],
  binom: [2, 'amsmath'],
  dbinom: [2, 'amsmath'],
  tbinom: [2, 'amsmath'],
  boxed: [1, 'amsmath'],
  operatorname: [1, 'amsmath'],
  'operatorname*': [1, 'amsmath'],
  overset: [2, 'amsmath'],
  underset: [2, 'amsmath'],
  xrightarrow: [1, 'amsmath'],
  xleftarrow: [1, 'amsmath'],
  substack: [1, 'amsmath'],
  dddot: [1, 'amsmath'],
  ddddot: [1, 'amsmath'],
  overleftrightarrow: [1, 'amsmath'],
  underrightarrow: [1, 'amsmath'],
  underleftarrow: [1, 'amsmath'],
  pod: [1, 'amsmath'],
  pmod: [1],
  bmod: [0],
  mod: [1, 'amsmath'],
  mathbb: [1, 'amssymb'],
  mathfrak: [1, 'amssymb'],
  mathscr: [1, 'mathrsfs'],
  bm: [1, 'bm'],
  cancel: [1, 'cancel'],
  bcancel: [1, 'cancel'],
  xcancel: [1, 'cancel'],
  cancelto: [2, 'cancel'],
  slashed: [1, 'slashed'],
  bra: [1, 'braket'],
  ket: [1, 'braket'],
  braket: [1, 'braket'],
  Bra: [1, 'braket'],
  Ket: [1, 'braket'],
  Braket: [1, 'braket'],
}

/** Commands of packages without an argument */
export const OF_PACKAGES: Record<string, string> = {
  coloneqq: 'mathtools',
  eqqcolon: 'mathtools',
  Coloneqq: 'mathtools',
  lightning: 'stmaryrd',
  llbracket: 'stmaryrd',
  rrbracket: 'stmaryrd',
}

/** Commands whose argument is text */
export const WITH_TEXT = words(
  'text textrm textbf textit textsf texttt textnormal textup textmd mbox hbox fbox textsc emph'
)

/** Commands that other programs know, or that people define for themselves */
export const INSTEAD: Record<string, string> = {
  R: '\\mathbb{R}',
  N: '\\mathbb{N}',
  Z: '\\mathbb{Z}',
  Q: '\\mathbb{Q}',
  C: '\\mathbb{C}',
  E: '\\mathbb{E}',
  reals: '\\mathbb{R}',
  Reals: '\\mathbb{R}',
  argmax: '\\operatorname*{arg\\,max}',
  argmin: '\\operatorname*{arg\\,min}',
  lt: '<',
  gt: '>',
  empty: '\\emptyset',
  infin: '\\infty',
  sub: '\\subset',
  rarr: '\\rightarrow',
  larr: '\\leftarrow',
  rArr: '\\Rightarrow',
  Rarr: '\\Rightarrow',
  harr: '\\leftrightarrow',
  plusmn: '\\pm',
  sdot: '\\cdot',
  degree: '^\\circ',
  degrees: '^\\circ',
  textdegree: '^\\circ',
  celsius: '^\\circ\\mathrm{C}',
  dd: '\\mathrm{d}',
  exist: '\\exists',
  isin: '\\in',
  alef: '\\aleph',
  ang: '\\angle',
  cdotp: '\\cdot',
  vartheta: '\\vartheta',
  textbackslash: '\\backslash',
  textasciitilde: '\\sim',
  textless: '<',
  textgreater: '>',
  ohm: '\\Omega',
  ordinarycolon: ':',
  argsup: '\\operatorname*{arg\\,sup}',
  upmu: '\\mu',
  uppi: '\\pi',
}

/** Old font commands, which hold up to the end of their group */
export const SWITCHES: Record<string, string> = {
  rm: 'mathrm',
  bf: 'mathbf',
  it: 'mathit',
  sf: 'mathsf',
  tt: 'mathtt',
  cal: 'mathcal',
}

/** Commands that are left out, since they only steer a web page or nothing */
export const DROPPED = words(
  'nonumber notag limits nolimits displaylimits mathstrut strut relax noindent bigskip medskip smallskip hfill break newline par centering protect unicode hfil null'
)

export const BIG_OPERATORS = words(
  'sum prod coprod int oint iint iiint iiiint bigcap bigcup bigsqcup bigvee bigwedge bigodot bigotimes bigoplus biguplus lim max min sup inf limsup liminf operatorname operatorname* mathop det gcd Pr'
)

/** Environments inside a formula, and whether amsmath has them */
export const MATRICES: Record<string, [string, string]> = {
  matrix: ['.', '.'],
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  Bmatrix: ['\\{', '\\}'],
  vmatrix: ['|', '|'],
  Vmatrix: ['\\|', '\\|'],
}
export const INNER: Record<string, string> = {
  aligned: 'aligned',
  alignedat: 'aligned',
  split: 'aligned',
  align: 'aligned',
  'align*': 'aligned',
  alignat: 'aligned',
  'alignat*': 'aligned',
  flalign: 'aligned',
  'flalign*': 'aligned',
  eqnarray: 'aligned',
  'eqnarray*': 'aligned',
  gather: 'gathered',
  'gather*': 'gathered',
  multline: 'gathered',
  'multline*': 'gathered',
  gathered: 'gathered',
  cases: 'cases',
  dcases: 'cases',
  rcases: 'cases',
  smallmatrix: 'smallmatrix',
  subarray: 'array',
  array: 'array',
  equation: '',
  'equation*': '',
  displaymath: '',
  math: '',
}

/** Environments that make a formula on lines of its own by themselves */
export const DISPLAYS = words(
  'equation equation* align align* alignat alignat* flalign flalign* gather gather* multline multline* eqnarray eqnarray*'
)
