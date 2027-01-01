import { expect } from 'chai'
import {
  argumentAt,
  groupEnd,
  maskLatex,
  readText,
  withoutDefinitions,
} from '../../frontend/js/document-text'
import { project } from './samples'

const mask = (text: string) => maskLatex(text).text

describe('ready to submit: the text of the document', function () {
  it('keeps the length and the line breaks', function () {
    const source =
      'a % b\n\\begin{verbatim}\nx % y\n\\end{verbatim}\n\\verb|%| c\\% d'
    const { text, comments } = maskLatex(source)
    expect(text).to.have.length(source.length)
    expect(text.split('\n')).to.have.length(source.split('\n').length)
    expect(text).to.contain('c\\% d')
    expect(text).not.to.contain('x')
    expect(comments).to.deep.equal([{ pos: 2, text: ' b' }])
  })

  it('leaves out what LaTeX does not read', function () {
    expect(mask('a\\iffalse b \\ifx c \\fi d \\else e \\fi f')).to.match(
      /^a\s+ e \\fi f$/
    )
    expect(mask('\\begin{comment}a\\end{comment}b').trim()).to.equal('b')
    expect(mask('a\\end{document}b % TODO').trim()).to.equal('a\\end{document}')
    expect(mask('\\url{http://a/%20b} c')).to.match(/^\\url\{\s+\} c$/)
    expect(mask('\\href{http://a/50%}{text} c')).to.contain('{text} c')
    expect(mask('\\lstinline[language=C]{a % b} c')).to.match(/\} c$| c$/)
    expect(mask('\\mintinline{c}|a % b| c')).to.match(/ c$/)
  })

  it('is not thrown off by text that is not finished', function () {
    for (const text of [
      '\\verb',
      '\\verb|abc',
      '\\begin{verbatim} a',
      '\\url{a',
      '\\iffalse a',
      '\\',
      '\\begin',
      '\\newcommand{\\a',
      '{'.repeat(5000),
    ]) {
      expect(mask(text)).to.have.length(text.length)
      expect(withoutDefinitions(text)).to.have.length(text.length)
    }
  })

  it('reads groups and arguments', function () {
    expect(groupEnd('{a{b}\\}c}d', 0)).to.equal(9)
    expect(groupEnd('[a]{]}]', 0, '[', ']')).to.equal(3)
    expect(groupEnd('{a', 0)).to.equal(-1)
    expect(argumentAt('\\x [o] {a}', 2)?.text).to.equal('a')
    expect(argumentAt('*{a}', 0)?.text).to.equal('a')
    expect(argumentAt(' b', 0)).to.equal(null)
  })

  it('blanks out definitions only', function () {
    const gone = (text: string) => withoutDefinitions(text).trim()
    expect(gone('\\newcommand{\\f}[1]{\\ref{#1}} a')).to.equal('a')
    expect(gone('\\renewcommand*\\f{b} a')).to.equal('a')
    expect(gone('\\newenvironment{e}[1]{b}{c} a')).to.equal('a')
    expect(gone('\\def\\f#1{b} a')).to.equal('a')
    expect(gone('\\NewDocumentCommand{\\f}{m}{b} a')).to.equal('a')
    expect(gone('\\f{b} a')).to.equal('\\f{b} a')
  })

  it('follows the files and leads back to them', async function () {
    const { files } = project({
      'thesis/main.tex':
        '\\documentclass{report}\n\\input{../shared/defs}\n\\begin{document}\nOne\n\\include{ch/a}\nFour\n\\end{document}',
      'shared/defs.tex': '\\newcommand{\\x}{y}\n% TODO in a file\n',
      'thesis/ch/a.tex': 'Two\n\\input{b}\n\\input main\n',
      'thesis/ch/b.tex':
        '\\documentclass{subfiles}\\begin{document}\nThree\n\\end{document} gone',
    })
    const doc = (await readText(files, 'thesis/main.tex'))!
    const words = doc.text.match(/One|Two|Three|Four|gone/g)
    expect(words).to.deep.equal(['One', 'Two', 'Three', 'Four'])
    expect(doc.placeAt(doc.text.indexOf('Three'))).to.deep.equal({
      path: 'thesis/ch/b.tex',
      line: 2,
    })
    expect(doc.placeAt(doc.text.indexOf('Four'))).to.deep.equal({
      path: 'thesis/main.tex',
      line: 6,
    })
    expect(doc.text.slice(doc.bodyStart).trim().startsWith('One')).to.equal(
      true
    )
    expect(doc.remarks).to.deep.equal([
      { text: ' TODO in a file', place: { path: 'shared/defs.tex', line: 2 } },
    ])
    expect(doc.parts).to.deep.equal(['ch/a'])
  })

  it('names the chapters that are not there', async function () {
    const { files } = project({
      'main.tex':
        '\\documentclass{report}\\begin{document}\n\\include{gone}\n\\input{ch/lost}\n\\input{glyphtounicode}\n\\end{document}',
    })
    const doc = (await readText(files, 'main.tex'))!
    expect(doc.missingParts.map(part => part.name)).to.deep.equal([
      'gone',
      'ch/lost',
    ])
  })

  it('stops at files that read each other, and without a main file', async function () {
    const round = project({
      'main.tex': '\\documentclass{a}\\begin{document}\\input{b}\\input{b}',
      'b.tex': 'b \\input{main} \\input{b}',
    })
    expect((await readText(round.files, null))!.text).to.contain('b ')
    expect(await readText(project({ 'a.tex': 'a' }).files, null)).to.equal(null)
  })
})
