import { describe, expect, it } from 'vitest'
import { browserName } from '../../../../app/src/Features/User/BrowserName.mjs'

const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

describe('browserName', function () {
  for (const [name, userAgent] of [
    ['Chrome, Windows', WINDOWS],
    ['Edge, Windows', `${WINDOWS} Edg/143.0.0.0`],
    [
      'Chrome, Android',
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
    ],
    [
      'Safari, iPhone',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    ],
    [
      'Firefox, Linux',
      'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0',
    ],
    [undefined, 'curl/8.5.0'],
    [undefined, undefined],
  ]) {
    it(`says ${name} for ${userAgent?.slice(-40)}`, function () {
      expect(browserName(userAgent)).to.equal(name)
    })
  }
})
