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

// Upstream's parser only converts the braced form \"{u}. Rewrite {\"u}, \"u and
// an accented i (\'i, \'{i}) to \"{u} / \'{\i} so they convert as well.
function normalizeAccents(content: string): string {
  return content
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
    .replace(/(?<!\\)\\(?:textsc|emph)(?=\s*\{)/g, '')
    // (?<!\\) keeps \\ (a line break) followed by a quote and letter alone
    .replace(/\{((?<!\\)\\["'`^~=.])([A-Za-z])\}/g, '$1{$2}')
    .replace(/((?<!\\)\\["'`^~=.])([A-Za-z])/g, '$1{$2}')
    .replace(/((?<!\\)\\["'`^~=.])\{i\}/g, '$1{\\i}')
    // The parser knows these symbols as "\o ", while Mendeley writes {\o}. The
    // lookbehind also leaves the i of \'{\i} alone.
    .replace(
      /(?<!\\|\\.\{|\\["'`^~=.])\\(AA|aa|AE|ae|OE|oe|O|o|L|l|DH|dh|DJ|dj|TH|th|ss|i|ldots)(?:\{\}|(?=\}))/g,
      '\\$1 '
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
  fileEntries: Map<string, { entry: Bib2JsonEntry; text: string }[]> =
    new Map()

  entryIndex: Map<string, Bib2JsonEntry> = new Map()
  searchText: Map<string, string> = new Map()
  keyFiles: Map<string, { path: string; entry: Bib2JsonEntry }[]> = new Map()

  parseEntries(content: string): Bib2JsonEntry[] {
    // @ts-expect-error Bib2Json works as both a constructor and a function
    const { entries } = Bib2Json(normalizeAccents(content), FIELDS)
    for (const entry of entries) {
      const f = entry.Fields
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
