export type LanguageId =
  | 'hindi'
  | 'marathi'
  | 'sanskrit'
  | 'tamil'
  | 'telugu'
  | 'kannada'
  | 'malayalam'
  | 'bengali'
  | 'gujarati'
  | 'punjabi'
  | 'urdu'
  | 'arabic'
  | 'french'
  | 'german'
  | 'spanish'
  | 'russian'
  | 'greek'
  | 'chinese'
  | 'japanese'

type Common = {
  id: LanguageId
  /** In the language itself */
  own: string
  /** For the browser, which picks the font by it */
  code: string
  sample: string
}

/** A script with a font of its own in the TeX image */
export type Indic = Common & {
  kind: 'indic'
  script: string
  serif: string
  sans: string
  /** The start of the names of its font commands, as in \tamilfont */
  font: string
  /** Whether polyglossia knows the language */
  polyglossia: boolean
}
export type RightToLeft = Common & {
  kind: 'rtl'
  font: string
  features: string
}
export type European = Common & {
  kind: 'european'
  /** What babel calls it, the name to write first */
  babel: string[]
  /** Fonts where the usual ones have no letters for it */
  letters?: {
    encoding: string
    script: string
    /** The names of the fonts, and their files for babel */
    serif: string
    serifFiles: string
    sans: string
    sansFiles: string
  }
  /** More options of babel that keep it from changing other packages */
  more?: string[]
}
export type EastAsian = Common & {
  kind: 'cjk'
  regular: string
  bold: string
  italic?: string
  sansRegular: string
  /** The font that the CJKutf8 package has for it under pdfLaTeX */
  cjkutf8: string
  /** How the fonts for it are usually called */
  known: RegExp
}
export type Language = Indic | RightToLeft | European | EastAsian

const indic = (
  id: LanguageId,
  own: string,
  code: string,
  script: string,
  sample: string,
  { font = id as string, name = script, polyglossia = true } = {}
): Indic => ({
  kind: 'indic',
  id,
  own,
  code,
  sample,
  script,
  serif: `Noto Serif ${name}`,
  sans: `Noto Sans ${name}`,
  font,
  polyglossia,
})

const CMU = {
  serif: 'CMU Serif',
  serifFiles: '[Extension=.otf,BoldFont=cmunbx,ItalicFont=cmunti]{cmunrm}',
  sans: 'CMU Sans Serif',
  sansFiles: '[Extension=.otf,BoldFont=cmunsx,ItalicFont=cmunsi]{cmunss}',
}

// Every sample says in its language that it is a line written in it
export const LANGUAGES: Language[] = [
  indic(
    'hindi',
    'हिन्दी',
    'hi',
    'Devanagari',
    'यह हिंदी में लिखी हुई एक पंक्ति है।',
    { font: 'devanagari' }
  ),
  indic(
    'marathi',
    'मराठी',
    'mr',
    'Devanagari',
    'ही मराठीत लिहिलेली एक ओळ आहे.',
    { font: 'devanagari' }
  ),
  indic(
    'sanskrit',
    'संस्कृतम्',
    'sa',
    'Devanagari',
    'इयं संस्कृतभाषया लिखिता एका पङ्क्तिः।',
    { font: 'devanagari' }
  ),
  indic('tamil', 'தமிழ்', 'ta', 'Tamil', 'இது தமிழில் எழுதப்பட்ட ஒரு வரி.'),
  indic('telugu', 'తెలుగు', 'te', 'Telugu', 'ఇది తెలుగులో రాసిన ఒక వాక్యం.'),
  indic('kannada', 'ಕನ್ನಡ', 'kn', 'Kannada', 'ಇದು ಕನ್ನಡದಲ್ಲಿ ಬರೆದ ಒಂದು ಸಾಲು.'),
  indic(
    'malayalam',
    'മലയാളം',
    'ml',
    'Malayalam',
    'ഇത് മലയാളത്തിൽ എഴുതിയ ഒരു വരിയാണ്.'
  ),
  indic('bengali', 'বাংলা', 'bn', 'Bengali', 'এটি বাংলায় লেখা একটি লাইন।'),
  indic(
    'gujarati',
    'ગુજરાતી',
    'gu',
    'Gujarati',
    'આ ગુજરાતીમાં લખેલી એક લીટી છે.',
    { polyglossia: false }
  ),
  indic(
    'punjabi',
    'ਪੰਜਾਬੀ',
    'pa',
    'Gurmukhi',
    'ਇਹ ਪੰਜਾਬੀ ਵਿੱਚ ਲਿਖੀ ਇੱਕ ਲਾਈਨ ਹੈ।'
  ),
  {
    kind: 'rtl',
    id: 'urdu',
    own: 'اردو',
    code: 'ur',
    sample: 'یہ اردو میں لکھی ہوئی ایک سطر ہے۔',
    font: 'Noto Nastaliq Urdu',
    features: 'Script=Arabic,Language=Urdu',
  },
  {
    kind: 'rtl',
    id: 'arabic',
    own: 'العربية',
    code: 'ar',
    sample: 'هذا سطر مكتوب باللغة العربية.',
    font: 'Amiri',
    features: 'Script=Arabic',
  },
  {
    kind: 'european',
    id: 'french',
    own: 'Français',
    code: 'fr',
    sample: 'Cette ligne est écrite en français.',
    babel: ['french', 'francais', 'frenchb', 'acadian', 'canadien'],
  },
  {
    kind: 'european',
    id: 'german',
    own: 'Deutsch',
    code: 'de',
    sample: 'Diese Zeile ist auf Deutsch geschrieben, mit ä, ö, ü und ß.',
    babel: [
      'ngerman',
      'german',
      'germanb',
      'naustrian',
      'austrian',
      'nswissgerman',
      'swissgerman',
    ],
  },
  {
    kind: 'european',
    id: 'spanish',
    own: 'Español',
    code: 'es',
    sample: 'Esta línea está escrita en español.',
    babel: ['spanish'],
    more: ['es-noshorthands'],
  },
  {
    kind: 'european',
    id: 'russian',
    own: 'Русский',
    code: 'ru',
    sample: 'Эта строка написана по-русски.',
    babel: ['russian'],
    letters: { encoding: 'T2A', script: 'Cyrillic', ...CMU },
  },
  {
    kind: 'european',
    id: 'greek',
    own: 'Ελληνικά',
    code: 'el',
    sample: 'Αυτή η γραμμή είναι γραμμένη στα ελληνικά.',
    babel: ['greek', 'polutonikogreek'],
    letters: { encoding: 'LGR', script: 'Greek', ...CMU },
  },
  {
    kind: 'cjk',
    id: 'chinese',
    own: '中文',
    code: 'zh-Hans',
    sample: '这是一行用中文写的文字。',
    regular: 'FandolSong-Regular.otf',
    bold: 'FandolSong-Bold.otf',
    italic: 'FandolKai-Regular.otf',
    sansRegular: 'FandolHei-Regular.otf',
    cjkutf8: 'gbsn',
    known:
      /Fandol|(?:\b|[a-z ])SC\b|Sim(?:Sun|Hei)|Song|Hei\b|Kai|WenQuan|TC\b/,
  },
  {
    kind: 'cjk',
    id: 'japanese',
    own: '日本語',
    code: 'ja',
    sample: 'これは日本語で書かれた一行です。',
    regular: 'HaranoAjiMincho-Regular.otf',
    bold: 'HaranoAjiMincho-Bold.otf',
    sansRegular: 'HaranoAjiGothic-Medium.otf',
    cjkutf8: 'min',
    known: /Harano|Mincho|Gothic|Ipa|IPA|JP\b|Hiragino/,
  },
]

export const languageOf = (id: LanguageId) =>
  LANGUAGES.find(language => language.id === id)!
