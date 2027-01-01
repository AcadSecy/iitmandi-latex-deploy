import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import {
  LanguageSupport,
  ensureSyntaxTree,
  syntaxTree,
} from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { parseFigureData } from '@/features/source-editor/utils/tree-operations/environments'
import {
  altTextProblem,
  escapeAltText,
  extractAltOption,
  normalizeAltText,
  splitGraphicsOptions,
  unescapeAltText,
  withAltOption,
} from '@/features/source-editor/utils/figure-modal-alt-text'

function figureData(doc: string) {
  const state = EditorState.create({
    doc,
    extensions: [new LanguageSupport(LaTeXLanguage)],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  let figure: SyntaxNode | null = null
  syntaxTree(state).iterate({
    enter(node) {
      if (!figure && node.type.is('FigureEnvironment')) {
        figure = node.node
      }
    },
  })
  expect(figure, 'figure environment').to.exist
  return { state, data: parseFigureData(figure!, state) }
}

function figure(graphics: string) {
  return `\\begin{figure}\n\\centering\n${graphics}\n\\caption{A frog}\n\\end{figure}`
}

describe('figure modal alt text', function () {
  describe('normalizeAltText', function () {
    it('puts the text on one line', function () {
      expect(normalizeAltText('  A frog\n\non a\tlog  ')).to.equal(
        'A frog on a log'
      )
    })
  })

  describe('altTextProblem', function () {
    it('accepts plain text and balanced braces', function () {
      expect(altTextProblem('')).to.be.null
      expect(altTextProblem('A frog, 50% green = [nice]')).to.be.null
      expect(altTextProblem('The {\\LaTeX} logo')).to.be.null
      expect(altTextProblem('A set \\{1, 2\\}')).to.be.null
      expect(altTextProblem('A \\} alone is escaped')).to.be.null
    })

    it('rejects unbalanced braces', function () {
      expect(altTextProblem('A { without end')).to.equal('unbalanced-braces')
      expect(altTextProblem('An end } without start')).to.equal(
        'unbalanced-braces'
      )
      expect(altTextProblem('}{')).to.equal('unbalanced-braces')
    })

    it('rejects a backslash at the end', function () {
      expect(altTextProblem('C:\\ ')).to.equal('trailing-backslash')
      expect(altTextProblem('A \\\\')).to.be.null
    })
  })

  it('keeps an & from ending the cell of a table', function () {
    const option = withAltOption('width=2cm', 'R&D, a \\& b')
    expect(option).to.equal('width=2cm, alt={R\\&D, a \\& b}')
    expect(extractAltOption(option).altText).to.equal('R&D, a & b')
  })

  describe('escapeAltText', function () {
    it('escapes comment, parameter and math characters', function () {
      expect(escapeAltText('50% of #1 costs $5')).to.equal(
        '50\\% of \\#1 costs \\$5'
      )
    })

    it('keeps commas and equals signs, which the braces protect', function () {
      expect(escapeAltText('a, b = c')).to.equal('a, b = c')
    })

    it('writes brackets as commands, which the editor can parse', function () {
      expect(escapeAltText('a [d] ]')).to.equal(
        'a \\lbrack{}d\\rbrack{} \\rbrack{}'
      )
    })

    it('does not escape twice', function () {
      expect(escapeAltText('50\\% and \\# \\$')).to.equal('50\\% and \\# \\$')
      // \\ is a pair, so the % after it is a comment and must be escaped
      expect(escapeAltText('a\\\\%')).to.equal('a\\\\\\%')
    })

    it('writes the text on one line', function () {
      expect(escapeAltText('A frog\n\non a log\n')).to.equal('A frog on a log')
    })
  })

  describe('unescapeAltText', function () {
    it('reverses escapeAltText', function () {
      for (const text of [
        '50% of #1 costs $5',
        'a, b = c [d] ]',
        '[]][',
        'The {\\LaTeX} logo',
        'a\\\\%',
      ]) {
        expect(unescapeAltText(escapeAltText(text))).to.equal(text)
      }
    })
  })

  describe('withAltOption', function () {
    it('returns the options unchanged without alt text', function () {
      expect(withAltOption('width=0.5\\linewidth', '')).to.equal(
        'width=0.5\\linewidth'
      )
      expect(withAltOption('width=0.5\\linewidth', ' \n ')).to.equal(
        'width=0.5\\linewidth'
      )
      expect(withAltOption('', '')).to.equal('')
    })

    it('adds the alt text in braces', function () {
      expect(
        withAltOption('width=0.5\\linewidth', 'A frog, 50% green = [nice]')
      ).to.equal(
        'width=0.5\\linewidth, alt={A frog, 50\\% green = \\lbrack{}nice\\rbrack{}}'
      )
      expect(withAltOption('', 'A frog')).to.equal('alt={A frog}')
    })
  })

  describe('splitGraphicsOptions', function () {
    it('splits at commas outside braces', function () {
      expect(
        splitGraphicsOptions('width=1cm, alt={a, b}, trim={1 2 3 4}')
      ).to.deep.equal(['width=1cm', ' alt={a, b}', ' trim={1 2 3 4}'])
    })

    it('does not split at escaped commas or braces', function () {
      expect(splitGraphicsOptions('alt={a\\, b \\{}')).to.deep.equal([
        'alt={a\\, b \\{}',
      ])
    })

    it('gives null for unbalanced braces', function () {
      expect(splitGraphicsOptions('alt={a')).to.be.null
    })
  })

  describe('extractAltOption', function () {
    it('leaves options without an alt key exactly as they are', function () {
      for (const content of [
        '',
        'width=0.5\\linewidth',
        'height=2cm,angle=90',
        'alternative=1',
        'alt{',
      ]) {
        expect(extractAltOption(content)).to.deep.equal({
          altText: undefined,
          rest: content,
        })
      }
    })

    it('reads the alt text and returns the other options', function () {
      expect(
        extractAltOption('width=0.5\\linewidth, alt={A frog, 50\\% green}')
      ).to.deep.equal({
        altText: 'A frog, 50% green',
        rest: 'width=0.5\\linewidth',
      })
      expect(
        extractAltOption('alt = {A frog} ,width=0.5\\linewidth')
      ).to.deep.equal({ altText: 'A frog', rest: 'width=0.5\\linewidth' })
      expect(extractAltOption('height=2cm, alt={x}, angle=90')).to.deep.equal({
        altText: 'x',
        rest: 'height=2cm, angle=90',
      })
      expect(extractAltOption('alt={A frog}')).to.deep.equal({
        altText: 'A frog',
        rest: '',
      })
    })

    it('reads brackets written as commands', function () {
      expect(
        extractAltOption('alt={\\lbrack{}a\\rbrack{} \\lbrack b\\rbrack}')
      ).to.deep.equal({ altText: '[a] [b]', rest: '' })
    })

    it('reads alt text written without braces', function () {
      expect(extractAltOption('alt=A frog, width=1cm')).to.deep.equal({
        altText: 'A frog',
        rest: 'width=1cm',
      })
    })

    it('keeps inner braces of the value', function () {
      expect(extractAltOption('alt={{A} {frog}}')).to.deep.equal({
        altText: '{A} {frog}',
        rest: '',
      })
      expect(extractAltOption('alt={A} {frog}')).to.deep.equal({
        altText: '{A} {frog}',
        rest: '',
      })
    })
  })

  describe('parseFigureData', function () {
    it('round trips width and alt text of an existing figure', function () {
      const options =
        'width=0.5\\linewidth, alt={A frog, sitting = happy \\lbrack{}green\\rbrack{} 50\\% \\$5}'
      const { state, data } = figureData(
        figure(`\\includegraphics[${options}]{x}`)
      )
      expect(data).to.exist
      expect(data!.width).to.equal(0.5)
      expect(data!.unknownGraphicsArguments).to.be.undefined
      expect(data!.altText).to.equal('A frog, sitting = happy [green] 50% $5')
      expect(data!.file.path).to.equal('x')

      const args = data!.graphicsCommandArguments!
      expect(state.sliceDoc(args.from, args.to)).to.equal(options)
      expect(
        withAltOption(`width=${data!.width}\\linewidth`, data!.altText!)
      ).to.equal(options)
    })

    it('can read back any alt text that the modal writes', function () {
      for (const text of [
        'A frog',
        'a [b] ] [',
        '50% of #1 costs $5',
        'The {\\LaTeX} logo',
        'x = y, z',
        'two\nlines\tand tab',
        '~ & ^ _ @ ! ?',
        'empty {} group',
        '\\% already escaped',
      ]) {
        const options = withAltOption('width=0.25\\linewidth', text)
        const { data } = figureData(
          figure(`\\includegraphics[${options}]{frog.jpg}`)
        )
        expect(data, text).to.exist
        expect(data!.width, text).to.equal(0.25)
        expect(data!.unknownGraphicsArguments, text).to.be.undefined
        expect(
          normalizeAltText(data!.altText!).replace('\\%', '%'),
          text
        ).to.equal(normalizeAltText(text).replace('\\%', '%'))
      }
    })

    it('keeps other options as unknown arguments next to the alt text', function () {
      const { data } = figureData(
        figure('\\includegraphics[height=2cm, alt={A frog}]{frog.jpg}')
      )
      expect(data!.width).to.be.undefined
      expect(data!.altText).to.equal('A frog')
      expect(data!.unknownGraphicsArguments).to.equal('height=2cm')
    })

    it('reads a figure with only alt text', function () {
      const { data } = figureData(
        figure('\\includegraphics[alt={A frog}]{frog.jpg}')
      )
      expect(data!.width).to.be.undefined
      expect(data!.altText).to.equal('A frog')
      expect(data!.unknownGraphicsArguments).to.equal('')
    })

    it('reads figures without alt text as before', function () {
      const plain = figureData(
        figure('\\includegraphics[width=0.75\\linewidth]{frog.jpg}')
      ).data!
      expect(plain.width).to.equal(0.75)
      expect(plain.altText).to.be.undefined
      expect(plain.unknownGraphicsArguments).to.be.undefined

      const complex = figureData(
        figure('\\includegraphics[width=3cm,angle=90]{frog.jpg}')
      ).data!
      expect(complex.altText).to.be.undefined
      expect(complex.unknownGraphicsArguments).to.equal('width=3cm,angle=90')

      const none = figureData(figure('\\includegraphics{frog.jpg}')).data!
      expect(none.altText).to.be.undefined
      expect(none.graphicsCommandArguments).to.be.null
    })
  })
})
