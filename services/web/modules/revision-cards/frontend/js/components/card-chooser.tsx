import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import type { Card, Notes } from '../cards'
import AnkiExport from './anki-export'
import {
  boxOf,
  chosenCards,
  isKindOn,
  isSectionOn,
  Study,
  StudySettings,
  WELL_KNOWN_BOX,
} from '../study'
import { useKindName } from './kind-name'
import { LatexLine } from './latex-content'

/** Which cards to learn: kinds, sections, and those not yet known well */
export default function CardChooser({
  notes,
  name,
  study,
  canGoBack,
  onBack,
  onStart,
  onForget,
}: {
  notes: Notes
  /** The name of the project */
  name: string
  study: Study
  canGoBack: boolean
  onBack: () => void
  onStart: (settings: StudySettings) => void
  onForget: () => void
}) {
  const { t } = useTranslation()
  const kindName = useKindName()
  const { cards, macros } = notes
  const [settings, setSettings] = useState(study.settings)

  const kinds = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { kind } of cards) counts.set(kind, (counts.get(kind) ?? 0) + 1)
    return [...counts]
  }, [cards])
  const sections = useMemo(() => {
    const found = new Map<string, { card: Card; count: number }>()
    for (const card of cards) {
      const { key } = card.section
      const section = found.get(key)
      if (section) section.count++
      else found.set(key, { card, count: 1 })
    }
    return [...found.values()]
  }, [cards])
  const severalFiles = new Set(cards.map(card => card.section.path)).size > 1

  const chosenOnes = chosenCards(cards, { settings, boxes: study.boxes })
  const chosen = chosenOnes.length
  const wellKnown = cards.filter(
    ({ id }) => boxOf(study.boxes, id) >= WELL_KNOWN_BOX
  ).length
  const hasProgress = Object.keys(study.boxes).length > 0

  const setSections = (on: boolean) =>
    setSettings(settings => ({
      ...settings,
      sections: Object.fromEntries(
        sections.map(({ card }) => [card.section.key, on])
      ),
    }))

  return (
    <div className="revision-chooser">
      <fieldset>
        <legend>{t('revision_cards_kinds')}</legend>
        <div className="revision-chooser-kinds">
          {kinds.map(([kind, count]) => {
            const on = isKindOn(settings, kind, cards)
            return (
              <button
                key={kind}
                type="button"
                className="revision-chooser-kind"
                data-kind={kind}
                aria-pressed={on}
                onClick={() =>
                  setSettings(settings => ({
                    ...settings,
                    kinds: { ...settings.kinds, [kind]: !on },
                  }))
                }
              >
                {kindName(kind)}
                <span className="revision-chooser-count">{count}</span>
              </button>
            )
          })}
        </div>
      </fieldset>

      {sections.length > 1 && (
        <fieldset>
          <legend>{t('revision_cards_sections')}</legend>
          <div className="revision-chooser-all">
            <OLButton
              variant="link"
              size="sm"
              onClick={() => setSections(true)}
            >
              {t('revision_cards_all')}
            </OLButton>
            <OLButton
              variant="link"
              size="sm"
              onClick={() => setSections(false)}
            >
              {t('revision_cards_no_section')}
            </OLButton>
          </div>
          <div className="revision-chooser-sections">
            {sections.map(({ card, count }) => {
              const { key, title, path } = card.section
              return (
                <OLFormCheckbox
                  key={key}
                  id={`revision-section-${key}`}
                  checked={isSectionOn(settings, card, cards)}
                  onChange={event => {
                    const { checked } = event.target
                    setSettings(settings => ({
                      ...settings,
                      sections: { ...settings.sections, [key]: checked },
                    }))
                  }}
                  label={
                    <>
                      <span className="revision-chooser-section">
                        {title ? (
                          <LatexLine
                            tex={title}
                            macros={macros[card.document]}
                          />
                        ) : severalFiles ? (
                          path
                        ) : (
                          t('revision_cards_start_of_notes')
                        )}
                      </span>
                      {title && severalFiles && (
                        <span className="revision-chooser-path">{path}</span>
                      )}
                      <span className="revision-chooser-count">{count}</span>
                    </>
                  }
                />
              )
            })}
          </div>
        </fieldset>
      )}

      <div>
        <OLFormCheckbox
          id="revision-cards-shuffle"
          checked={settings.shuffle}
          onChange={event => {
            const { checked } = event.target
            setSettings(settings => ({ ...settings, shuffle: checked }))
          }}
          label={t('revision_cards_shuffle')}
        />
        {(wellKnown > 0 || settings.skipWellKnown) && (
          <OLFormCheckbox
            id="revision-cards-skip"
            checked={settings.skipWellKnown}
            onChange={event => {
              const { checked } = event.target
              setSettings(settings => ({ ...settings, skipWellKnown: checked }))
            }}
            label={t('revision_cards_skip_known', { count: wellKnown })}
          />
        )}
      </div>

      <AnkiExport notes={notes} cards={chosenOnes} name={name} />

      <div className="revision-chooser-actions">
        {hasProgress && (
          <OLButton
            variant="link"
            size="sm"
            className="revision-chooser-forget"
            onClick={onForget}
          >
            {t('revision_cards_forget')}
          </OLButton>
        )}
        {canGoBack && (
          <OLButton variant="secondary" onClick={onBack}>
            {t('revision_cards_back')}
          </OLButton>
        )}
        <OLButton
          variant="primary"
          disabled={chosen === 0}
          onClick={() => onStart(settings)}
        >
          {chosen === 0
            ? t('revision_cards_nothing_chosen')
            : t('revision_cards_start', { count: chosen })}
        </OLButton>
      </div>
    </div>
  )
}
