import { PREFIX_POWERS, Unit } from './unit-names'

const SYMBOLS = ['m', 'kg', 's', 'A', 'K', 'mol', 'cd']

// Each unit as a factor and the powers of m, kg, s, A, K, mol and cd
const UNITS: Record<string, [number, ...number[]]> = {
  m: [1, 1],
  g: [1e-3, 0, 1],
  s: [1, 0, 0, 1],
  A: [1, 0, 0, 0, 1],
  K: [1, 0, 0, 0, 0, 1],
  mol: [1, 0, 0, 0, 0, 0, 1],
  cd: [1, 0, 0, 0, 0, 0, 0, 1],
  rad: [1],
  sr: [1],
  '%': [0.01],
  '°': [Math.PI / 180],
  '′': [Math.PI / 10800],
  '″': [Math.PI / 648000],
  ppm: [1e-6],
  ppb: [1e-9],
  Hz: [1, 0, 0, -1],
  Bq: [1, 0, 0, -1],
  N: [1, 1, 1, -2],
  Pa: [1, -1, 1, -2],
  J: [1, 2, 1, -2],
  W: [1, 2, 1, -3],
  C: [1, 0, 0, 1, 1],
  V: [1, 2, 1, -3, -1],
  F: [1, -2, -1, 4, 2],
  Ω: [1, 2, 1, -3, -2],
  S: [1, -2, -1, 3, 2],
  Wb: [1, 2, 1, -2, -1],
  T: [1, 0, 1, -2, -1],
  H: [1, 2, 1, -2, -2],
  lm: [1, 0, 0, 0, 0, 0, 0, 1],
  lx: [1, -2, 0, 0, 0, 0, 0, 1],
  Gy: [1, 2, 0, -2],
  Sv: [1, 2, 0, -2],
  kat: [1, 0, 0, -1, 0, 0, 1],
  eV: [1.602176634e-19, 2, 1, -2],
  L: [1e-3, 3],
  M: [1e3, -3, 0, 0, 0, 0, 1],
  Da: [1.66053906892e-27, 0, 1],
  u: [1.66053906892e-27, 0, 1],
  t: [1e3, 0, 1],
  min: [60, 0, 0, 1],
  h: [3600, 0, 0, 1],
  d: [86400, 0, 0, 1],
  ha: [1e4, 2],
  Å: [1e-10, 1],
  bar: [1e5, -1, 1, -2],
  atm: [101325, -1, 1, -2],
  Torr: [101325 / 760, -1, 1, -2],
  mmHg: [133.322387415, -1, 1, -2],
  psi: [6894.757293168, -1, 1, -2],
  cal: [4.184, 2, 1, -2],
  erg: [1e-7, 2, 1, -2],
  dyn: [1e-5, 1, 1, -2],
  in: [0.0254, 1],
  ft: [0.3048, 1],
  G: [1e-4, 0, 1, -2, -1],
  VA: [1, 2, 1, -3],
  Wh: [3600, 2, 1, -2],
}

/** A unit as a factor times powers of the base units; others count by name */
export function inBaseUnits(unit: Unit) {
  let scale = 1
  const powers = new Map<string, number>()
  const add = (name: string, power: number) =>
    powers.set(name, (powers.get(name) ?? 0) + power)
  for (const { prefix, symbol, power } of unit) {
    const base = UNITS[symbol]
    const size = 10 ** (PREFIX_POWERS[prefix] ?? 0)
    scale *= (size * (base?.[0] ?? 1)) ** power
    if (base) base.slice(1).forEach((n, i) => add(SYMBOLS[i], n * power))
    else add(symbol, power)
  }
  return { scale, powers: [...powers.values()] }
}
