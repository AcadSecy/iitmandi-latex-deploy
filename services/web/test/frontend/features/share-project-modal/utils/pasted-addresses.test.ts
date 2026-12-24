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
  ]

  for (const [name, text, addresses] of cases) {
    it(`reads ${name}`, function () {
      expect(pastedAddresses(text)).to.deep.equal(addresses)
    })
  }
})
