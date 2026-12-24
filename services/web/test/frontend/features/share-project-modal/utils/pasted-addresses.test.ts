import { expect } from 'chai'
import { pastedAddresses } from '@/features/share-project-modal/utils/pasted-addresses'

describe('pastedAddresses', function () {
  const cases: [string, string, string[]][] = [
    ['one address', 'a@example.com', ['a@example.com']],
    [
      'commas, semicolons, spaces and lines',
      'a@example.com, b@example.com;c@example.com d@example.com\r\ne@example.com\n',
      [
        'a@example.com',
        'b@example.com',
        'c@example.com',
        'd@example.com',
        'e@example.com',
      ],
    ],
    [
      'names as mail programs give them',
      '"Rao, Asha" <asha@example.com>, Ravi K <ravi@example.com>; <mailto:x@example.com>',
      ['asha@example.com', 'ravi@example.com', 'x@example.com'],
    ],
    [
      'names with addresses and only spaces between them',
      'Asha Rao <asha@example.com> Ravi K <ravi@example.com>',
      ['asha@example.com', 'ravi@example.com'],
    ],
    [
      'a name that is an address too',
      'asha@example.com <asha@example.com>',
      ['asha@example.com'],
    ],
    [
      'a sentence',
      'Please add asha@example.com and (ravi@example.com).',
      ['asha@example.com', 'ravi@example.com'],
    ],
    ['a link', 'mailto:asha@example.com', ['asha@example.com']],
    [
      'the same address in capitals',
      'asha@example.com, ASHA@EXAMPLE.COM',
      ['asha@example.com'],
    ],
    ['an unfinished address, to be corrected', 'asha@', ['asha@']],
    [
      'an address with an apostrophe',
      "o'neil@example.com",
      ["o'neil@example.com"],
    ],
    ['no address', 'b23001, Asha Rao', []],
    [
      'mixed bracketed and bare addresses on the same line',
      'ravi@example.com Asha Rao <asha@example.com> (cc: meera@example.com)',
      ['ravi@example.com', 'asha@example.com', 'meera@example.com'],
    ],
    [
      'Hindi names with brackets',
      'आशा राव <asha@iitmandi.ac.in>; रवि कुमार <ravi@students.iitmandi.ac.in>',
      ['asha@iitmandi.ac.in', 'ravi@students.iitmandi.ac.in'],
    ],
    [
      'a Hindi sentence ending with a danda',
      'कृपया जोड़ें asha@iitmandi.ac.in।',
      ['asha@iitmandi.ac.in'],
    ],
    [
      'standalone @ and @mentions ignored while keeping real addresses',
      'Meeting @ 3pm with @asha and asha@example.com',
      ['asha@example.com'],
    ],
    [
      'the same address with a zero-width space',
      'asha@example.com\u200b, ASHA@EXAMPLE.COM',
      ['asha@example.com'],
    ],
  ]

  for (const [name, text, addresses] of cases) {
    it(`reads ${name}`, function () {
      expect(pastedAddresses(text)).to.deep.equal(addresses)
    })
  }

  it('reads 200 addresses with names, Hindi names, duplicates and a wrong one', function () {
    const entries = Array.from(
      { length: 199 },
      (_, i) =>
        `${i % 2 === 0 ? 'आशा राव' : 'Ravi K'} <b23${String(i).padStart(3, '0')}@students.iitmandi.ac.in>`
    )
    entries.push('b23000@students.iitmandi.ac.in', 'wrong@')
    const result = pastedAddresses(entries.join(';\n'))
    expect(result).to.have.length(200)
    expect(result[0]).to.equal('b23000@students.iitmandi.ac.in')
    expect(result[198]).to.equal('b23198@students.iitmandi.ac.in')
    expect(result[199]).to.equal('wrong@')
  })

  it('handles a long unclosed angle bracket without hanging', function () {
    const start = Date.now()
    const result = pastedAddresses('<' + 'a@'.repeat(5000) + 'x')
    expect(result).to.have.length(1)
    expect(Date.now() - start).to.be.lessThan(200)
  })
})
