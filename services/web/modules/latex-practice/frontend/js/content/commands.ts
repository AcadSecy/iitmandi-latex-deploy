/**
 * The commands that the hints show: how to write each one, an example, and one
 * line about it. The example is never one of the formulas to write.
 */
export type CommandHelp = {
  usage: string
  example: string
  note: string
}

export const COMMANDS = {
  sup: {
    usage: 'x^2',
    example: 'x^2',
    note: 'The caret ^ lifts the next character. Use braces for more than one.',
  },
  sub: {
    usage: 'x_1',
    example: 'x_1',
    note: 'The underscore _ lowers the next character. Use braces for more than one.',
  },
  group: {
    usage: 'x^{10}',
    example: 'x^{10}',
    note: 'Braces make one unit of what is inside. Without them only the first character moves.',
  },
  subsup: {
    usage: 'x_1^2',
    example: 'x_i^2',
    note: 'An index and a power can go on the same letter, in any order.',
  },
  frac: {
    usage: '\\frac{top}{bottom}',
    example: '\\frac{x}{y}',
    note: '\\frac takes two parts in braces, first the top and then the bottom.',
  },
  sqrt: {
    usage: '\\sqrt{x}',
    example: '\\sqrt{2}',
    note: '\\sqrt draws the root over everything in its braces.',
  },
  root: {
    usage: '\\sqrt[n]{x}',
    example: '\\sqrt[4]{x}',
    note: 'The number in square brackets says which root it is.',
  },
  pm: {
    usage: '\\pm',
    example: '3 \\pm 1',
    note: '\\pm is plus or minus. With \\mp the minus comes first.',
  },
  pi: {
    usage: '\\pi',
    example: '\\pi',
    note: 'A Greek letter is a backslash and its name.',
  },
  greek: {
    usage: '\\alpha \\beta \\theta \\lambda',
    example: '\\alpha \\beta \\theta \\lambda',
    note: 'Small Greek letters have their names in small letters.',
  },
  rho: {
    usage: '\\rho',
    example: '\\rho \\sigma \\tau',
    note: '\\rho looks like a p, but it is the Greek r.',
  },
  omega: {
    usage: '\\omega',
    example: '\\omega_0',
    note: '\\omega is the small letter. \\Omega is the large one.',
  },
  Delta: {
    usage: '\\Delta \\Gamma \\Omega',
    example: '\\Delta \\Gamma \\Omega',
    note: 'A capital first letter gives the capital Greek letter.',
  },
  Gamma: {
    usage: '\\Gamma',
    example: '\\Gamma \\Sigma \\Omega',
    note: 'A capital first letter gives the capital Greek letter.',
  },
  varphi: {
    usage: '\\varphi',
    example: '\\phi \\varphi',
    note: 'Some Greek letters have a second shape that starts with var.',
  },
  varepsilon: {
    usage: '\\varepsilon',
    example: '\\epsilon \\varepsilon',
    note: '\\varepsilon is the rounder shape of \\epsilon.',
  },
  sin: {
    usage: '\\sin x',
    example: '\\tan x',
    note: 'Function names have their own commands, so they stand upright and not like s times i times n.',
  },
  mu: {
    usage: '\\mu',
    example: '\\mu \\nu',
    note: '\\mu is the Greek m, for friction, means and permeability.',
  },
  sum: {
    usage: '\\sum_{k=1}^{n}',
    example: '\\sum_{i=0}^{9} b_i',
    note: 'The limits of \\sum are an index and a power. In display math they go below and above.',
  },
  infty: {
    usage: '\\infty',
    example: '-\\infty',
    note: '\\infty is the sign for infinity.',
  },
  prod: {
    usage: '\\prod_{k=1}^{n}',
    example: '\\prod_{i=1}^{3} b_i',
    note: '\\prod is the large product sign. It takes limits like \\sum.',
  },
  int: {
    usage: '\\int_a^b f(x) \\, dx',
    example: '\\int_2^5 t \\, dt',
    note: '\\int takes its limits as an index and a power. The small space \\, before dx looks nicer.',
  },
  iint: {
    usage: '\\iint_D',
    example: '\\iint_R g \\, dA',
    note: '\\iint sets two integral signs close together.',
  },
  iiint: {
    usage: '\\iiint_V',
    example: '\\iiint_B g \\, dV',
    note: '\\iiint sets three integral signs close together.',
  },
  oint: {
    usage: '\\oint_C',
    example: '\\oint_K g \\, ds',
    note: '\\oint is the integral around a closed path.',
  },
  lim: {
    usage: '\\lim_{x \\to a}',
    example: '\\lim_{t \\to 5} g(t)',
    note: '\\lim puts its index below the word in display math.',
  },
  to: {
    usage: '\\to',
    example: 'x \\to y',
    note: '\\to is a short name of \\rightarrow.',
  },
  ln: {
    usage: '\\ln x',
    example: '\\ln 5',
    note: '\\ln, \\log and \\exp stand upright like \\sin.',
  },
  left: {
    usage: '\\left( ... \\right)',
    example: '\\left(\\frac{x}{y}\\right)',
    note: '\\left and \\right make the brackets as tall as what is between them.',
  },
  floor: {
    usage: '\\lfloor x \\rfloor',
    example: '\\lfloor t \\rfloor',
    note: '\\lfloor and \\rfloor are the brackets for rounding down.',
  },
  ceil: {
    usage: '\\lceil x \\rceil',
    example: '\\lceil t \\rceil',
    note: '\\lceil and \\rceil are the brackets for rounding up.',
  },
  bars: {
    usage: '|x|',
    example: '|t|',
    note: 'The bar key is enough for an absolute value. \\lvert and \\rvert work too.',
  },
  evalbar: {
    usage: '\\left. ... \\right|_{x=0}',
    example: '\\left. \\frac{t}{2} \\right|_{t=1}',
    note: 'Every \\right needs a \\left. The dot stands for a bracket that is not drawn.',
  },
  norm: {
    usage: '\\|x\\|',
    example: '\\|t\\|',
    note: 'A backslash and a bar make the double bar of a norm.',
  },
  le: {
    usage: '\\le \\ge',
    example: '2 \\le 3',
    note: '\\le is less or equal and \\ge is greater or equal. \\leq and \\geq are the same.',
  },
  langle: {
    usage: '\\langle x, y \\rangle',
    example: '\\langle s, t \\rangle',
    note: 'Angle brackets are \\langle and \\rangle, not the signs < and >.',
  },
  braces: {
    usage: '\\{ \\}',
    example: '\\{ s, t \\}',
    note: 'Braces have a meaning in LaTeX, so a brace to print needs a backslash.',
  },
  prime: {
    usage: "f'(x)",
    example: "g'(t)",
    note: 'The apostrophe is enough for a derivative. Two of them give the second one.',
  },
  cdot: {
    usage: '\\cdot',
    example: '3 \\cdot 4',
    note: '\\cdot is the dot in the middle, for products.',
  },
  partial: {
    usage: '\\partial',
    example: '\\frac{\\partial g}{\\partial t}',
    note: '\\partial is the round d of partial derivatives.',
  },
  nabla: {
    usage: '\\nabla',
    example: '\\nabla g',
    note: '\\nabla is the triangle of gradient, divergence and curl.',
  },
  mathbf: {
    usage: '\\mathbf{v}',
    example: '\\mathbf{A} \\mathbf{w}',
    note: '\\mathbf makes upright bold letters, often used for vectors.',
  },
  pmatrix: {
    usage: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    example: '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
    note: 'In a matrix & goes to the next column and \\\\ to the next row. The p is for round brackets.',
  },
  vmatrix: {
    usage: '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}',
    example: '\\begin{vmatrix} 1 & 2 \\\\ 3 & 4 \\end{vmatrix}',
    note: 'vmatrix has straight bars on both sides, for determinants.',
  },
  bmatrix: {
    usage: '\\begin{bmatrix} a \\\\ b \\end{bmatrix}',
    example: '\\begin{bmatrix} 1 \\\\ 2 \\end{bmatrix}',
    note: 'bmatrix has square brackets, pmatrix has round ones.',
  },
  dots: {
    usage: '\\cdots \\vdots \\ddots',
    example: '\\cdots \\quad \\vdots \\quad \\ddots',
    note: '\\cdots goes across, \\vdots down and \\ddots along the diagonal.',
  },
  det: {
    usage: '\\det(A)',
    example: '\\det(B)',
    note: '\\det is upright like the other function names.',
  },
  operatorname: {
    usage: '\\operatorname{name}',
    example: '\\operatorname{trace} B',
    note: '\\operatorname sets the name of a function that has no command of its own.',
  },
  cases: {
    usage: '\\begin{cases} a & x > 0 \\\\ b & x < 0 \\end{cases}',
    example: '\\begin{cases} 5 & t > 1 \\\\ 7 & t < 1 \\end{cases}',
    note: 'cases draws the large brace. The value and its condition have & between them.',
  },
  aligned: {
    usage: '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}',
    example: '\\begin{aligned} s &= 1 \\\\ s + t &= 2 \\end{aligned}',
    note: 'The & before each equals sign puts the equals signs under each other.',
  },
  text: {
    usage: '\\text{if }',
    example: 't \\text{ or } s',
    note: '\\text sets ordinary words. Spaces inside its braces are kept.',
  },
  ne: {
    usage: '\\ne',
    example: 's \\ne t',
    note: '\\ne is the equals sign with a stroke. \\neq is the same.',
  },
  substack: {
    usage: '\\sum_{\\substack{a \\\\ b}}',
    example: '\\sum_{\\substack{s < 5 \\\\ t < 5}}',
    note: '\\substack sets several short lines below a sum.',
  },
  underbrace: {
    usage: '\\underbrace{x}_{n}',
    example: '\\underbrace{s + t}_{5}',
    note: '\\underbrace draws a brace below. Its index is the label.',
  },
  cup: {
    usage: '\\cup \\cap',
    example: 'S \\cup T \\cap U',
    note: '\\cup is the union, open at the top like a cup. \\cap is the intersection.',
  },
  overline: {
    usage: '\\overline{x}',
    example: '\\overline{ST}',
    note: '\\overline draws a line over everything in its braces.',
  },
  mathbb: {
    usage: '\\mathbb{R}',
    example: '\\mathbb{P}',
    note: '\\mathbb makes the double letters of number sets. It needs the package amssymb.',
  },
  subset: {
    usage: '\\subset',
    example: 'S \\subset T',
    note: '\\subset is a part of a set. \\subseteq has a line below.',
  },
  in: {
    usage: '\\in',
    example: 't \\in T',
    note: '\\in is the sign for an element of a set. \\notin has a stroke.',
  },
  mid: {
    usage: '\\mid',
    example: 's \\mid t',
    note: '\\mid is the bar with some room on both sides, read as such that or given.',
  },
  setminus: {
    usage: '\\setminus',
    example: 'S \\setminus T',
    note: '\\setminus takes the second set away from the first.',
  },
  land: {
    usage: '\\neg \\land \\lor',
    example: '\\neg s \\land t \\lor u',
    note: '\\neg is not, \\land is and, \\lor is or.',
  },
  equiv: {
    usage: '\\equiv',
    example: 's \\equiv t',
    note: '\\equiv is the sign with three lines, for equal in meaning or congruent.',
  },
  Rightarrow: {
    usage: '\\Rightarrow \\Leftrightarrow',
    example: 's \\Rightarrow t',
    note: 'A capital letter makes the arrow double. \\Leftrightarrow points both ways.',
  },
  forall: {
    usage: '\\forall \\exists',
    example: '\\forall t \\, \\exists s',
    note: '\\forall is for all and \\exists is there exists.',
  },
  oplus: {
    usage: '\\oplus',
    example: 's \\oplus t',
    note: '\\oplus is the plus in a circle. \\otimes is the cross in a circle.',
  },
  binom: {
    usage: '\\binom{n}{k}',
    example: '\\binom{5}{2}',
    note: '\\binom takes the upper and the lower number, like \\frac without the line.',
  },
  bar: {
    usage: '\\bar{x}',
    example: '\\bar{y}',
    note: '\\bar puts a short line over one letter. For more letters use \\overline.',
  },
  sigma: {
    usage: '\\sigma',
    example: '\\sigma_1',
    note: '\\sigma is the small letter. \\Sigma is the capital one, and \\sum is the sign for sums.',
  },
  sim: {
    usage: '\\sim',
    example: 'Y \\sim Z',
    note: '\\sim is the wave of has the distribution or is similar to.',
  },
  mathcal: {
    usage: '\\mathcal{N}',
    example: '\\mathcal{LHF}',
    note: '\\mathcal makes curly capital letters.',
  },
  tau: {
    usage: '\\tau',
    example: '\\tau',
    note: '\\tau is the Greek t.',
  },
  ast: {
    usage: '*',
    example: 's * t',
    note: 'In math the star key already gives the star in the middle of the line.',
  },
  max: {
    usage: '\\max',
    example: 't_{\\max}',
    note: '\\max and \\min are upright, also in an index.',
  },
  log: {
    usage: '\\log_2 n',
    example: '\\log_5 t',
    note: 'The base of \\log is an index.',
  },
  Theta: {
    usage: '\\Theta',
    example: '\\Theta(1)',
    note: '\\Theta with a capital T is the large letter.',
  },
  gcd: {
    usage: '\\gcd(a, b)',
    example: '\\gcd(12, 8)',
    note: '\\gcd is upright like \\sin and \\log.',
  },
  bmod: {
    usage: '\\bmod',
    example: '7 \\bmod 5',
    note: '\\bmod is the operation between two numbers. \\pmod is for the end of a congruence.',
  },
  pmod: {
    usage: '\\pmod{n}',
    example: '7 \\equiv 2 \\pmod{5}',
    note: '\\pmod writes the word mod with its brackets and the room before them.',
  },
  vec: {
    usage: '\\vec{v}',
    example: '\\vec{w}',
    note: '\\vec puts a small arrow over one letter.',
  },
  ddot: {
    usage: '\\ddot{x}',
    example: '\\dot{y} \\ddot{y}',
    note: '\\dot is one derivative by time and \\ddot is two.',
  },
  times: {
    usage: '\\times',
    example: '3 \\times 4',
    note: '\\times is the cross, for vectors and for plain numbers.',
  },
  approx: {
    usage: '\\approx',
    example: 't \\approx 3',
    note: '\\approx is about equal, with two waves.',
  },
  deltaSmall: {
    usage: '\\delta',
    example: '\\delta t',
    note: '\\delta is the small letter. \\Delta is the triangle.',
  },
  eta: {
    usage: '\\eta',
    example: '\\eta',
    note: '\\eta looks like an n with a tail.',
  },
  leftSub: {
    usage: '\\left( ... \\right)_V',
    example: '\\left(\\frac{x}{y}\\right)_z',
    note: 'An index after \\right) belongs to the whole bracket.',
  },
  epsilonZero: {
    usage: '\\varepsilon_0',
    example: '\\varepsilon_r',
    note: '\\varepsilon_0 is the usual sign for the permittivity of free space.',
  },
  hbar: {
    usage: '\\hbar',
    example: '\\hbar',
    note: '\\hbar is one letter: h with a stroke, for h divided by two pi.',
  },
  hat: {
    usage: '\\hat{H}',
    example: '\\hat{K}',
    note: '\\hat marks an operator, a unit vector or an estimate.',
  },
  psi: {
    usage: '\\psi \\Psi',
    example: '\\psi \\Psi',
    note: '\\psi is the small letter and \\Psi the large one, both used for wave functions.',
  },
  nu: {
    usage: '\\nu',
    example: '\\nu',
    note: '\\nu is the Greek n. It looks like a v, but it is not the same.',
  },
  ce: {
    usage: '\\ce{H2SO4}',
    example: '\\ce{H2SO4}',
    note: '\\ce sets chemistry as you type it. It needs the package mhchem.',
  },
  ceCharge: {
    usage: '\\ce{Cr2O7^2-}',
    example: '\\ce{Cr2O7^2-}',
    note: 'In \\ce a caret starts the charge.',
  },
  ceArrow: {
    usage: '\\ce{A + B -> C}',
    example: '\\ce{Zn + 2HCl -> ZnCl2 + H2}',
    note: 'In \\ce the arrow is -> and a number before a formula stands in front of it.',
  },
  ceBalance: {
    usage: '\\ce{A <=> B}',
    example: '\\ce{H2 + I2 <=> 2HI}',
    note: 'In \\ce the arrows of a balance are <=>.',
  },
  ceDown: {
    usage: '\\ce{A v}',
    example: '\\ce{BaSO4 v}',
    note: 'In \\ce a single v is the arrow down for a solid that falls out, and ^ is the arrow up for a gas.',
  },
  ceIsotope: {
    usage: '\\ce{^{235}_{92}U}',
    example: '\\ce{^{235}_{92}U}',
    note: 'In \\ce the mass and the atomic number go before the element.',
  },
  mathrm: {
    usage: '\\mathrm{pH}',
    example: '\\mathrm{kg}',
    note: '\\mathrm makes upright letters, for units and short names.',
  },
  circ: {
    usage: '^\\circ',
    example: '30^\\circ',
    note: '\\circ as a power is the small ring of degrees and standard states.',
  },
} satisfies Record<string, CommandHelp>

export type CommandName = keyof typeof COMMANDS
