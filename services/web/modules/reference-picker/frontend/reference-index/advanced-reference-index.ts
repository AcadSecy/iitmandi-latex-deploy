import { ReferenceIndex } from '@/features/ide-react/references/reference-index'
import Bib2Json from '@/features/ide-react/references/bib2json'
import type {
  Changes,
  Bib2JsonEntry,
  AdvancedReferenceSearchResult,
} from '@/features/ide-react/references/types'

const FIELDS = [
  'author',
  'journal',
  'title',
  'year',
  'date',
  'booktitle',
  'publisher',
  'keywords',
]

// Read from the file and used where the field after it is missing: biblatex
// writes journaltitle for journal, and an edited book has no author
const FALLBACKS = { journaltitle: 'journal', editor: 'author' }

// The combining character of each accent command
const ACCENTS: Record<string, string> = {
  '`': '\u0300',
  "'": '\u0301',
  '^': '\u0302',
  '~': '\u0303',
  '=': '\u0304',
  u: '\u0306',
  '.': '\u0307',
  '"': '\u0308',
  r: '\u030a',
  H: '\u030b',
  v: '\u030c',
  d: '\u0323',
  c: '\u0327',
  k: '\u0328',
  b: '\u0331',
}

// An accent and its letter in any of the forms \'e, \'{e}, \v s, \v{s}, \'\i
// and \'{\i}. A space may follow only the accents that are letters: \" and the
// like before a space are punctuation. The lookbehind leaves \\ (a line break)
// before a quote alone.
const ACCENTED_LETTER =
  /(?<!\\)\\(?:(["'`^~=.])|([Hbcdkruv])(?![A-Za-z])\s*)(?:\{\s*\\?([A-Za-z])\s*\}|\\([ij])(?![A-Za-z])\s?|([A-Za-z]))/g

// Upstream's parser converts only some forms of an accent and knows only some
// accents, so the letters are put in before it reads the file.
function normalizeAccents(content: string): string {
  return (
    content
      // Mendeley writes a literal } as {\}}. The parser would close the field
      // there and lose the fields after it. A malformed {\} that ends a field
      // or an entry is left for the parser, which handles it.
      .replace(
        /\{\\\}\}(?!\s*,(?:\s|%.*\n)*[^\s=,{}%]+\s*=|\s*,?\s*\}[^@{}]*(?:@|$))/g,
        '\\}'
      )
      // These formatting commands otherwise become literal text in the parser.
      // The lookbehind leaves \\ (a line break) followed by the word alone.
      .replace(/(?<!\\)\\relax(?![A-Za-z])\s*/g, '')
      .replace(/(?<!\\)\\(?:textsc|emph|url)(?=\s*\{)/g, '')
      .replace(
        /(?<!\\)\\(?:em|it|bf|sl|sc|(?:it|sl|sc|up)shape|bfseries)(?![A-Za-z])\s*/g,
        ''
      )
      .replace(ACCENTED_LETTER, (_, symbol, letter, braced, dotless, bare) =>
        `${braced ?? dotless ?? bare}${ACCENTS[symbol ?? letter]}`.normalize(
          'NFC'
        )
      )
      // The parser knows these symbols as "\o " and "\textendash ", while
      // Mendeley and Zotero write {\o} and {\textendash}
      .replace(
        /(?<!\\)\\(AA|aa|AE|ae|OE|oe|O|o|L|l|DH|dh|DJ|dj|TH|th|ss|i|ldots|text[a-z]+)(?:\{\}|(?=\}))/g,
        '\\$1 '
      )
  )
}

// Letters that Unicode does not split into a base letter and an accent
const LETTERS: Record<string, string> = {
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ı: 'i',
}

// Lower-case and drop accents, so "muller" finds "Müller" and the reverse.
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[øłđðþßæœı]/g, letter => LETTERS[letter])
}

// Formulas as people type them: H$_2$O, H\textsubscript{2}O and H₂O become H2O.
// The parser has already taken out braces and most backslashes.
function plainFormulas(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/text(?:sub|super)script/g, '')
    .replace(/\$([^$]+)\$/g, (_, formula) =>
      formula.replace(/(?:math|text)(?:rm|it|bf|sf)|text|[\\_^\s]/g, '')
    )
}

// What a search looks through: the text as written, and with plain formulas
function searchable(text: string): string {
  const plain = plainFormulas(text)
  return fold(plain === text ? text : `${text} ${plain}`)
}

// A search hit, with every entry that defines its key when there is more than
// one, so the picker can warn that BibTeX may print a different copy.
// copies[i] is the entry from files[i]; copies[0] is _source. A file that
// repeats the key is in files once per copy.
export type ReferenceHit = {
  _source: Bib2JsonEntry
  files?: string[]
  copies?: Bib2JsonEntry[]
}

export default class AdvancedReferenceIndex extends ReferenceIndex {
  // Each .bib file's entries with their search text, in the order the files
  // were first indexed
  fileEntries: Map<string, { entry: Bib2JsonEntry; text: string }[]> = new Map()

  entryIndex: Map<string, Bib2JsonEntry> = new Map()
  searchText: Map<string, string> = new Map()
  keyFiles: Map<string, { path: string; entry: Bib2JsonEntry }[]> = new Map()

  parseEntries(content: string): Bib2JsonEntry[] {
    // @ts-expect-error Bib2Json works as both a constructor and a function
    const { entries } = Bib2Json(normalizeAccents(content), [
      ...FIELDS,
      ...Object.keys(FALLBACKS),
    ])
    for (const entry of entries) {
      const f = entry.Fields
      for (const [name, field] of Object.entries(FALLBACKS)) {
        f[field] = f[field] || f[name]
      }
      // biblatex entries may carry only a date such as 2024-03-15
      const year = parseInt(f.year || f.date)
      f.year = Number.isNaN(year) ? '' : year.toString()
      for (const name of [...FIELDS, 'date']) {
        f[name] = f[name] || ''
      }
    }
    return entries
  }

  updateIndex({ updates, deletes }: Changes): Set<string> {
    for (const path of deletes) {
      this.fileEntries.delete(path)
    }

    for (const { path, content } of updates) {
      this.fileEntries.set(
        path,
        this.parseEntries(content).map(entry => {
          const fields = FIELDS.map(name => entry.Fields[name])
          return {
            entry,
            text: [entry.EntryKey, ...fields]
              .map(field => searchable(field ?? ''))
              .join(' '),
          }
        })
      )
    }

    // Rebuilt from every file, so a key that two files share survives a change
    // to either of them. The copy from the file indexed first is shown; the
    // key inserted into \cite is the same either way, and keyFiles lets the
    // picker warn that BibTeX may print the other copy.
    this.entryIndex.clear()
    this.searchText.clear()
    this.keyFiles.clear()
    for (const [path, entries] of this.fileEntries) {
      for (const { entry, text } of entries) {
        const files = this.keyFiles.get(entry.EntryKey)
        if (files) {
          files.push({ path, entry })
          // Search every copy, not only the one shown
          const shown = this.searchText.get(entry.EntryKey)
          this.searchText.set(entry.EntryKey, `${shown} ${text}`)
        } else {
          this.keyFiles.set(entry.EntryKey, [{ path, entry }])
          this.entryIndex.set(entry.EntryKey, entry)
          this.searchText.set(entry.EntryKey, text)
        }
      }
    }

    this.keys = new Set(this.entryIndex.keys())
    return this.keys
  }

  async search(query: string): Promise<AdvancedReferenceSearchResult> {
    const q = fold(query || '').trim()

    // Empty query: return all entries
    if (!q) {
      return this.list()
    }

    const tokens = q.split(/\s+/).filter(Boolean)

    const hits: ReferenceHit[] = []

    for (const entry of this.entryIndex.values()) {
      const text = this.searchText.get(entry.EntryKey) ?? ''
      if (tokens.every(token => text.includes(token))) {
        hits.push(this.hit(entry))
      }
    }

    return { hits }
  }

  private hit(entry: Bib2JsonEntry): ReferenceHit {
    const files = this.keyFiles.get(entry.EntryKey) ?? []
    return files.length > 1
      ? {
          _source: entry,
          files: files.map(copy => copy.path),
          copies: files.map(copy => copy.entry),
        }
      : { _source: entry }
  }

  private list(limit: number = 0): AdvancedReferenceSearchResult {
    const results: ReferenceHit[] = []
    for (const entry of this.entryIndex.values()) {
      if (limit && results.length >= limit) break
      results.push(this.hit(entry))
    }
    return { hits: results }
  }
}
