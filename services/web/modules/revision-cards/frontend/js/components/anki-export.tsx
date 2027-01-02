import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DownloadSimple } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { downloadFileContent } from '@/utils/download-file'
import { ankiFile } from '../anki'
import type { Card, Notes } from '../cards'
import { useKindName } from './kind-name'

export const ANKI_FILE = 'revision-cards.txt'

/** Saves the chosen cards as a file that Anki and similar apps read */
export default function AnkiExport({
  notes,
  cards,
  name,
}: {
  notes: Notes
  cards: Card[]
  name: string
}) {
  const { t } = useTranslation()
  const kind = useKindName()
  const [saved, setSaved] = useState(false)
  useEffect(() => setSaved(false), [cards.length])

  const save = () => {
    const file = ankiFile(notes, cards, name, {
      kind,
      proof: t('revision_cards_proof'),
      solution: t('revision_cards_solution'),
      picture: name =>
        name
          ? t('revision_cards_anki_picture_name', { name })
          : t('revision_cards_anki_picture'),
    })
    downloadFileContent(file, ANKI_FILE)
    setSaved(true)
  }

  return (
    <div className="revision-cards-anki">
      <OLButton
        id="revision-cards-anki"
        variant="secondary"
        disabled={cards.length === 0}
        leadingIcon={<DownloadSimple size={18} aria-hidden />}
        onClick={save}
        aria-describedby="revision-cards-anki-help"
      >
        {t('revision_cards_anki_save', { count: cards.length })}
      </OLButton>
      <p id="revision-cards-anki-help">{t('revision_cards_anki_help')}</p>
      <p role="status">
        {saved && t('revision_cards_anki_saved', { name: ANKI_FILE })}
      </p>
    </div>
  )
}
