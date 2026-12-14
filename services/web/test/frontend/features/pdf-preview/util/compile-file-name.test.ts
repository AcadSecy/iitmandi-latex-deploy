import { expect } from 'chai'
import {
  MAX_COMPILE_FILE_NAME_LENGTH,
  chapterFilePath,
  fileBaseName,
  shortenFileName,
} from '@/features/pdf-preview/util/compile-file-name'

describe('compile file name', function () {
  describe('shortenFileName', function () {
    it('leaves a short name unchanged', function () {
      expect(shortenFileName('main.tex')).to.equal('main.tex')
      const longest = 'a'.repeat(MAX_COMPILE_FILE_NAME_LENGTH - 4) + '.tex'
      expect(shortenFileName(longest)).to.equal(longest)
    })

    it('cuts a 60-character name in the middle, keeping the extension', function () {
      const name =
        'thesis-chapter-on-glacier-melt-in-the-western-himalaya-2.tex'
      expect(name).to.have.length(60)
      const short = shortenFileName(name)
      expect(short).to.equal('thesis-chapt…alaya-2.tex')
      expect(short).to.have.length(MAX_COMPILE_FILE_NAME_LENGTH)
    })

    it('honours a smaller limit', function () {
      expect(shortenFileName('abcdefghij.tex', 9)).to.equal('abcd….tex')
    })
  })

  describe('fileBaseName', function () {
    it('returns the last part of a path', function () {
      expect(fileBaseName('main.tex')).to.equal('main.tex')
      expect(fileBaseName('thesis/chapters/intro.tex')).to.equal('intro.tex')
    })
  })

  describe('chapterFilePath', function () {
    it('adds .tex to the chapter of a main document at the top', function () {
      expect(chapterFilePath('main.tex', 'chapters/intro')).to.equal(
        'chapters/intro.tex'
      )
    })

    it('starts at the folder of a main document in a folder', function () {
      expect(chapterFilePath('thesis/main.tex', 'chapters/intro')).to.equal(
        'thesis/chapters/intro.tex'
      )
    })
  })
})
