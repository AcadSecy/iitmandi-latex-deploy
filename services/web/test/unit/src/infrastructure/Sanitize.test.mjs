import { describe, expect, it } from 'vitest'
import {
  hasStrayInvisibleCharacters,
  sanitizeControlCharacters,
  sanitizeName,
} from '../../../../app/src/infrastructure/Sanitize.mjs'

const NEEDED = {
  'a joined Hindi letter': 'श्‍री',
  'a half letter at the end of a Hindi word': 'क्‍ष क्‍',
  'a Malayalam letter with a joiner': 'അവന്‍',
  'a Bengali letter with a joiner': 'র‍্যাম',
  'a Persian word with a non-joiner': 'می‌خواهم',
  'a scientist emoji': 'Team 👩‍🔬',
  'a family emoji': '👨‍👩‍👧',
  'an emoji with a skin colour': '👩🏽‍💻 Asha',
}

const STRAY = {
  'a zero-width space': ['Asha\u200bRani', 'AshaRani'],
  'a joiner between Latin letters': ['ad\u200dmin', 'admin'],
  'a non-joiner between Latin letters': ['ad\u200cmin', 'admin'],
  'a second joiner after a needed one': ['क्‍\u200dष', 'क्‍ष'],
  'a byte order mark': ['\ufeffAsha', 'Asha'],
  'a tab': ['Asha\tRani', 'Asha Rani'],
  'a line break': ['Asha\r\nRani', 'Asha Rani'],
  'a control character': ['Asha\u0007', 'Asha'],
}

describe('Names', function () {
  for (const [what, name] of Object.entries(NEEDED)) {
    it(`keeps ${what}`, function () {
      expect(sanitizeName(name)).to.equal(name)
      expect(hasStrayInvisibleCharacters(name)).to.equal(false)
    })
  }

  for (const [what, [name, clean]] of Object.entries(STRAY)) {
    it(`takes out ${what}`, function () {
      expect(sanitizeName(name)).to.equal(clean)
      expect(hasStrayInvisibleCharacters(name)).to.equal(true)
    })
  }

  it('leaves passwords as they were read before', function () {
    expect(sanitizeControlCharacters('क्‍ष')).to.equal('क्\\u200dष')
  })
})
