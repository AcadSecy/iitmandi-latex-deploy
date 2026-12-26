import { expect } from 'chai'
import { BibtexNameList } from '@shared/bibtex/bibtex-name.mts'
import { generateBaseCitationKey } from '@/features/bibtex/citation-key'

describe('generateBaseCitationKey', function () {
  it('keeps vowel signs, virama and harakat in Hindi and Arabic surnames', function () {
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList('रमेश शर्मा'),
        year: '2026',
      })
    ).to.equal('शर्मा2026')
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList('अजय सक्सेना'),
        year: '2026',
      })
    ).to.equal('सक्सेना2026')
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList('أحمد حَسَن'),
        year: '2026',
      })
    ).to.equal('حَسَن2026')
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList('عمران خان'),
        year: '2026',
      })
    ).to.equal('خان2026')
  })

  it('keeps decomposed Latin accents and rejects mark-only surnames', function () {
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList('Jose\u0301'),
        year: '2024',
      })
    ).to.equal('Jose\u03012024')
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList('\u093e\u094d'),
        year: '2026',
      })
    ).to.equal('')
  })

  it('keeps existing Latin behaviour unchanged', function () {
    expect(
      generateBaseCitationKey({
        authors: new BibtexNameList("Catherine O'Hara"),
        year: '2012',
      })
    ).to.equal('OHara2012')
  })
})
