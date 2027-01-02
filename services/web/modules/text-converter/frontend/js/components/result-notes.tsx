import { useTranslation } from 'react-i18next'
import type { Note, NoteKind } from '../notes'

/** The sentence for each kind of note. Each is a key of its own. */
const TEXTS: Record<NoteKind, string> = {
  formula: 'text_conv_note_formula',
  command: 'text_conv_note_command',
  hindi: 'text_conv_note_hindi',
  script: 'text_conv_note_script',
  letters: 'text_conv_note_letters',
  joined: 'text_conv_note_joined',
  'page-lines': 'text_conv_note_page_lines',
  'pdf-math': 'text_conv_note_pdf_math',
  image: 'text_conv_note_image',
  link: 'text_conv_note_link',
  merged: 'text_conv_note_merged',
  'long-code': 'text_conv_note_long_code',
  'code-signs': 'text_conv_note_code_signs',
  footnote: 'text_conv_note_footnote',
  struck: 'text_conv_note_struck',
  signs: 'text_conv_note_signs',
  emoji: 'text_conv_note_emoji',
  deep: 'text_conv_note_deep',
  numbers: 'text_conv_note_numbers',
  rule: 'text_conv_note_rule',
  cut: 'text_conv_note_cut',
  settings: 'text_conv_note_settings',
}
const ORDER = Object.keys(TEXTS) as NoteKind[]
/** What can make the result wrong, or stop the compile */
const SERIOUS = new Set<NoteKind>([
  'formula',
  'command',
  'hindi',
  'script',
  'pdf-math',
  'image',
])

/** What was changed or left out on the way */
export default function ResultNotes({
  notes,
  hidden,
}: {
  notes: Note[]
  hidden: NoteKind[]
}) {
  const { t } = useTranslation()
  const shown = notes
    .filter(note => !hidden.includes(note.kind))
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  if (shown.length === 0) return null
  return (
    <section
      className="text-converter-notes"
      data-testid="text-converter-notes"
    >
      <h3>{t('text_conv_notes')}</h3>
      <ul>
        {shown.map(({ kind, items, count }) => (
          <li
            key={kind}
            className={SERIOUS.has(kind) ? 'text-converter-serious' : undefined}
          >
            {t(TEXTS[kind])}
            {items.length > 0 && (
              <span className="text-converter-items">
                {items.map(item => (
                  <bdi key={item}>{item}</bdi>
                ))}
                {count > items.length && items.length >= 12 && <span>…</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
