import { expect } from 'chai'
import { LANGUAGES, type LanguageId } from '../../frontend/js/languages'
import {
  languageChanges,
  planLanguage,
  type Options,
} from '../../frontend/js/plan-language'
import { changeList, commandsOf } from '../../frontend/js/preamble-scan'

const main = (preamble = '', documentClass = '\\documentclass{article}') =>
  `${documentClass}\n${preamble}\\begin{document}\nHello.\n\\end{document}\n`

const plan = (
  doc: string,
  id: LanguageId,
  compiler = 'pdflatex',
  more: Partial<Options> = {}
) => planLanguage(doc, id, { compiler, whole: false, ...more })!

const write = (
  doc: string,
  id: LanguageId,
  compiler?: string,
  more?: Partial<Options>
) => {
  const found = plan(doc, id, compiler, more)
  const { changes } = languageChanges(doc, id, found, doc.indexOf('Hello.') + 6)
  return [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )
}

describe('another language: the lines for it', function () {
  it('keeps preamble changes separate from the sample on a one-line document', function () {
    const doc = '\\documentclass{article}\\begin{document}Hello.\\end{document}'
    const planForFrench = plan(doc, 'french')
    const { changes } = languageChanges(
      doc,
      'french',
      planForFrench,
      doc.indexOf('Hello.') + 3
    )
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(
      changes.slice(0, -1).every(change => change.to <= bodyStart)
    ).to.equal(true)
    expect(write(doc, 'french')).to.include('Hello.\n\\foreignlanguage{french}')
  })

  it('writes an Indian script with polyglossia, after the class', function () {
    expect(write(main('\\usepackage{hyperref}\n'), 'tamil')).to.equal(
      '\\documentclass{article}\n' +
        '\\usepackage{polyglossia}\n' +
        '\\setotherlanguage{tamil}\n' +
        '\\newfontfamily\\tamilfont[Script=Tamil]{Noto Serif Tamil}\n' +
        '\\usepackage{hyperref}\n' +
        '\\begin{document}\nHello.\n' +
        '\\texttamil{இது தமிழில் எழுதப்பட்ட ஒரு வரி.}\n' +
        '\\end{document}\n'
    )
    expect(plan(main(), 'tamil').compiler).to.equal('switches')
  })

  it('takes the lines of the Hindi tool, and shares its font', function () {
    const hindi = write(main(), 'hindi')
    expect(hindi).to.include('\\newfontfamily\\devanagarifont')
    const both = write(hindi, 'marathi')
    expect(both.match(/\\newfontfamily/g)).to.have.length(1)
    expect(both).to.include('\\setotherlanguage{marathi}')
    expect(both).to.include('\\textmarathi{ही')
  })

  it('goes without polyglossia where babel is there', function () {
    const text = write(main('\\usepackage[english]{babel}\n'), 'telugu')
    expect(text).not.to.include('polyglossia')
    expect(text).to.include('\\newcommand{\\texttelugu}[1]{{\\telugufont #1}}')
  })

  it('asks LuaLaTeX for the renderer that joins the letters', function () {
    expect(plan(main(), 'malayalam', 'lualatex').lines.join('\n')).to.include(
      'Renderer=HarfBuzz'
    )
    expect(
      plan(main(), 'malayalam', 'xelatex').lines.join('\n')
    ).not.to.include('Renderer')
  })

  it('sets Urdu and Arabic from right to left', function () {
    const text = write(write(main(), 'urdu'), 'arabic')
    expect(text.match(/\\TeXXeTstate=1/g)).to.have.length(1)
    expect(text).to.include('{{\\urdufont\\beginR #1\\endR}}')
    const lua = plan(main(), 'arabic', 'lualatex')
    expect(lua.lines).to.include('\\usepackage[bidi=basic,english]{babel}')
    expect(
      plan(main('\\usepackage[british]{babel}\n'), 'arabic', 'lualatex').lines
    ).to.include('\\usepackage[bidi=basic,british]{babel}')
    expect(
      plan(main('\\usepackage{polyglossia}\n'), 'arabic', 'lualatex').blocked
    ).to.equal('right-to-left')
  })

  it('adds a European language to babel and keeps the main one', function () {
    expect(plan(main(), 'german').lines).to.deep.equal([
      '\\usepackage[T1]{fontenc}',
      '\\usepackage{lmodern}',
      '\\usepackage[ngerman,english]{babel}',
    ])
    expect(
      plan(
        main('\\usepackage[T1]{fontenc}\n\\usepackage[british]{babel}\n'),
        'french'
      ).lines
    ).to.deep.equal(['\\usepackage[french,british]{babel}'])
    // the class has the language, and babel none of its own
    expect(
      plan(
        main('\\usepackage{babel}\n', '\\documentclass[ngerman]{article}'),
        'french'
      ).lines
    ).to.include('\\usepackage[french,main=ngerman]{babel}')
  })

  it('makes it the language of the document', function () {
    const whole = { whole: true }
    expect(
      plan(main('\\usepackage[T1]{fontenc}\n'), 'french', 'pdflatex', whole)
        .lines
    ).to.deep.equal(['\\usepackage[english,french]{babel}'])
    const now = main(
      '\\usepackage[T1]{fontenc}\n\\usepackage[french,main=english]{babel}\n'
    )
    const found = plan(now, 'french', 'pdflatex', whole)
    expect(found.lines).to.deep.equal(['\\usepackage[english,french]{babel}'])
    expect(found.wrap.open).to.equal('')
    expect(plan(found.text, 'french').state).to.equal('ready')
    // only the European languages
    expect(plan(main(), 'tamil', 'pdflatex', whole).whole).to.equal(false)
  })

  it('loads the letters of Russian and Greek', function () {
    expect(
      plan(
        main('\\usepackage[T1]{fontenc}\n\\usepackage{lmodern}\n'),
        'russian'
      ).lines
    ).to.deep.equal([
      '\\usepackage[T2A,T1]{fontenc}',
      '\\usepackage[russian,english]{babel}',
      '\\DeclareFontFamilySubstitution{T2A}{lmr}{cmr}',
    ])
    expect(
      plan(main('\\usepackage{newtxtext}\n'), 'greek').lines.at(-1)
    ).to.equal('\\AtBeginDocument{\\DeclareTextSymbol{\\textnu}{LGR}{110}}')
    expect(plan(main(), 'greek', 'xelatex').lines[1]).to.match(
      /^\\babelfont\[greek\]\{rm\}\[.*\]\{cmunrm\}$/
    )
  })

  it('prints Chinese and Japanese, one after the other', function () {
    const chinese = write(main(), 'chinese')
    expect(chinese).to.include('\n这是一行用中文写的文字。\n')
    const both = write(chinese, 'japanese')
    expect(both.match(/\\usepackage\{xeCJK\}/g)).to.have.length(1)
    expect(both).to.include('\\newCJKfontfamily\\japanesefont')
    expect(both).to.include('{\\japanesefont これは')
    expect(plan(main(), 'japanese', 'lualatex').lines[0]).to.equal(
      '\\usepackage{luatexja-fontspec}'
    )
  })

  it('never writes anything twice', function () {
    for (const compiler of ['pdflatex', 'xelatex', 'lualatex']) {
      for (const { id } of LANGUAGES) {
        for (const whole of [false, true]) {
          const first = plan(main(), id, compiler, { whole })
          const again = plan(first.text, id, compiler, { whole })
          const where = `${id} ${compiler} ${whole}`
          expect(again.state, where).to.equal('ready')
          expect(again.wrap, where).to.deep.equal(first.wrap)
          expect(again.text, where).to.equal(first.text)
        }
      }
    }
  })

  it('takes all languages in one document', function () {
    let doc = main()
    for (const { id } of LANGUAGES) doc = write(doc, id, 'xelatex')
    for (const { id, sample } of LANGUAGES) {
      expect(doc).to.include(sample)
      expect(plan(doc, id, 'xelatex').state, id).to.equal('ready')
    }
    expect(doc.match(/\\usepackage\{polyglossia\}/g)).to.have.length(1)
  })

  it('ignores comments and literal text', function () {
    const doc = main(
      '% \\usepackage[german]{babel}\n% \\setotherlanguage{tamil}\n'
    )
    expect(plan(doc, 'german').state).to.equal('add')
    expect(plan(doc, 'tamil').state).to.equal('add')
  })

  it('sees what other files of the project load', function () {
    const doc = main('\\input{setup}\n')
    const preamble = `${doc.split('\\begin')[0]}\n\\usepackage[english]{babel}\n`
    expect(plan(doc, 'french', 'pdflatex', { preamble }).blocked).to.equal(
      'babel-elsewhere'
    )
    const withHindi =
      '\\usepackage{polyglossia}\n\\setotherlanguage{hindi}\n' +
      '\\newfontfamily\\devanagarifont{Noto Serif Devanagari}\n'
    expect(
      plan(doc, 'marathi', 'pdflatex', { preamble: withHindi }).lines
    ).to.deep.equal(['\\setotherlanguage{marathi}'])
  })

  it('leaves options with comments alone', function () {
    const doc = main('\\usepackage[%\n  english, % main\n]{babel}\n')
    expect(plan(doc, 'french').blocked).to.equal('options-with-comments')
  })

  it('goes before newtxtext, which hides fonts from fontspec', function () {
    const text = plan(
      main('\\usepackage{newtxtext}\n\\usepackage{fontspec}\n'),
      'gujarati',
      'xelatex'
    ).text
    expect(text.indexOf('gujaratifont')).to.be.lessThan(
      text.indexOf('newtxtext')
    )
  })

  it('tells about a compiler that cannot print it', function () {
    expect(plan(main(), 'tamil', 'latex').compiler).to.equal('no')
    expect(
      plan(`% !TEX program = pdflatex\n${main()}`, 'tamil').compiler
    ).to.equal('named')
    expect(plan(main(), 'tamil', 'xelatex').compiler).to.equal('yes')
    expect(plan(main(), 'german').compiler).to.equal('yes')
  })

  it('has nothing for a file without a preamble', function () {
    expect(
      planLanguage('\\chapter{One}', 'tamil', {
        compiler: 'pdflatex',
        whole: false,
      })
    ).to.equal(null)
  })
})

describe('another language: reading a preamble', function () {
  it('finds commands with options before and after', function () {
    const [first, second] = commandsOf(
      '\\usepackage[a, b={c,d}]{one} \\newfontfamily\\x[Script=Tamil]{Noto}'
    )
    expect(first.options?.text).to.equal('a, b={c,d}')
    expect(first.args).to.deep.equal(['one'])
    expect(second.args).to.deep.equal(['\\x', 'Noto'])
    expect(second.options?.text).to.equal('Script=Tamil')
  })

  it('does not look inside definitions', function () {
    expect(
      commandsOf('\\newcommand{\\x}{\\usepackage{y}}').map(({ name }) => name)
    ).to.deep.equal(['newcommand'])
  })

  it('changes a list and keeps its comments', function () {
    const list = '\n  12pt, % large\n  oneside,\n  a4paper % paper\n'
    expect(
      changeList(list, option => option === 'oneside', ['twoside'])
    ).to.equal('\n  12pt, % large\n  a4paper,twoside % paper\n')
    // LaTeX stops at an empty line in an option list
    const drop = (option: string) => option === 'b'
    expect(changeList('\n  a,\n  b\n', drop, [])).to.equal('\n  a\n')
    expect(changeList('\n  a,\n  b,\n', drop, [])).to.equal('\n  a,\n')
    expect(changeList('\n  b,\n  a\n', drop, [])).to.equal('\n  a\n')
    expect(changeList('a,b', option => option === 'b', [])).to.equal('a')
    expect(changeList('a', option => option === 'a', ['c'])).to.equal('c')
    expect(changeList('a={1,2}, b', () => false, ['c'])).to.equal(
      'a={1,2}, b, c'
    )
    const many = Array.from({ length: 5000 }, (_, i) => `opt${i}`).join(',')
    const start = performance.now()
    expect(changeList(many, () => true, [])).to.equal('')
    expect(performance.now() - start).to.be.below(1000)
  })

  it('stays fast on blank lines and unclosed verbatim blocks', function () {
    const start = performance.now()
    const blank =
      '\\documentclass{article}\n' +
      ' \n'.repeat(100_000) +
      '\\begin{document}\\end{document}'
    expect(plan(blank, 'tamil').state).to.equal('add')
    expect(
      plan(main('\\begin{verbatim}\n'.repeat(30_000)), 'tamil').state
    ).to.equal('add')
    expect(performance.now() - start).to.be.below(1000)
  })
})
