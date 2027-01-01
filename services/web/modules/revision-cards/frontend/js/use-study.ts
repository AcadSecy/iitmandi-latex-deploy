import { useCallback, useMemo, useState } from 'react'
import customLocalStorage from '@/infrastructure/local-storage'
import type { Card } from './cards'
import {
  answer,
  chosenCards,
  readStudy,
  reorder,
  resumedRound,
  Round,
  startRound,
  Study,
  StudySettings,
  turn,
} from './study'

const storageKey = (projectId: string) => `revision-cards.${projectId}`

const idsOf = (cards: Card[]) => cards.map(card => card.id)

/** The round of a project, kept in this browser */
export function useStudy(projectId: string, cards: Card[]) {
  const [study, setStudy] = useState<Study>(() => {
    const saved = readStudy(customLocalStorage.getItem(storageKey(projectId)))
    const ids = idsOf(chosenCards(cards, saved))
    return {
      ...saved,
      round:
        resumedRound(saved.round, ids) ??
        startRound(ids, saved.boxes, saved.settings.shuffle),
    }
  })

  const change = useCallback(
    (next: (study: Study) => Study) =>
      setStudy(study => {
        const changed = next(study)
        customLocalStorage.setItem(storageKey(projectId), changed)
        return changed
      }),
    [projectId]
  )

  const byId = useMemo(
    () => new Map(cards.map(card => [card.id, card])),
    [cards]
  )

  return {
    study,
    // set from the start, see above
    round: study.round as Round,
    byId,
    step: useCallback(
      (direction: 1 | -1) =>
        change(study => ({
          ...study,
          round: study.round && turn(study.round, direction),
        })),
      [change]
    ),
    grade: useCallback(
      (known: boolean) =>
        change(study =>
          study.round
            ? { ...study, ...answer(study.round, study.boxes, known) }
            : study
        ),
      [change]
    ),
    /** Begins again, with other settings or with some of the cards only */
    begin: useCallback(
      (settings?: StudySettings, ids?: string[]) =>
        change(study => {
          const next = { ...study, settings: settings ?? study.settings }
          return {
            ...next,
            round: startRound(
              ids ?? idsOf(chosenCards(cards, next)),
              next.boxes,
              next.settings.shuffle
            ),
          }
        }),
      [cards, change]
    ),
    setShuffle: useCallback(
      (shuffle: boolean) =>
        change(study => ({
          ...study,
          settings: { ...study.settings, shuffle },
          round:
            study.round &&
            reorder(study.round, idsOf(cards), study.boxes, shuffle),
        })),
      [cards, change]
    ),
    forget: useCallback(
      () => change(study => ({ ...study, boxes: {} })),
      [change]
    ),
  }
}
