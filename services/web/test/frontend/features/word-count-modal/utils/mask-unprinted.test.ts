import { expect } from 'chai'
import { maskUnprinted } from '@/features/word-count-modal/utils/mask-unprinted'

describe('mask-unprinted', function () {
  it('blanks unprinted command arguments while preserving offsets and newlines', function () {
    const src =
      'Before \\vspace*{2cm}\n\\definecolor{myred}{RGB}{255,0,0} After'
    const masked = maskUnprinted(src)
    expect(masked.length).to.equal(src.length)
    expect(masked).to.equal(
      'Before              \n                                  After'
    )
  })

  it('keeps printed text after formatting or box arguments and optional modifiers', function () {
    const src = [
      '\\textcolor[HTML]{FF0000}{Hello}',
      '\\makebox[2cm][c]{World}',
      '\\hyperref[sec:intro]{Section}',
      '\\fcolorbox{black}{yellow}{Boxed}',
    ].join('\n')
    const masked = maskUnprinted(src)
    expect(masked.trim().split(/\s+/)).to.deep.equal([
      '{Hello}',
      '{World}',
      '{Section}',
      '{Boxed}',
    ])
  })

  it('blanks nested drawing environments and caches unclosed drawings', function () {
    const src =
      'Start \\begin{tikzpicture} \\begin{tikzpicture} a \\end{tikzpicture} b \\end{tikzpicture} End'
    expect(maskUnprinted(src).replace(/\s+/g, ' ').trim()).to.equal('Start End')

    const unclosed = 'Start \\begin{tikzpicture} unclosed word'
    expect(maskUnprinted(unclosed)).to.equal(unclosed)
  })

  it('blanks listing and minted options while keeping the listing body', function () {
    const src =
      '\\begin{lstlisting}[caption={a]b}] code \\end{lstlisting}\n\\begin{minted}[linenos]{python} x = 1 \\end{minted}'
    const masked = maskUnprinted(src)
    expect(masked).to.not.include('caption')
    expect(masked).to.not.include('linenos')
    expect(masked).to.not.include('{python}')
    expect(masked).to.include('code')
    expect(masked).to.include('x = 1')
  })

  it('blanks \\iffalse branches up to \\else or \\fi and ignores argument-style \\if commands', function () {
    expect(
      maskUnprinted('A \\iffalse hidden \\else shown \\fi B')
        .replace(/\s+/g, ' ')
        .trim()
    ).to.equal('A shown \\fi B')

    expect(
      maskUnprinted('A \\iffalse \\ifblank{x}{y}{z} hidden \\fi shown')
        .replace(/\s+/g, ' ')
        .trim()
    ).to.equal('A shown')

    expect(
      maskUnprinted('A \\iffalse \\ifdefstring{\\a}{b}{c}{d} hidden \\fi shown')
        .replace(/\s+/g, ' ')
        .trim()
    ).to.equal('A shown')
  })

  it('does not treat a word right after a \\\\ line break as a command', function () {
    const src =
      'Line one\\\\vspace{1cm}\nLine two\\\\color{red}\nLine three\\\\iffalse foo \\fi bar'
    const masked = maskUnprinted(src)
    expect(masked).to.equal(src)
  })

  it('ignores commands inside % comments but not after escaped backslashes before %', function () {
    const commented = 'Keep % \\iffalse\nStill kept'
    expect(maskUnprinted(commented)).to.equal(commented)

    const escapedPercent = '50\\% \\vspace{1cm} end'
    expect(maskUnprinted(escapedPercent).replace(/\s+/g, ' ').trim()).to.equal(
      '50\\% end'
    )
  })

  it('handles every added etoolbox non-\\fi conditional and uppercase/@ \\if names inside \\iffalse', function () {
    const added = [
      'ifcsempty',
      'ifcsequal',
      'ifcsmacro',
      'ifcsparam',
      'ifcsprotected',
      'ifcsstring',
      'ifcsstrequal',
      'ifdefempty',
      'ifdefequal',
      'ifdefmacro',
      'ifdefparam',
      'ifdefprotected',
      'ifdefstring',
      'ifdefstrequal',
      'ifdefvoid',
      'ifdimequal',
      'ifdimgreater',
      'ifdimless',
      'ifnumequal',
      'ifnumgreater',
      'ifnumless',
      'ifnumodd',
    ]
    for (const cmd of added) {
      const src = `A \\iffalse \\${cmd}{x}{y}{z} hidden \\fi shown`
      expect(maskUnprinted(src).replace(/\s+/g, ' ').trim(), cmd).to.equal(
        'A shown'
      )
    }
    expect(
      maskUnprinted('A \\iffalse \\ifDraft x \\fi y \\fi B')
        .replace(/\s+/g, ' ')
        .trim()
    ).to.equal('A B')
    expect(
      maskUnprinted('A \\iffalse \\if@tempswa x \\else y \\fi z \\fi B')
        .replace(/\s+/g, ' ')
        .trim()
    ).to.equal('A B')
  })

  it('handles empty, Hindi, long backslash runs, and random inputs keeping length and newlines', function () {
    expect(maskUnprinted('')).to.equal('')
    expect(
      maskUnprinted('नमस्ते\\\\vspace{1cm} दुनिया \\textcolor{red}{भारत}')
        .replace(/\s+/g, ' ')
        .trim()
    ).to.equal('नमस्ते\\\\vspace{1cm} दुनिया {भारत}')
    expect(maskUnprinted('a\\\\%\\vspace{1cm}\n\\color{red}b').trim()).to.equal(
      'a\\\\%\\vspace{1cm}\n           b'
    )
    expect(
      maskUnprinted('a\\\\\\vspace{1cm}b').replace(/\s+/g, ' ').trim()
    ).to.equal('a\\\\ b')

    const backslashes = '\\\\'.repeat(20_000) + 'vspace{1cm}'
    expect(maskUnprinted(backslashes)).to.equal(backslashes)

    const pieces = [
      'नमस्ते ',
      'a ',
      '\n',
      '\\\\',
      '\\vspace{1em}',
      '\\textcolor{red}{x}',
      '\\iffalse ',
      '\\ifDraft ',
      '\\ifdefstring{a}{b}{c}{d} ',
      '\\else ',
      '\\fi ',
      '\\begin{tikzpicture} ',
      '\\end{tikzpicture} ',
      '% comment\n',
      '\\% ',
    ]
    let seed = 9876543
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed
    }
    for (let run = 0; run < 40; run++) {
      let src = ''
      for (let i = 0; i < 40; i++) src += pieces[next() % pieces.length]
      const out = maskUnprinted(src)
      expect(out.length).to.equal(src.length)
      for (let i = 0; i < src.length; i++) {
        if (src[i] === '\n') expect(out[i]).to.equal('\n')
      }
    }
  })
})
