import { almost } from '../../../formula-library/frontend/js/search'
import { packageInfo } from './preamble-lines'
import { infoFor, Kind, KNOWN_NAMES } from './read-latex'

export type Hit = { kind: Kind | 'package'; name: string; what: string }

const ALL: Hit[] = [
  ...KNOWN_NAMES.command.map(name => ({
    kind: 'command' as const,
    name,
    what: infoFor('command', name)!.what,
  })),
  ...KNOWN_NAMES.environment.map(name => ({
    kind: 'environment' as const,
    name,
    what: infoFor('environment', name)!.what,
  })),
  ...[...packageInfo.values()].map(({ name, what }) => ({
    kind: 'package' as const,
    name,
    what,
  })),
]

/** Commands, environments and packages that fit what was typed */
export function lookUp(typed: string, most = 8): Hit[] {
  const isCommand = typed.trim().startsWith('\\')
  const name =
    /^\\?(?:begin\s*\{?|usepackage\s*(?:\[[^\]]*\])?\s*\{?)?([^{}[\]]*)/
      .exec(typed.trim())![1]
      .trim()
  const query = name.toLowerCase()
  if (!query) return []
  const words = query.split(/\s+/)
  return ALL.map(hit => {
    const own = hit.name.toLowerCase()
    const what = hit.what.toLowerCase()
    const score =
      hit.name === name
        ? 100
        : own === query
          ? 90
          : own.startsWith(query)
            ? 60 - own.length
            : query.length > 3 && almost(own, query)
              ? 30
              : query.length > 2 && own.includes(query)
                ? 20
                : words.every(
                      word =>
                        word.length > 2 &&
                        (` ${what}`.includes(` ${word}`) || own.includes(word))
                    )
                  ? 10
                  : 0
    return {
      hit,
      score: score && isCommand && hit.kind === 'command' ? score + 5 : score,
    }
  })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ hit }) => hit)
}
