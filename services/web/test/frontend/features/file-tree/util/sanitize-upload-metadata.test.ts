import { expect } from 'chai'
import { sanitizeUploadMetadata } from '@/features/file-tree/util/sanitize-upload-metadata'

describe('sanitizeUploadMetadata', function () {
  it('joins the letters that macOS splits', function () {
    expect(
      sanitizeUploadMetadata(
        'résumé.png'.normalize('NFD'),
        'Übung/résumé.png'.normalize('NFD')
      )
    ).to.deep.equal({
      name: 'résumé.png'.normalize('NFC'),
      relativePath: 'Übung/résumé.png'.normalize('NFC'),
    })
  })

  it('trims the name and leaves out ".." in the path', function () {
    expect(sanitizeUploadMetadata(' a.tex ', '/b/../c/./a.tex')).to.deep.equal({
      name: 'a.tex',
      relativePath: '/c/a.tex',
    })
  })

  it('trims spaces around folder names in the path', function () {
    expect(
      sanitizeUploadMetadata(' plot 1.PNG ', 'figs / sub /   / .. /plot 1.PNG')
    ).to.deep.equal({
      name: 'plot 1.PNG',
      relativePath: 'figs/plot 1.PNG',
    })
  })
})
