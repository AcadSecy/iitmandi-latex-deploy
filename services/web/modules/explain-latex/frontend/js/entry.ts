export type Entry = [
  name: string,
  args: string[],
  what: string,
  example: string,
  tip?: string,
  pkg?: string,
]

export type ArgumentInfo = {
  kind: 'star' | 'optional' | 'needed' | 'angle' | 'round'
  /** How the value is explained, such as "length" */
  value: string
  about: string
}

export type Info = {
  name: string
  args: ArgumentInfo[]
  what: string
  example: string
  tip: string
  /** The package that the command comes from */
  pkg: string
}

const KINDS: Record<string, ArgumentInfo['kind']> = {
  '*': 'star',
  o: 'optional',
  m: 'needed',
  '<': 'angle',
  '(': 'round',
}

export function infoOf([
  name,
  args,
  what,
  example,
  tip = '',
  pkg = '',
]: Entry): Info {
  return {
    name,
    args: args.map(arg => {
      const [, kind, value = '', about = ''] =
        /^([*om<(])(?:#(\w+))? ?(.*)$/.exec(arg) ?? []
      return { kind: KINDS[kind], value, about }
    }),
    what,
    example,
    tip,
    pkg,
  }
}

export const mapOf = (entries: Entry[]) =>
  new Map(entries.map(entry => [entry[0], infoOf(entry)]))
