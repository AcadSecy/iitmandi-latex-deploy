// The lists behind the hints. They are short on purpose: a pair belongs here
// only when a hint about it is nearly always right.

/** Repeated on purpose now and then: "the fact that that ..." */
export const MAY_REPEAT = new Set(
  'that had very so no yes now her log ln blah bye ha many much far long again more out on over really etc knock chi cha bora pago'.split(
    ' '
  )
)

export type Filler = {
  words: string
  short: string
  /** The short form in front of "the", "these" and the like */
  beforeThe?: string
}

export const FILLERS: Filler[] = [
  { words: 'in order to', short: 'to' },
  { words: 'due to the fact that', short: 'because' },
  { words: 'owing to the fact that', short: 'because' },
  { words: 'because of the fact that', short: 'because' },
  { words: 'on account of the fact that', short: 'because' },
  { words: 'for the reason that', short: 'because' },
  { words: 'in spite of the fact that', short: 'although' },
  { words: 'despite the fact that', short: 'although' },
  { words: 'in the event that', short: 'if' },
  { words: 'until such time as', short: 'until' },
  { words: 'at this point in time', short: 'now' },
  { words: 'at the present time', short: 'now' },
  { words: 'at the present moment', short: 'now' },
  { words: 'for the purpose of', short: 'for' },
  { words: 'for the purposes of', short: 'for' },
  { words: 'in close proximity to', short: 'near' },
  { words: 'during the course of', short: 'during' },
  { words: 'is able to', short: 'can' },
  { words: 'are able to', short: 'can' },
  { words: 'has the ability to', short: 'can' },
  { words: 'have the ability to', short: 'can' },
  { words: 'has the capability to', short: 'can' },
  { words: 'make use of', short: 'use' },
  { words: 'makes use of', short: 'uses' },
  { words: 'made use of', short: 'used' },
  { words: 'making use of', short: 'using' },
  { words: 'take into consideration', short: 'consider' },
  { words: 'takes into consideration', short: 'considers' },
  { words: 'on a daily basis', short: 'daily' },
  { words: 'on a regular basis', short: 'regularly' },
  { words: 'on a weekly basis', short: 'weekly' },
  { words: 'on a monthly basis', short: 'monthly' },
  { words: 'each and every', short: 'every' },
  { words: 'first and foremost', short: 'first' },
  { words: 'a large number of', short: 'many', beforeThe: 'many of' },
  { words: 'a great number of', short: 'many', beforeThe: 'many of' },
  { words: 'the majority of', short: 'most', beforeThe: 'most of' },
  { words: 'a majority of', short: 'most', beforeThe: 'most of' },
  { words: 'the vast majority of', short: 'most', beforeThe: 'most of' },
  { words: 'the reason is because', short: 'the reason is that' },
  { words: 'has been found to be', short: 'is' },
  { words: 'it is important to note that', short: '' },
  { words: 'it is worth noting that', short: '' },
  { words: 'it is worth mentioning that', short: '' },
  { words: 'it is interesting to note that', short: '' },
  { words: 'it should be noted that', short: '' },
  { words: 'it must be noted that', short: '' },
  { words: 'it may be noted that', short: '' },
  { words: 'it can be noted that', short: '' },
  { words: 'needless to say,', short: '' },
  { words: 'as a matter of fact,', short: '' },
]

const forms = (british: string, american: string, endings: string) =>
  endings
    .split(' ')
    .map((ending): [string, string] => [
      british + ending.replace('-', ''),
      american + ending.replace('-', ''),
    ])

/** British word, American word. "-" stands for the word itself. */
export const SPELLINGS = new Map<string, string>([
  ...forms('colour', 'color', '- s ed ing ful less'),
  ...forms('behaviour', 'behavior', '- s al ally'),
  ...forms('favour', 'favor', '- s ed ing able ably ite ites'),
  ...forms('flavour', 'flavor', '- s ed ing'),
  ...forms('harbour', 'harbor', '- s ed ing'),
  ...forms('honour', 'honor', '- s ed ing able'),
  ...forms('labour', 'labor', '- s ed er ers'),
  ...forms('neighbour', 'neighbor', '- s ing hood hoods'),
  ...forms('vapour', 'vapor', '- s'),
  ...forms('tumour', 'tumor', '- s'),
  ...forms('odour', 'odor', '- s less'),
  ...forms('endeavour', 'endeavor', '- s ed'),
  ...forms('armour', 'armor', '- ed'),
  ...forms('rumour', 'rumor', '- s'),
  ...forms('centre', 'center', '- s'),
  ['centred', 'centered'],
  ['centring', 'centering'],
  ...forms('fibre', 'fiber', '- s'),
  ...forms('litre', 'liter', '- s'),
  ...forms('millilitre', 'milliliter', '- s'),
  ...forms('kilometre', 'kilometer', '- s'),
  ...forms('centimetre', 'centimeter', '- s'),
  ...forms('millimetre', 'millimeter', '- s'),
  ...forms('nanometre', 'nanometer', '- s'),
  // not "analyses", which is also more than one analysis
  ...forms('analys', 'analyz', 'e ed ing er ers'),
  ...forms('catalys', 'catalyz', 'e ed es ing'),
  ...forms('paralys', 'paralyz', 'e ed ing'),
  ...forms('hydrolys', 'hydrolyz', 'e ed ing'),
  ...forms('modell', 'model', 'ed ing er ers'),
  ...forms('labell', 'label', 'ed ing'),
  ...forms('travell', 'travel', 'ed ing er ers'),
  ...forms('signall', 'signal', 'ed ing'),
  ...forms('cancell', 'cancel', 'ed ing'),
  ...forms('channell', 'channel', 'ed ing'),
  ...forms('tunnell', 'tunnel', 'ed ing'),
  ...forms('fuell', 'fuel', 'ed ing'),
  ...forms('levell', 'level', 'ed ing'),
  ...forms('defence', 'defense', '- s'),
  ...forms('offence', 'offense', '- s'),
  ...forms('catalogue', 'catalog', '- s'),
  ['aluminium', 'aluminum'],
  ['ageing', 'aging'],
  ['fulfil', 'fulfill'],
  ['fulfils', 'fulfills'],
  ['fulfilment', 'fulfillment'],
  ['enrol', 'enroll'],
  ['enrols', 'enrolls'],
  ['enrolment', 'enrollment'],
  ['grey', 'gray'],
  ['sceptical', 'skeptical'],
  ...forms('manoeuvre', 'maneuver', '- s'),
  ...forms('mould', 'mold', '- s ed ing'),
  ['haemoglobin', 'hemoglobin'],
  ['anaemia', 'anemia'],
  ['paediatric', 'pediatric'],
])

// British texts may have either ending, but not both
const IZE_ROOTS =
  'organ|real|optim|minim|maxim|util|normal|general|character|recogn|summar|emphas|visual|initial|categor|standard|special|final|central|digit|synthes|stabil|regular|parametr|random|hypothes|memor|priorit|critic|penal|serial|vector|local|polar|oxid|ion|crystall|polymer|neutral|author|custom|formal|ideal|discret|linear|quant|token|immun|steril|industrial|urban|harmon|synchron|magnet|personal|capital|apolog|familiar|popular|scrutin|binar|factor|diagonal|orthogonal|symbol|vapor|patron|subsid|comput[ea]r|automat|italic'
export const IZE = new RegExp(
  `^((?:re|un|de|non|pre|over|under|self)?-?(?:${IZE_ROOTS}))(is|iz)(e|es|ed|er|ers|ing|ation|ations|ational|able)$`
)

/** Units that stay glued to a number by mistake, never part of a name */
export const UNITS =
  'kg|mg|km|cm|mm|nm|ms|ns|Hz|kHz|MHz|GHz|THz|kV|mV|mA|kW|MW|GW|mW|kWh|kPa|MPa|GPa|hPa|dB|dBm|dBi|eV|keV|MeV|GeV|rpm|mol|kJ|MJ|kB|MB|GB|TB|kbps|Mbps|Gbps|mL|ml|mT|kN|mAh|µm|μm|µs|μs|µg|μg|µA|μA|kΩ|MΩ|Ω'

/** Words that may be written in one or with a hyphen: "pre-processing" */
export const PREFIX =
  /^(?:non|pre|post|sub|multi|semi|micro|nano|macro|anti|inter|intra|over|under|super|ultra|pseudo|photo|electro|thermo|hydro|bio|geo|auto|meta|mono|poly|bi|tri|tele|infra|trans|counter|cyber|hyper|co|e)$/
export const COMPOUNDS = new Set(
  'database dataset website webpage wavelength bandwidth workflow feedback timestamp keyword online offline lifetime framework throughput hardware software dataflow baseline benchmark checklist waveform feedforward runtime roadmap groundwater landslide rainfall flowchart microcontroller smartphone lookup setup backup livestock breakdown layout'.split(
    ' '
  )
)
