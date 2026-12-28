import { expect } from 'chai'
import {
  DOCUMENT_METADATA_LINE,
  documentMetadataInsertion,
} from '../../frontend/js/document-metadata'

function apply(text: string) {
  const result = documentMetadataInsertion(text)
  if (result.status !== 'insert') {
    throw new Error(`expected an insertion, got ${result.status}`)
  }
  const { from, to, insert } = result.change
  return text.slice(0, from) + insert + text.slice(to)
}

const article = [
  '\\documentclass{article}',
  '\\usepackage{graphicx}',
  '\\begin{document}',
  'Hello',
  '\\end{document}',
  '',
].join('\n')

describe('documentMetadataInsertion', function () {
  it('asks for a tagged PDF in a conservative, documented way', function () {
    expect(DOCUMENT_METADATA_LINE).to.equal(
      '\\DocumentMetadata{lang=en, pdfversion=2.0, pdfstandard=ua-2, tagging=on}'
    )
  })

  it('adds the line at the very top, before \\documentclass', function () {
    expect(documentMetadataInsertion(article)).to.deep.equal({
      status: 'insert',
      change: { from: 0, to: 0, insert: `${DOCUMENT_METADATA_LINE}\n` },
    })
    expect(apply(article)).to.equal(`${DOCUMENT_METADATA_LINE}\n${article}`)
  })

  it('leaves presentations alone, which would no longer compile', function () {
    for (const documentClass of [
      '\\documentclass{beamer}',
      '\\documentclass[aspectratio=169, 11pt]{beamer}',
      '\\documentclass[\n  11pt, % the size\n] {beamer}',
    ]) {
      expect(
        documentMetadataInsertion(
          article.replace('\\documentclass{article}', documentClass)
        ).status
      ).to.equal('beamer')
    }
    expect(
      documentMetadataInsertion(
        article.replace('{article}', '[beamer]{standalone}')
      ).status
    ).to.equal('insert')
  })

  it('adds the line only once', function () {
    const once = apply(article)
    expect(documentMetadataInsertion(once)).to.deep.equal({
      status: 'present',
    })
    expect(once.split('\\DocumentMetadata').length - 1).to.equal(1)
  })

  it('keeps an existing \\DocumentMetadata with other options', function () {
    const text = `\\DocumentMetadata{testphase=latest}\n${article}`
    expect(documentMetadataInsertion(text)).to.deep.equal({
      status: 'present',
    })
    const spaced = `% thesis\n\n  \\DocumentMetadata\n  {\n    lang=en-IN,\n  }\n${article}`
    expect(documentMetadataInsertion(spaced)).to.deep.equal({
      status: 'present',
    })
  })

  it('goes above comments and \\RequirePackage lines', function () {
    const text = `% My thesis\n\\RequirePackage{fix-cm}\n${article}`
    expect(apply(text)).to.equal(`${DOCUMENT_METADATA_LINE}\n${text}`)
  })

  it('stays below "% !TeX" lines, which editors read from the top', function () {
    const magic = '% !TeX program = lualatex\n%!TEX encoding = UTF-8\n'
    expect(apply(`${magic}${article}`)).to.equal(
      `${magic}${DOCUMENT_METADATA_LINE}\n${article}`
    )
    const after = `% !TeX program = lualatex\n% My thesis\n${article}`
    expect(apply(after)).to.equal(
      `% !TeX program = lualatex\n${DOCUMENT_METADATA_LINE}\n% My thesis\n${article}`
    )
  })

  it('stays below a byte order mark', function () {
    const bom = String.fromCharCode(0xfeff)
    expect(apply(`${bom}${article}`)).to.equal(
      `${bom}${DOCUMENT_METADATA_LINE}\n${article}`
    )
  })

  it('ignores a \\DocumentMetadata that is commented out', function () {
    for (const text of [
      `% \\DocumentMetadata{lang=en}\n${article}`,
      `\\documentclass{article} % \\DocumentMetadata{lang=en}\n\\begin{document}\n\\end{document}`,
      `\\documentclass{article}\\\\%\\DocumentMetadata\n\\begin{document}\n\\end{document}`,
    ]) {
      expect(documentMetadataInsertion(text).status, text).to.equal('insert')
    }
  })

  it('counts a \\DocumentMetadata after an escaped percent sign', function () {
    const text = `\\newcommand{\\pct}{\\%}\\DocumentMetadata{}\n${article}`
    expect(documentMetadataInsertion(text).status).to.equal('present')
  })

  it('ignores \\DocumentMetadata in the document body', function () {
    const text = article.replace(
      'Hello',
      '\\begin{verbatim}\n\\DocumentMetadata{lang=en}\n\\end{verbatim}'
    )
    expect(apply(text)).to.equal(`${DOCUMENT_METADATA_LINE}\n${text}`)
  })

  it('changes nothing in a file without \\documentclass', function () {
    for (const text of [
      '',
      '\\section{Introduction}\nSome text.\n',
      '% \\documentclass{article}\n\\section{Introduction}\n',
      '\\documentclassx{article}\n',
    ]) {
      expect(documentMetadataInsertion(text), text).to.deep.equal({
        status: 'no-documentclass',
      })
    }
  })
})
