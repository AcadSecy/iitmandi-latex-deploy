import { expect } from 'chai'
import {
  endOfBoxMessage,
  findLuaError,
  getBasename,
  getFileStackAtLine,
  isMissingFileInLog,
  isTexDistroFile,
  removeImageNames,
  splitFilePath,
  stripLogPathPrefix,
  unwrapLogLines,
  wasFileOpenedInLog,
} from '@/ide/log-parser/log-text-utils'

describe('log-text-utils', function () {
  describe('unwrapLogLines', function () {
    it('joins 79-character wrapped lines without joining ellipses or bang errors', function () {
      const full = 'a'.repeat(79)
      const ellipsis = 'b'.repeat(76) + '...'
      const text = [
        `${full}\r\ncontinued`,
        `${ellipsis}\nnext`,
        `${full}\n! Error`,
        'short\nline',
      ].join('\n')
      expect(unwrapLogLines(text)).to.equal(
        [
          `${full}continued`,
          ellipsis,
          'next',
          full,
          '! Error',
          'short',
          'line',
        ].join('\n')
      )
      expect(unwrapLogLines('')).to.equal('')
    })
  })

  describe('path helpers', function () {
    it('strips compile directory prefixes and extracts basenames', function () {
      expect(
        stripLogPathPrefix(
          '/var/lib/compiles/0123456789abcdef01234567/./chapters//intro.tex'
        )
      ).to.equal('chapters/intro.tex')
      expect(
        stripLogPathPrefix(
          'compiles/0123456789abcdef01234567-fedcba9876543210fedcba98/main.tex'
        )
      ).to.equal('main.tex')
      expect(stripLogPathPrefix('/compile/main.tex')).to.equal('main.tex')
      expect(stripLogPathPrefix('./main.tex')).to.equal('main.tex')
      expect(getBasename('chapters/intro.tex')).to.equal('intro.tex')
      expect(getBasename('main.tex')).to.equal('main.tex')
    })

    it('detects TeX distribution files by directory and extension', function () {
      expect(
        isTexDistroFile('/usr/local/texlive/2025/texmf-dist/tex/latex/base.sty')
      ).to.equal(true)
      expect(isTexDistroFile('texmf-local\\tex\\latex\\custom.CLS')).to.equal(
        true
      )
      expect(isTexDistroFile('./chapters/intro.tex')).to.equal(false)
      expect(
        isTexDistroFile('/usr/share/texlive/texmf-dist/fonts/cmr10.tfm')
      ).to.equal(false)
      expect(isTexDistroFile(undefined)).to.equal(false)
    })
  })

  describe('wasFileOpenedInLog and isMissingFileInLog', function () {
    it('matches exact paths or root basenames without matching unrelated folders', function () {
      const log = '(./chapters/intro.tex [1]) (./other/common.tex)'
      expect(wasFileOpenedInLog(log, 'chapters/intro.tex')).to.equal(true)
      expect(wasFileOpenedInLog(log, 'sections/common.tex')).to.equal(false)
      expect(
        wasFileOpenedInLog('(./common.tex)', 'sections/common.tex')
      ).to.equal(true)
      expect(wasFileOpenedInLog('', 'main.tex')).to.equal(false)
    })

    it('detects missing file notices with optional ./ prefix and basename fallback', function () {
      const log = 'No file ./chapters/missing.tex.\nNo file refs.bbl.'
      expect(isMissingFileInLog(log, 'chapters/missing.tex')).to.equal(true)
      expect(isMissingFileInLog(log, 'sub/refs.bbl')).to.equal(true)
      expect(isMissingFileInLog(log, 'other/missing.tex')).to.equal(false)
      expect(isMissingFileInLog(log, 'present.tex')).to.equal(false)
    })
  })

  describe('splitFilePath', function () {
    it('handles spaces, bracketed filenames, and rejects non-paths', function () {
      expect(splitFilePath('not a path')).to.deep.equal([null, 'not a path'])
      expect(splitFilePath('./chapters/chapter (copy).tex [1]')).to.deep.equal([
        './chapters/chapter (copy).tex',
        ' [1]',
      ])
      expect(splitFilePath('./my dir/main.tex rest')).to.deep.equal([
        './my dir/main.tex',
        ' rest',
      ])
      expect(splitFilePath('./chapters/draft (1) (final).tex)')).to.deep.equal([
        './chapters/draft (1) (final).tex',
        ')',
      ])
      expect(splitFilePath('./chapters/a.tex (./b.tex)')).to.deep.equal([
        './chapters/a.tex',
        ' (./b.tex)',
      ])
      expect(splitFilePath('./chapters/a (./b.tex)')).to.deep.equal([
        './chapters/a',
        ' (./b.tex)',
      ])
    })
  })

  describe('endOfBoxMessage and removeImageNames', function () {
    it('stops box messages at blank lines, errors, warnings, or Lua errors', function () {
      const lines = [
        'Overfull \\hbox (5pt too wide) in paragraph at lines 1--2',
        '[]\\OT1/cmr/m/n/10 text with (unmatched paren',
        '',
        './main.tex:3: Undefined control sequence.',
      ]
      expect(endOfBoxMessage(lines, 0)).to.equal(1)

      const noBlank = [
        'Underfull \\vbox (badness 10000)',
        'some box content',
        '[string "x"]:1: boom',
      ]
      expect(endOfBoxMessage(noBlank, 0)).to.equal(1)
    })

    it('removes image logs and pdfTeX file warnings that may hold stray parens', function () {
      expect(
        removeImageNames(
          'pdfTeX warning: pdflatex (file ./figs/plot(1.pdf): PDF inclusion: bad'
        )
      ).to.equal('PDF inclusion: bad')
      expect(
        removeImageNames('before <./figs/img(1.png> after <./figs/cut(')
      ).to.equal('before  after ')
      expect(removeImageNames('system(ls)...executed ok')).to.equal(
        'executed ok'
      )
    })
  })

  describe('findLuaError', function () {
    it('extracts file and line for a project Lua file without including an opening paren', function () {
      const lines = [
        '(./helper.lua:12: attempt to index a nil value',
        'stack traceback:',
        '\t./helper.lua:12: in main chunk',
        'l.5 \\directlua{require("helper")}',
        'remainder of this lua chunk will be ignored.',
      ]
      const err = findLuaError(lines, 0)
      expect(err).to.deep.equal({
        before: '(',
        message: 'Lua error: attempt to index a nil value',
        file: './helper.lua',
        line: 12,
        end: 4,
      })
    })

    it('extracts command-source Lua errors and ignores package or incomplete errors', function () {
      const cmdLines = [
        '(./main.tex [1] [\\directlua]:3: syntax error:',
        'l.10 \\directlua{bad}',
        'remainder of this lua chunk will be ignored.',
      ]
      expect(findLuaError(cmdLines, 0)).to.deep.equal({
        before: '(./main.tex [1] ',
        message: 'Lua error: syntax error',
        end: 2,
      })

      const pkgLines = [
        '/usr/local/texlive/texmf/pkg.lua:9: boom',
        'l.1 \\foo',
        'remainder of this lua chunk will be ignored.',
      ]
      expect(findLuaError(pkgLines, 0)).to.deep.equal({
        before: '',
        message: 'Lua error: boom',
        end: 2,
      })

      const withBang = [
        '[string "x"]:1: bad',
        '! TeX error',
        'l.1 \\foo',
        'remainder of this lua chunk will be ignored.',
      ]
      expect(findLuaError(withBang, 0)).to.equal(null)
    })

    it('strips arbitrary prefixes before Lua file paths and rejects distro paths behind parens', function () {
      const tail = ['l.1 \\foo', 'remainder of this lua chunk will be ignored.']
      expect(
        findLuaError(['text (./helper.lua:12: boom', ...tail], 0)
      ).to.deep.equal({
        before: 'text (',
        message: 'Lua error: boom',
        file: './helper.lua',
        line: 12,
        end: 2,
      })
      expect(
        findLuaError(['(/usr/share/texlive/pkg.lua:12: boom', ...tail], 0)
      ).to.deep.equal({
        before: '(',
        message: 'Lua error: boom',
        end: 2,
      })
      expect(
        findLuaError(['(...cut/pkg.lua:12: boom', ...tail], 0)
      ).to.deep.equal({
        before: '(',
        message: 'Lua error: boom',
        end: 2,
      })
      expect(
        findLuaError(['(./अध्याय/सहायक.lua:7: error', ...tail], 0)
      ).to.deep.equal({
        before: '(',
        message: 'Lua error: error',
        file: './अध्याय/सहायक.lua',
        line: 7,
        end: 2,
      })
    })
  })

  describe('getFileStackAtLine', function () {
    it('tracks open files while ignoring box text, image names, and Lua errors', function () {
      const lines = [
        '(./main.tex',
        'Overfull \\hbox (1pt too wide)',
        'text with ((( unmatched parens',
        '',
        '(./chapters/one.tex <./figs/bad(1.png>',
        'text (in parens)',
        ')',
        '(./helper.lua:4: oops',
        'l.8 \\foo',
        'remainder of this lua chunk will be ignored.',
        'target line',
      ]
      expect(getFileStackAtLine(lines, 10)).to.deep.equal(['./main.tex'])
      expect(getFileStackAtLine(lines, 6)).to.deep.equal([
        './main.tex',
        './chapters/one.tex',
      ])
    })

    it('handles empty, Hindi, and very long lines without stalling', function () {
      expect(getFileStackAtLine([], 5)).to.deep.equal([])
      expect(splitFilePath('./अध्याय/पाठ (नया).tex [2]')).to.deep.equal([
        './अध्याय/पाठ (नया).tex',
        ' [2]',
      ])
      const longLine = 'a'.repeat(50_000) + ' (./x.lua:1: err'
      expect(
        findLuaError(
          [longLine, 'l.1 x', 'remainder of this lua chunk will be ignored.'],
          0
        )?.file
      ).to.equal('./x.lua')
    })

    it('reuses state forward and resets when asked for an earlier line', function () {
      const lines = [
        '(./main.tex',
        'Overfull \\hbox (1pt too wide)',
        'text with ((( unmatched parens',
        '',
        '(./chapters/one.tex',
        'body',
        ')',
        '(./helper.lua:4: oops',
        'l.8 \\foo',
        'remainder of this lua chunk will be ignored.',
        '(./chapters/two.tex',
        'target',
      ]
      const state = { fileStack: [], openParens: 0, lineIndex: 0 }
      expect(getFileStackAtLine(lines, 5, state)).to.deep.equal([
        './main.tex',
        './chapters/one.tex',
      ])
      expect(getFileStackAtLine(lines, 11, state)).to.deep.equal([
        './main.tex',
        './chapters/two.tex',
      ])
      expect(getFileStackAtLine(lines, 5, state)).to.deep.equal(
        getFileStackAtLine(lines, 5)
      )
      expect(getFileStackAtLine(lines, 3, state)).to.deep.equal(
        getFileStackAtLine(lines, 3)
      )
    })
  })
})
