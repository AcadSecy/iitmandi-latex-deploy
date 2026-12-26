import { expect } from 'chai'
import {
  environmentDefinitions,
  isVerbatimDefinition,
  maskColumnMaths,
  maskLiteralText,
  stripComments,
} from '@/features/source-editor/languages/latex/mask-literal-text'

describe('mask-literal-text', function () {
  it('strips comments while preserving escaped percents, offsets, and newlines', function () {
    const src = 'a % hidden\n50\\% kept % also\nend'
    const stripped = stripComments(src)
    expect(stripped.length).to.equal(src.length)
    expect(stripped).to.equal('a         \n50\\% kept       \nend')
  })

  it('finds environment definitions with nested optional and mandatory arguments', function () {
    const src = [
      '% \\newenvironment{ignored}{\\begin{verbatim}}{\\end{verbatim}}',
      '\\newenvironment{mycode}[1][a{b}c]{\\begin{verbatim}}{\\end{verbatim}}',
      '\\NewDocumentEnvironment{plain}{m}{\\emph{#1}}{}',
    ].join('\n')
    const defs = environmentDefinitions(src)
    expect(defs.map(d => d.name)).to.deep.equal(['mycode', 'plain'])
    expect(isVerbatimDefinition(src.slice(defs[0].from, defs[0].to))).to.equal(
      true
    )
    expect(isVerbatimDefinition(src.slice(defs[1].from, defs[1].to))).to.equal(
      false
    )
  })

  it('masks built-in and custom verbatim environments while keeping option lines and newlines', function () {
    const src = [
      '\\newminted{python}{frame=single}',
      '\\lstnewenvironment{codebox}{\\lstset{}}{}',
      '\\begin{pythoncode}[linenos]',
      'if {a: 1}:',
      '    $x = 1$',
      '\\end{pythoncode}',
      '\\begin{codebox}',
      '{{unmatched',
      '\\end{codebox}',
      'after',
    ].join('\n')
    const masked = maskLiteralText(src)
    expect(masked.length).to.equal(src.length)
    expect(masked).to.include('\\begin{pythoncode}[linenos]')
    expect(masked).to.not.include('{a: 1}')
    expect(masked).to.not.include('$x = 1$')
    expect(masked).to.not.include('{{unmatched')
    expect(masked).to.include('after')
    expect(masked.split('\n').length).to.equal(src.split('\n').length)
  })

  it('replaces % delimiters on \\verb as well as \\lstinline so the rest of the line is not commented', function () {
    const src = 'before \\verb%{a}% and \\lstinline%$b% and {real}'
    const masked = maskLiteralText(src)
    expect(masked.length).to.equal(src.length)
    expect(masked).to.equal('before \\verb|xxx| and \\lstinline|xx| and {real}')
  })

  it('masks \\mintinline with nested braces and leaves unclosed commands alone', function () {
    const src = '\\mintinline[bgcolor=red]{tex}{a{b}c} \\verb|unclosed\n{ok}'
    const masked = maskLiteralText(src)
    expect(masked).to.equal(
      '\\mintinline[bgcolor=red]{tex}{xxxxx} \\verb|unclosed\n{ok}'
    )
  })

  it('masks \\iffalse ... \\fi respecting nested conditionals, and stops after top-level \\end{document}', function () {
    const src = [
      '\\newcommand{\\dummy}{\\end{document}}',
      '\\iffalse',
      '\\iftrue nested { \\fi } still hidden',
      '\\fi',
      'visible',
      '\\end{document}',
      'ignored { \\$',
    ].join('\n')
    const masked = maskLiteralText(src)
    expect(masked).to.include('\\newcommand{\\dummy}{\\end{document}}')
    expect(masked).to.not.include('still hidden')
    expect(masked).to.include('visible')
    expect(masked).to.not.include('ignored')
    expect(masked.length).to.equal(src.length)
  })

  it('replaces underscores inside \\ExplSyntaxOn ... \\ExplSyntaxOff only', function () {
    const src = 'a_b \\ExplSyntaxOn \\l_tmpa_tl \\ExplSyntaxOff c_d'
    expect(maskLiteralText(src)).to.equal(
      'a_b \\ExplSyntaxOn \\lxtmpaxtl \\ExplSyntaxOff c_d'
    )
  })

  it('masks bare column-math dollars without touching escaped dollars', function () {
    expect(maskColumnMaths('>{$}c<{$} >{\\$}l >{\\\\$}r >{\\\\\\$}c')).to.equal(
      '>{x}c<{x} >{\\$}l >{\\\\x}r >{\\\\\\$}c'
    )
    expect(maskColumnMaths('>{अ$आ}')).to.equal('>{अxआ}')
    const many = `>{${'\\'.repeat(20_000)}$}`
    expect(maskColumnMaths(many).length).to.equal(many.length)
  })

  it('handles empty, Hindi, edge \\verb cases, and random inputs keeping length and newlines', function () {
    expect(maskLiteralText('')).to.equal('')
    const emptyVerb = '\\verb%% \\verb*%{नमस्ते}%'
    expect(maskLiteralText(emptyVerb)).to.equal('\\verb|| \\verb*|xxxxxxxx|')
    expect(maskLiteralText('\\verb')).to.equal('\\verb')
    expect(maskLiteralText('\\verb%\r\n{ok}')).to.equal('\\verb%\r\n{ok}')

    const pieces = [
      'a ',
      'नमस्ते ',
      '\n',
      '{',
      '}',
      '\\verb%{x}% ',
      '\\verb|y| ',
      '\\lstinline%z% ',
      '\\iffalse ',
      '\\iftrue ',
      '\\fi ',
      '\\begin{verbatim}\n',
      '\\end{verbatim}\n',
      '\\ExplSyntaxOn ',
      'a_b ',
      '\\ExplSyntaxOff ',
      '% comment\n',
      '\\end{document}\n',
      '\\\\',
    ]
    let seed = 1234567
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed
    }
    for (let run = 0; run < 40; run++) {
      let src = ''
      for (let i = 0; i < 40; i++) src += pieces[next() % pieces.length]
      const out = maskLiteralText(src)
      expect(out.length).to.equal(src.length)
      for (let i = 0; i < src.length; i++) {
        if (src[i] === '\n') expect(out[i]).to.equal('\n')
      }
    }
  })
})
