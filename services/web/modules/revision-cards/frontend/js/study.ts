import type { Card } from './cards'

// The order of learning after Sebastian Leitner: every card is in one of five
// boxes. A card that is known moves up one box, one that is not goes back to
// the first, and a round begins with the lowest box.

export const TOP_BOX = 5
/** From this box on a card was known three times in a row */
export const WELL_KNOWN_BOX = 4

export type Boxes = Record<string, number>

export type Round = {
  /** The cards still to learn in this round; the one on show is at `at` */
  open: string[]
  at: number
  known: string[]
  /** Cards that were not known at least once in this round */
  missed: string[]
}

export type StudySettings = {
  kinds: Record<string, boolean>
  sections: Record<string, boolean>
  shuffle: boolean
  skipWellKnown: boolean
}

export type Study = {
  boxes: Boxes
  settings: StudySettings
  round: Round | null
}

export const NEW_STUDY: Study = {
  boxes: {},
  settings: { kinds: {}, sections: {}, shuffle: false, skipWellKnown: false },
  round: null,
}

export const boxOf = (boxes: Boxes, id: string) =>
  Object.hasOwn(boxes, id) ? boxes[id] : 1

export function shuffled<T>(items: T[], random: () => number = Math.random) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/** A new round with the cards that are known least first */
export function startRound(
  ids: string[],
  boxes: Boxes,
  shuffle: boolean,
  random?: () => number
): Round {
  const order = shuffle ? shuffled(ids, random) : [...ids]
  return {
    open: order.sort((a, b) => boxOf(boxes, a) - boxOf(boxes, b)),
    at: 0,
    known: [],
    missed: [],
  }
}

export const currentCard = (round: Round): string | null =>
  round.open[round.at] ?? null

export function turn(round: Round, step: 1 | -1): Round {
  const { length } = round.open
  if (length === 0) return round
  return { ...round, at: (round.at + step + length) % length }
}

/** The cards that are left in another order: at random, or that of the notes */
export function reorder(
  round: Round,
  ids: string[],
  boxes: Boxes,
  shuffle: boolean,
  random?: () => number
): Round {
  const left = new Set(round.open)
  const { open } = startRound(
    ids.filter(id => left.has(id)),
    boxes,
    shuffle,
    random
  )
  return { ...round, open, at: 0 }
}

/** Takes the answer for the card on show and goes on to the next one */
export function answer(
  round: Round,
  boxes: Boxes,
  known: boolean
): { round: Round; boxes: Boxes } {
  const id = currentCard(round)
  if (id === null) return { round, boxes }
  const open = round.open.filter(other => other !== id)
  const at = round.at >= open.length ? 0 : round.at
  return known
    ? {
        round: { ...round, open, at, known: [...round.known, id] },
        boxes: { ...boxes, [id]: Math.min(TOP_BOX, boxOf(boxes, id) + 1) },
      }
    : {
        // it comes back after the others
        round: {
          ...round,
          open: [...open, id],
          at,
          missed: round.missed.includes(id)
            ? round.missed
            : [...round.missed, id],
        },
        boxes: { ...boxes, [id]: 1 },
      }
}

export const isKindOn = (
  settings: StudySettings,
  kind: string,
  cards: Card[]
) =>
  (Object.hasOwn(settings.kinds, kind) ? settings.kinds[kind] : undefined) ??
  // equations come with the rest only when they are asked for
  (kind !== 'equation' || cards.every(card => card.kind === 'equation'))

export const isSectionOn = (
  settings: StudySettings,
  card: Pick<Card, 'section' | 'document'>,
  cards: Card[]
) =>
  (Object.hasOwn(settings.sections, card.section.key)
    ? settings.sections[card.section.key]
    : undefined) ??
  // files that are not part of the main document wait to be chosen
  (card.document === 0 || cards.every(({ document }) => document !== 0))

/** The cards that the settings leave in */
export function chosenCards(
  cards: Card[],
  { settings, boxes }: Pick<Study, 'settings' | 'boxes'>
) {
  return cards.filter(
    card =>
      isKindOn(settings, card.kind, cards) &&
      isSectionOn(settings, card, cards) &&
      !(settings.skipWellKnown && boxOf(boxes, card.id) >= WELL_KNOWN_BOX)
  )
}

/** The saved round without the cards that are gone, or null when none is left */
export function resumedRound(round: Round | null, ids: string[]) {
  if (!round) return null
  const there = new Set(ids)
  const left = (list: string[]) => list.filter(id => there.has(id))
  const open = left(round.open)
  if (open.length === 0) return null
  // cards that were written since then come last
  const seen = new Set([...round.open, ...round.known])
  open.push(...ids.filter(id => !seen.has(id)))
  return {
    open,
    at: Math.min(round.at, open.length - 1),
    known: left(round.known),
    missed: left(round.missed),
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []

function entries<T>(value: unknown, keep: (item: unknown) => item is T) {
  return Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).filter(
      (entry): entry is [string, T] => keep(entry[1])
    )
  )
}

/** What the browser kept, with anything that cannot be used left out */
export function readStudy(saved: unknown): Study {
  if (!isRecord(saved)) return NEW_STUDY
  const settings = isRecord(saved.settings) ? saved.settings : {}
  const round = isRecord(saved.round) ? saved.round : null
  const isBoolean = (item: unknown): item is boolean =>
    typeof item === 'boolean'
  return {
    boxes: entries(
      saved.boxes,
      (item): item is number =>
        Number.isInteger(item) &&
        (item as number) >= 1 &&
        (item as number) <= TOP_BOX
    ),
    settings: {
      kinds: entries(settings.kinds, isBoolean),
      sections: entries(settings.sections, isBoolean),
      shuffle: settings.shuffle === true,
      skipWellKnown: settings.skipWellKnown === true,
    },
    round: round && {
      open: strings(round.open),
      at: Number.isInteger(round.at) ? Math.max(0, Number(round.at)) : 0,
      known: strings(round.known),
      missed: strings(round.missed),
    },
  }
}
