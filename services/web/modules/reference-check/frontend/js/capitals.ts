// Which capitals of a title BibTeX makes small, and the title with braces
// around them: "DNA in the Himalaya" is printed as "Dna in the himalaya".

const NAMES = `
Africa African Agra Ahmedabad Alaska Alps Alpine America American Andes Andhra
Antarctica Antarctic Arabia Arabian Arctic Argentina Arunachal Asia Asian Assam
Assamese Atlantic Australia Australian Austria Austrian Bangalore Bengaluru
Bangladesh Beas Beijing Belgium Bengal Bengali Berlin Bhutan Bihar Bombay Brahmaputra
Brazil Brazilian Britain British California Canada Canadian Caribbean Chandigarh
Chenab Chennai Chhattisgarh Chile China Chinese Dehradun Delhi Denmark Deccan Dutch
Egypt Egyptian England English Ethiopia Europe European Finland Finnish France French
Ganga Ganges Garhwal German Germany Ghats Goa Greece Greek Gujarat Gujarati Haryana
Himachal Himalaya Himalayan Himalayas Hindi Hindu Hindukush Hong Hungary Hyderabad Iceland
India Indian Indonesia Indonesian Indus Iran Iranian Ireland Irish Islam Islamic
Israel Italian Italy Jaipur Jammu Japan Japanese Jharkhand Kamand Kangra Karakoram
Karnataka Kashmir Kedarnath Kenya Kerala Kolkata Kong Korea Korean Kullu Kumaon Kyoto
Ladakh Lahaul Lanka Leh London Lucknow Madras Maharashtra Malaysia Manali Mandi
Manipur Marathi Mediterranean Meghalaya Mekong Mexican Mexico Mizoram Mumbai Mysore
Nagaland Nepal Nepali Netherlands Nigeria Nigerian Nile Nordic Norway Norwegian Odisha
Oxford Pacific Pakistan Pakistani Paris Parvati Persian Peru Philippines Poland
Polish Portugal Portuguese Pradesh Pune Punjab Punjabi Rajasthan Ravi Roman Russia
Russian Sahara Sanskrit Satluj Saudi Scotland Scottish Shimla Siberia Sikkim
Singapore Spain Spanish Spiti Sutlej Sweden Swedish Swiss Switzerland Sydney
Taiwan Tamil Telangana Telugu Thailand Tibet Tibetan Tokyo Tripura Turkey Turkish
Uttar Uttarakhand Varanasi Vietnam Vietnamese Yamuna
Abelian Archimedes Archimedean Arrhenius Avogadro Banach Bayes Bayesian Bernoulli Bessel
Bohr Boltzmann Boole Boolean Bose Brownian Burgers Carnot Cartesian Cauchy Chebyshev
Christoffel Coulomb Curie Darcy Darwin Darwinian Debye Dijkstra Dirac Dirichlet Doppler
Einstein Euclid Euclidean Euler Eulerian Faraday Fermat Fermi Feynman Fibonacci
Fisher Fourier Galerkin Galileo Galois Gamow Gauss Gaussian Gibbs Gödel Hadamard Hall
Hamilton Hamiltonian Hawking Heisenberg Helmholtz Hermite Hermitian Hilbert
Hooke Hopf Hubble Huffman Huygens Ising Jacobi Jacobian Josephson Joule Kalman Kepler
Kirchhoff Kronecker Lagrange Lagrangian Langevin Langmuir Laplace Laplacian Lebesgue
Legendre Leibniz Levy Lie Lipschitz Lorentz Lorentzian Lorenz Lyapunov Mach Majorana Maxwell
Mendel Mendelian Michaelis Minkowski Mohr Navier Nash Neumann Newton Newtonian Noether
Nyquist Ohm Onsager Pareto Pascal Pauli Peltier Penrose Planck Poincaré
Poisson Prandtl Pythagoras Pythagorean Raman Ramanujan Rayleigh Reynolds Riccati Riemann
Riemannian Runge Rutherford Saha Schottky Schrödinger Seebeck Shannon Sobolev Stokes
Taylor Tesla Turing Venn Volterra Voronoi Weber Weierstrass Weyl Wiener Wigner Zeeman
Alzheimer Parkinson Covid Ebola Zika
Amazon Android Apache Arduino Bluetooth Bollywood Docker Facebook Fortran Gandhi Git Google
Hadoop Haskell Instagram Java JavaScript Kubernetes Linux Lua Maple Mathematica Matlab
MATLAB Microsoft Netflix Python PyTorch Raspberry Simulink Spark TensorFlow Twitter Ubuntu
Unix Wikipedia Windows YouTube LiDAR InSAR IoT
Aadhaar Ayurveda Ayurvedic Buddhist Buddhism Christian Hinduism Jain Muslim Sikh Vedic
`
  .trim()
  .split(/\s+/)

const ACRONYMS = `
2D 3D 4G 5G 6G AC AI AIDS ANN API AR ATP BERT BJT CAD CCD CERN CFD CMOS CNN CNT CO2
COVID CPU CT CUDA DC DEM DFT DNA DNN DSP ECG EEG EMI FEA FEM FET FFT FPGA GAN GDP GIS GNSS GPS
GPT GPU GSM H2O HCI HDL HIV HMM HPLC HTML HTTP HVAC HVDC IC ICT IEEE IIT IP IR ISRO IT LCD LED
LLM LSTM LTE MCMC MEMS MIMO ML MOSFET MPI MRI NASA NDVI NGO NLP NMR NP OFDM OS PCA PCB PCR
PDE PID PWM QCD QED QoS RAM RF RFID RL RNA RNN ROS SAR SARS SEM SLAM SOC SQL STEM SVD SVM TCP
TEM UAV UHF UI UK UN US USA UV VLSI VR WHO WSN XAI XML XRD ZnO TiO2
`
  .trim()
  .split(/\s+/)

const PROPER = new Map(
  [...NAMES, ...ACRONYMS].map(name => [name.toLowerCase(), name])
)

// Words that are small even in a Title With Capitals
const SMALL =
  /^(?:about|above|across|after|against|along|among|around|based|because|before|behind|below|beneath|beside|between|beyond|during|from|have|into|like|near|onto|over|since|than|that|their|then|these|this|those|through|throughout|toward|towards|under|until|upon|using|versus|what|when|where|which|while|with|within|without|your)$/

type Piece = { text: string; isPlain: boolean }

/** Plain text, and what BibTeX leaves alone: groups, and our formulas */
function piecesOf(title: string) {
  const pieces: Piece[] = []
  let plain = ''
  const push = (text: string) => {
    if (plain) pieces.push({ text: plain, isPlain: true })
    plain = ''
    pieces.push({ text, isPlain: false })
  }
  for (let i = 0; i < title.length; i++) {
    const char = title[i]
    if (char === '\\') {
      const command = /^\\(?:[a-zA-Z]+|[\s\S]?)/.exec(title.slice(i))![0]
      push(command)
      i += command.length - 1
    } else if (char === '{') {
      let depth = 0
      let end = i
      for (; end < title.length; end++) {
        if (title[end] === '{') depth++
        else if (title[end] === '}' && --depth === 0) break
      }
      push(title.slice(i, end + 1))
      i = end
    } else if (char === '$') {
      const end = title.indexOf('$', i + 1)
      if (end < 0) plain += char
      else {
        push(title.slice(i, end + 1))
        i = end
      }
    } else plain += char
  }
  if (plain) pieces.push({ text: plain, isPlain: true })
  return pieces
}

const WORD = /[\p{L}\p{N}]+/gu
const isCapital = (char: string) => char !== char.toLowerCase()

/** DNA, LiDAR, pH, H2O, the X of X-ray: never just the start of a sentence */
function isMarked(word: string) {
  const capitals = [...word].filter(isCapital).length
  return (
    capitals > 1 ||
    (capitals === 1 &&
      (/\p{N}/u.test(word) ||
        !isCapital(word[0]) ||
        (word.length === 1 && word !== 'A')))
  )
}

const isFormula = (text: string) =>
  text[0] === '$' && /(?<!\\[a-zA-Z]*)[A-Z]/.test(text)

export type Capitals = {
  /** the words that lose their capitals */
  words: string[]
  /** the title as it has to be typed */
  title: string
}

/** Null when every capital that matters is safe */
export function lostCapitals(title: string): Capitals | null {
  const pieces = piecesOf(title)
  const all = pieces
    .filter(({ isPlain }) => isPlain)
    .flatMap(({ text }) => text.match(WORD) ?? [])
  // "Slope failures in Kullu" has small words, "Slope Failures in Kullu" none
  const isSentence = all
    .slice(1)
    .some(
      word =>
        word.length > 3 &&
        word === word.toLowerCase() &&
        !SMALL.test(word) &&
        !/\p{N}/u.test(word)
    )
  const words: string[] = []
  let isStart = true
  const fixed = pieces
    .map(({ text, isPlain }) => {
      if (!isPlain) {
        if (/^\\/.test(text)) return text
        isStart = false
        if (!isFormula(text)) return text
        words.push(text)
        return `{${text}}`
      }
      return text.replace(WORD, (word, at: number) => {
        // BibTeX keeps the first letter of the title and the one after ": "
        const keepsFirst = isStart || /:\s+$/.test(text.slice(0, at))
        // what follows a mark such as : or . starts a sentence of its own
        const isFirst =
          keepsFirst || /[.?!:–—]["'“‘\s]*$/.test(text.slice(0, at))
        isStart = false
        if (![...word.slice(keepsFirst ? 1 : 0)].some(isCapital)) return word
        const isName =
          PROPER.get(word.toLowerCase()) === word ||
          (isSentence && !isFirst && word.length > 1)
        if (!isMarked(word) && !isName) return word
        words.push(word)
        return `{${word}}`
      })
    })
    .join('')
  return words.length > 0 ? { words: [...new Set(words)], title: fixed } : null
}

/**
 * Without the braces that only keep capitals. Those of a command or a formula,
 * as in \emph{...} and {\ss}, stay.
 */
const withoutBraces = (title: string, depth = 0): string =>
  depth > 40
    ? title
    : piecesOf(title)
        .map(({ text }, i, all) => {
          if (text[0] !== '{' || /\\/.test(text)) return text
          const before = all[i - 1]
          // \textcolor{red}{...} has two arguments
          const isArgument =
            before &&
            !before.isPlain &&
            (/^\\/.test(before.text) || /^\{/.test(before.text))
          return isArgument ? text : withoutBraces(text.slice(1, -1), depth + 1)
        })
        .join('')

/** The title that somebody typed IN CAPITALS, in small letters; or null */
export function calmedTitle(title: string): string | null {
  let bare = title.trim()
  while (/^\{[^{}]*\}$/.test(bare)) bare = bare.slice(1, -1).trim()
  const letters = bare.replace(/\\[a-zA-Z]+/g, '').match(/\p{L}/gu) ?? []
  const capitals = letters.filter(isCapital).length
  const words = bare.match(/\p{L}{3,}/gu) ?? []
  if (words.length < 3 || letters.length < 14) return null
  if (capitals < letters.length * 0.85) return null
  let isStart = true
  return withoutBraces(bare).replace(
    /\\[a-zA-Z]+|\$(?:\\[^]|[^$\\])*\$|[\p{L}\p{N}]+/gu,
    (word, at: number, whole: string) => {
      if (/^[\\$]/.test(word)) return word
      const isFirst = isStart || /:\s+$/.test(whole.slice(0, at))
      isStart = false
      const proper = PROPER.get(word.toLowerCase())
      // "IT" and "US" are more often just words
      if (proper && !/^(?:it|us|or|who|un|as|an|lie|hall|ravi)$/i.test(word)) {
        return isFirst && !isMarked(proper) ? proper : `{${proper}}`
      }
      if (/\p{N}/u.test(word) && /\p{L}/u.test(word)) return `{${word}}`
      const small = word.toLowerCase()
      return isFirst ? small[0].toUpperCase() + small.slice(1) : small
    }
  )
}

/** What BibTeX prints: small letters but for the first, and for groups */
export function asPrinted(title: string) {
  let isStart = true
  return piecesOf(title)
    .map(({ text, isPlain }) => {
      if (!isPlain && text[0] !== '$') {
        isStart = false
        return text
      }
      const small = text.replace(/(:\s+)?\S/gu, (char, colon) =>
        colon ? char : char.toLowerCase()
      )
      const result = isStart ? text[0] + small.slice(1) : small
      isStart = false
      return result
    })
    .join('')
}
