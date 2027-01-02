import { expect } from 'chai'
import { changedWords, compare } from '../../frontend/js/compare'
import { lineUnits, sentenceUnits, unitsOf } from '../../frontend/js/units'

const run = async (a: string, b: string, ignoreSpaces = false) => {
  const left = lineUnits(a, ignoreSpaces)
  const right = lineUnits(b, ignoreSpaces)
  const result = await compare(left, right)
  const rows = result.parts.flatMap(({ isSame, rows }) =>
    rows.map(row => ({
      sign: isSame ? '=' : row.a === null ? '+' : row.b === null ? '-' : '~',
      a: row.a === null ? null : left[row.a].text,
      b: row.b === null ? null : right[row.b].text,
    }))
  )
  // nothing may get lost, whatever is found to be the same
  expect(rows.flatMap(({ a }) => (a === null ? [] : [a]))).to.deep.equal(
    left.map(({ text }) => text)
  )
  expect(rows.flatMap(({ b }) => (b === null ? [] : [b]))).to.deep.equal(
    right.map(({ text }) => text)
  )
  for (const row of rows) {
    if (row.sign === '=' && !ignoreSpaces) expect(row.a).to.equal(row.b)
  }
  return { ...result, signs: rows.map(({ sign }) => sign).join('') }
}

describe('compare files: lines', function () {
  it('finds added, removed and changed lines', async function () {
    const { signs, added, removed, changed } = await run(
      'one\ntwo words here\nthree\nfour\n',
      'one\ntwo other words here\nthree\nnew line\nfour\nfive\n'
    )
    expect(signs).to.equal('=~=+=+')
    expect({ added, removed, changed }).to.deep.equal({
      added: 2,
      removed: 0,
      changed: 1,
    })
  })

  it('knows equal and empty texts', async function () {
    expect((await run('a\nb', 'a\nb\n')).signs).to.equal('==')
    expect((await run('a\r\nb\r\n', 'a\nb\n')).signs).to.equal('==')
    expect((await run('', 'a')).changed).to.equal(0)
    expect((await run('', '')).signs).to.equal('=')
  })

  it('puts lines beside the ones that they come from', async function () {
    const { signs } = await run(
      'start\nThe rain in Mandi is heavy in July\nend',
      'start\nA new first sentence\nThe rain in Kamand is heavy in July\nend'
    )
    expect(signs).to.equal('=+~=')
  })

  it('ignores spaces on request', async function () {
    expect((await run('  a  b\nc', 'a b\nc ', true)).signs).to.equal('==')
    expect((await run('  a  b\nc', 'a b\nc ')).signs).not.to.include('==')
  })

  it('gives a shortest way for many small texts', async function () {
    // against the plain way with a table, on texts of few letters
    let seed = 7
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 200; round++) {
      const text = () =>
        Array.from({ length: next(12) + 1 }, () => 'abcd'[next(4)]).join('\n')
      const a = text()
      const b = text()
      const { parts } = await run(a, b)
      const same = parts
        .filter(({ isSame }) => isSame)
        .reduce((sum, { rows }) => sum + rows.length, 0)
      const x = a.split('\n')
      const y = b.split('\n')
      const table = Array.from({ length: x.length + 1 }, () =>
        new Array(y.length + 1).fill(0)
      )
      for (let i = 1; i <= x.length; i++) {
        for (let j = 1; j <= y.length; j++) {
          table[i][j] =
            x[i - 1] === y[j - 1]
              ? table[i - 1][j - 1] + 1
              : Math.max(table[i - 1][j], table[i][j - 1])
        }
      }
      expect(same, `${a} | ${b}`).to.equal(table[x.length][y.length])
    }
  })

  it('is quick with long files, also with nothing in common', async function () {
    const long = Array.from(
      { length: 40_000 },
      (_, i) => `Line ${i} of a long thesis, ${i * 7919}`
    )
    const other = long.map((line, i) =>
      i % 400 === 0 ? `${line} changed` : line
    )
    other.splice(20_000, 3, 'put in')
    const started = Date.now()
    const { changed } = await run(long.join('\n'), other.join('\n'))
    expect(changed).to.be.greaterThan(90)
    await run(
      long.slice(0, 15_000).join('\n'),
      Array.from({ length: 15_000 }, (_, i) => `x${i}`).join('\n')
    )
    // the same few lines again and again
    await run(
      Array.from({ length: 8000 }, (_, i) => `a${i % 5}`).join('\n'),
      Array.from({ length: 8000 }, (_, i) => `a${(i * 3) % 7}`).join('\n')
    )
    expect(Date.now() - started).to.be.lessThan(6000)
  })
})

describe('compare files: words', function () {
  const marks = (a: string, b: string, ignoreSpaces = false) => {
    const result = changedWords(a, b, ignoreSpaces)
    const show = (pieces: { text: string; isChanged: boolean }[]) =>
      pieces
        .map(({ text, isChanged }) => (isChanged ? `[${text}]` : text))
        .join('')
    return [show(result.a), show(result.b)]
  }
  it('marks whole words, commands and Hindi', function () {
    expect(marks('the red car', 'the blue car')).to.deep.equal([
      'the [red] car',
      'the [blue] car',
    ])
    expect(marks('\\textbf{x}', '\\textit{x}')).to.deep.equal([
      '[\\textbf]{x}',
      '[\\textit]{x}',
    ])
    expect(marks('मंडी में वर्षा', 'मंडी में बारिश')).to.deep.equal([
      'मंडी में [वर्षा]',
      'मंडी में [बारिश]',
    ])
  })
  it('joins changed words, and leaves spaces out on request', function () {
    expect(marks('a b c d', 'a x y d')[1]).to.equal('a [x y] d')
    expect(marks('a  b', ' a b', true)).to.deep.equal(['a  b', ' a b'])
  })
})

describe('compare files: sentences', function () {
  const texts = (text: string) =>
    sentenceUnits(text).map(({ text, line }) => `${line}: ${text}`)

  it('reads a paragraph as sentences, wherever its lines end', function () {
    expect(
      texts(
        'First one is here. The\nsecond goes\n  on, see Fig. 2. Third!\n\n\nNew one.'
      )
    ).to.deep.equal([
      '1: First one is here.',
      '1: The second goes on, see Fig. 2.',
      '3: Third!',
      '4: ',
      '6: New one.',
    ])
  })

  it('keeps commands, tables, code and comments line by line', function () {
    expect(
      texts(
        '\\section{A. B}\nText. % note. Two\nMore.\n\\begin{tabular}{l}\na. B &\n c\n\\end{tabular}\n\\item One. Two\n\\item Three'
      )
    ).to.deep.equal([
      '1: \\section{A. B}',
      '2: Text.',
      '2: % note.',
      '2: Two',
      '3: More.',
      '4: \\begin{tabular}{l}',
      '5: a. B &',
      '6:  c',
      '7: \\end{tabular}',
      '8: \\item One.',
      '8: Two',
      '9: \\item Three',
    ])
  })

  it('finds no change when only the lines were broken anew', async function () {
    const words =
      'Landslides close the road to Mandi often. They cost time and money, e.g. for buses. We measure rain with a sensor.'
    const a = unitsOf(words, 'sentences', true)
    const b = unitsOf(words.replace(/ (?=\w{5})/g, '\n'), 'sentences', true)
    const { parts } = await compare(a, b)
    expect(parts.every(({ isSame }) => isSame)).to.equal(true)
  })
})
