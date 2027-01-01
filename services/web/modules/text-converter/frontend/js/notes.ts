export type NoteKind =
  | 'emoji'
  | 'signs'
  | 'letters'
  | 'script'
  | 'hindi'
  | 'formula'
  | 'command'
  | 'image'
  | 'link'
  | 'merged'
  | 'rule'
  | 'struck'
  | 'numbers'
  | 'deep'
  | 'long-code'
  | 'code-signs'
  | 'footnote'
  | 'joined'
  | 'page-lines'
  | 'pdf-math'
  | 'cut'
  | 'settings'

export type Note = { kind: NoteKind; items: string[]; count: number }

const MOST_ITEMS = 12

/** Collects what the reader should know about a result, each thing once */
export class Notes {
  private notes = new Map<NoteKind, { items: Set<string>; count: number }>()

  add(kind: NoteKind, item?: string) {
    let note = this.notes.get(kind)
    if (!note) {
      note = { items: new Set(), count: 0 }
      this.notes.set(kind, note)
    }
    note.count++
    if (item && note.items.size < MOST_ITEMS) {
      note.items.add(item.length > 60 ? `${item.slice(0, 57)}...` : item)
    }
  }

  list(): Note[] {
    return [...this.notes].map(([kind, { items, count }]) => ({
      kind,
      items: [...items],
      count,
    }))
  }
}
