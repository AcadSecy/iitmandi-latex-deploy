import { describe, expect, it } from 'vitest'
import {
  COMPILE_LOG_ALIAS,
  COMPILE_LOG_FILE,
  getOutputFileURL,
  getPublicOutputFilename,
  resolveOutputFilename,
  rewriteOutputFilePathname,
} from '../../../../app/src/Features/Compile/ClsiURLHelpers.mjs'

describe('ClsiURLHelpers', function () {
  describe('getOutputFileURL', function () {
    it('percent-encodes spaces, Hindi letters and URL delimiters per path segment', function () {
      const url = getOutputFileURL(
        '0123456789abcdef01234567',
        'abcdef0123456789abcdef01',
        '1950abcd-0123456789abcdef',
        'मेरा लेख/chapter #1?v=100%.blg',
        undefined
      )
      expect(url.pathname).to.equal(
        `/project/0123456789abcdef01234567/user/abcdef0123456789abcdef01/build/1950abcd-0123456789abcdef/output/${encodeURIComponent('मेरा लेख')}/${encodeURIComponent('chapter #1?v=100%.blg')}`
      )
    })
  })

  describe('rewriteOutputFilePathname', function () {
    it('rewrites output.log pathname suffixes to compile-log', function () {
      expect(
        rewriteOutputFilePathname(
          COMPILE_LOG_FILE,
          '/project/abc/build/1-2/output/output.log'
        )
      ).to.equal('/project/abc/build/1-2/compile-log')

      expect(
        rewriteOutputFilePathname(
          COMPILE_LOG_FILE,
          '/project/abc/user/def/build/1-2/output/output.log'
        )
      ).to.equal('/project/abc/user/def/build/1-2/compile-log')
    })

    it('leaves other paths and non-matching pathnames unchanged', function () {
      expect(
        rewriteOutputFilePathname(
          'output.pdf',
          '/project/abc/build/1-2/output/output.pdf'
        )
      ).to.equal('/project/abc/build/1-2/output/output.pdf')

      expect(
        rewriteOutputFilePathname(
          'nested/output.log',
          '/project/abc/build/1-2/output/nested/output.log'
        )
      ).to.equal('/project/abc/build/1-2/output/nested/output.log')

      expect(
        rewriteOutputFilePathname(
          COMPILE_LOG_FILE,
          '/project/abc/build/1-2/compile-log'
        )
      ).to.equal('/project/abc/build/1-2/compile-log')
    })
  })

  describe('getPublicOutputFilename', function () {
    it('maps output.log to compile-log and preserves other filenames', function () {
      expect(getPublicOutputFilename('output.log')).to.equal(COMPILE_LOG_ALIAS)
      expect(getPublicOutputFilename('output.pdf')).to.equal('output.pdf')
      expect(getPublicOutputFilename('nested/output.log')).to.equal(
        'nested/output.log'
      )
    })
  })

  describe('resolveOutputFilename', function () {
    it('maps compile-log back to output.log and preserves other filenames', function () {
      expect(resolveOutputFilename(COMPILE_LOG_ALIAS)).to.equal(
        COMPILE_LOG_FILE
      )
      expect(resolveOutputFilename('output.log')).to.equal('output.log')
      expect(resolveOutputFilename('output.pdf')).to.equal('output.pdf')
    })
  })
})
