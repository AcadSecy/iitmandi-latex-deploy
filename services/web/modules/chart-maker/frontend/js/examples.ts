// Data to try each kind of chart with. The words come from the dialog.

import { readSheet, roomy, Sheet } from './chart-data'
import type { Draft } from './draft'
import { newCurve } from './draft'

const sheetOf = (text: string): Sheet => {
  const result = readSheet(text)
  if ('problem' in result) throw new Error('example')
  return roomy(result.table)
}

const TIMES =
  '1.98 2.03 2.11 1.94 2.05 2.01 1.89 2.08 2.02 1.97 2.14 2.00 1.96 2.06 1.92 2.04 2.09 1.99 2.02 2.17 1.95 2.01 1.86 2.07 2.03 1.98 2.10 2.00'

/** words: the texts of each example in the page's language, divided by | */
export function example(
  kind: Draft['kind'],
  words: Record<Draft['kind'], string>
): Partial<Draft> {
  const word = words[kind].split('|')
  switch (kind) {
    case 'bar':
      return {
        sheet: sheetOf(
          [
            [word[0], word[1], word[2]],
            [word[3], '68', '74'],
            [word[4], '59', '66'],
            [word[5], '72', '70'],
            [word[6], '81', '85'],
          ]
            .map(row => row.join('\t'))
            .join('\n')
        ),
        ylabel: word[7],
        horizontal: false,
      }
    case 'pie':
      return {
        sheet: sheetOf(
          [
            [word[0], word[1]],
            [word[2], '8'],
            [word[3], '6.5'],
            [word[4], '4'],
            [word[5], '2'],
            [word[6], '3.5'],
          ]
            .map(row => row.join('\t'))
            .join('\n')
        ),
      }
    case 'histogram':
      return {
        sheet: sheetOf([word[0], ...TIMES.split(' ')].join('\n')),
        classes: null,
      }
    case 'box':
      return {
        sheet: sheetOf(
          [
            word.slice(0, 3),
            ['42', '55', '61'],
            ['48', '58', '64'],
            ['51', '63', '66'],
            ['55', '64', '69'],
            ['56', '67', '71'],
            ['61', '70', '72'],
            ['64', '74', '78'],
            ['69', '78', '83'],
            ['93', '82', '88'],
          ]
            .map(row => row.join('\t'))
            .join('\n')
        ),
        ylabel: word[3],
      }
    case 'curves': {
      const first = {
        ...newCurve([], 'function', []),
        text: '5 e^(-0.4x)',
        from: '0',
        to: '8',
      }
      const second = {
        ...newCurve([first], 'data', [0, 1]),
        name: word[2],
      }
      return {
        sheet: sheetOf(
          `${word[0]}\t${word[1]}\n0\t5.1\n1\t3.2\n2\t2.3\n3\t1.6\n4\t0.9\n5\t0.7\n6\t0.5\n7\t0.3\n8\t0.2`
        ),
        curves: [{ ...first, name: word[3] }, second],
        logX: false,
        logY: false,
        xFrom: '',
        xTo: '',
        yFrom: '',
        yTo: '',
      }
    }
  }
}
