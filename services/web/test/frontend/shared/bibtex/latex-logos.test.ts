import { expect } from 'chai'
import { BibtexFieldValue } from '../../../../shared/bibtex/bibtex-field-value.mts'

const shown = (title: string) =>
  BibtexFieldValue.fromEditableString(title).toDisplayString()

describe('logos in a reference title', function () {
  for (const [title, expected] of [
    ['The {\\TeX}book', 'The TeXbook'],
    [
      '{\\LaTeX}: A Document Preparation System',
      'LaTeX: A Document Preparation System',
    ],
    ['Using {\\BibTeX} and {\\XeTeX}', 'Using BibTeX and XeTeX'],
    ['Stra{\\ss}e and {\\alpha}', 'Straße and α'],
  ]) {
    it(`shows ${expected}`, function () {
      expect(shown(title)).to.equal(expected)
    })
  }
})
