import { describe, expect, it } from 'vitest'
import {
  COMPILE_LOG_ALIAS,
  COMPILE_LOG_FILE,
  getPublicOutputFilename,
  resolveOutputFilename,
  rewriteOutputFilePathname,
} from '../../../../app/src/Features/Compile/ClsiURLHelpers.mjs'

describe('ClsiURLHelpers', function () {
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
