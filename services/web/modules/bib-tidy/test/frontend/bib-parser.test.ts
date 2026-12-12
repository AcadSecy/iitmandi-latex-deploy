import { expect } from 'chai'
import { BibEntry, BibParseError, parseBib } from '../../frontend/js/bib-parser'

function entries(src: string) {
  return parseBib(src).filter((b): b is BibEntry => b.kind === 'entry')
}

function parseError(src: string) {
  try {
    parseBib(src)
  } catch (error) {
    expect(error).to.be.instanceOf(BibParseError)
    return error as BibParseError
  }
  throw new Error('expected a BibParseError')
}

describe('bib-tidy parser', function () {
  it('reads an empty file', function () {
    expect(parseBib('')).to.deep.equal([])
    expect(parseBib(' \n\n\t')).to.deep.equal([])
  })

  it('reads an entry with all kinds of values', function () {
    const [entry] = entries(
      '@Article{key1,\n  Title = {A {Nested {Title}}},\n  journal = "Quoted {"}x{"}",\n  year = 2020, month = jan,\n  note = "A" # foo # {B} # 7\n}\n'
    )
    expect(entry.type).to.equal('Article')
    expect(entry.key).to.equal('key1')
    expect(entry.line).to.equal(1)
    expect(entry.fields.map(f => [f.name, f.value])).to.deep.equal([
      ['Title', [{ type: 'braced', text: 'A {Nested {Title}}' }]],
      ['journal', [{ type: 'quoted', text: 'Quoted {"}x{"}' }]],
      ['year', [{ type: 'number', text: '2020' }]],
      ['month', [{ type: 'macro', text: 'jan' }]],
      [
        'note',
        [
          { type: 'quoted', text: 'A' },
          { type: 'macro', text: 'foo' },
          { type: 'braced', text: 'B' },
          { type: 'number', text: '7' },
        ],
      ],
    ])
  })

  it('reads entries delimited by braces and by parentheses', function () {
    const [a, b] = entries(
      '@misc{a, title = {x}}\n@misc(b, title = {with ) inside}, year = 1)'
    )
    expect(a.key).to.equal('a')
    expect(b.key).to.equal('b')
    expect(b.fields[0].value[0].text).to.equal('with ) inside')
    expect(b.line).to.equal(2)
  })

  it('refuses "@{" and "@(" without an entry type', function () {
    expect(parseError('\n@{key, title = {x}}').line).to.equal(2)
    expect(parseError('@(key, title = {x})').reason).to.match(/entry type/)
  })

  it('reads keys with ":", "-", "_" and "/"', function () {
    const keys = entries(
      '@misc{doi:10.1000/a_b-c, x = 1}\n@misc{a-b_c:d/e, x = 2}'
    ).map(e => e.key)
    expect(keys).to.deep.equal(['doi:10.1000/a_b-c', 'a-b_c:d/e'])
  })

  it('keeps @string, @preamble and @comment blocks verbatim', function () {
    const src =
      '@STRING{ acm = "ACM" }\n@preamble{ "\\newcommand{\\x}{y}" # acm }\n@comment{ jabref {meta} }\n@string(ieee = {IEEE})'
    expect(
      parseBib(src).map(b => [b.kind, 'text' in b && b.text])
    ).to.deep.equal([
      ['string', '@STRING{ acm = "ACM" }'],
      ['preamble', '@preamble{ "\\newcommand{\\x}{y}" # acm }'],
      ['comment', '@comment{ jabref {meta} }'],
      ['string', '@string(ieee = {IEEE})'],
    ])
  })

  it('keeps free text and does not read entries in % comments', function () {
    const blocks = parseBib(
      '% header\n% @article{commented, title = {x}}\n@misc{a, x = 1}\nfree text\n'
    )
    expect(blocks.map(b => b.kind)).to.deep.equal(['text', 'entry', 'text'])
    expect((blocks[0] as any).text).to.equal(
      '% header\n% @article{commented, title = {x}}\n'
    )
    expect((blocks[2] as any).text).to.equal('\nfree text\n')
  })

  it('keeps % comments inside an entry with the field they belong to', function () {
    const [entry] = entries(
      '@misc{a,\n  % before title\n  title = {50% off}, % same line\n  % pages = {1},\n  year = 2020\n  % at the end\n}'
    )
    expect(entry.fields[0].comments).to.deep.equal(['% before title'])
    expect(entry.fields[0].value[0].text).to.equal('50% off')
    expect(entry.fields[0].lineComment).to.equal('% same line')
    expect(entry.fields[1].comments).to.deep.equal(['% pages = {1},'])
    expect(entry.trailingComments).to.deep.equal(['% at the end'])
  })

  it('reads CRLF line endings and counts lines through them', function () {
    const [entry] = entries('@misc{a,\r\n  title = {x},\r\n  % c\r\n}\r\n')
    expect(entry.fields[0].value[0].text).to.equal('x')
    expect(entry.trailingComments).to.deep.equal(['% c'])
    expect(
      parseError('@misc{a, x = 1}\r\n\r\n@misc{b,\r\n  t = {y\r\n').line
    ).to.equal(4)
  })

  it('reads UTF-8 keys and values', function () {
    const [entry] = entries('@misc{müller2020, title = {多言語 😀 Øster}}')
    expect(entry.key).to.equal('müller2020')
    expect(entry.fields[0].value[0].text).to.equal('多言語 😀 Øster')
  })

  it('reads entries without fields and with a trailing comma', function () {
    expect(
      entries('@misc{a}\n@misc{b,}\n@misc{c, x = 1,}').map(e => e.fields.length)
    ).to.deep.equal([0, 0, 1])
  })

  describe('errors name the line', function () {
    it('for a "{" that is never closed', function () {
      const error = parseError(
        '@misc{a, x = 1}\n\n@article{b,\n  title = {Unclosed {brace},\n  year = 2020\n'
      )
      expect(error.line).to.equal(4)
      expect(error.message).to.match(/^Line 4: unbalanced braces/)
      expect(error.reason).to.contain('field "title" of entry "b"')
    })

    it('for a "}" too many', function () {
      const error = parseError('@misc{a,\n  title = {x}},\n  year = 2020\n}\n')
      expect(error.line).to.equal(4)
      expect(error.reason).to.match(/unbalanced/)
    })

    it('for an entry that is not closed before the next one', function () {
      const error = parseError('@misc{a,\n  title = {x}\n\n@misc{b, x = 1}')
      expect(error.line).to.equal(1)
      expect(error.reason).to.contain('entry "a" is missing its closing "}"')
    })

    it('for an unclosed quote, a missing comma or "="', function () {
      expect(parseError('@misc{a,\n  t = "x\n').line).to.equal(2)
      expect(parseError('@misc{a\n  t = {x}}').line).to.equal(2)
      expect(parseError('@misc{a,\n\n  t {x}}').line).to.equal(3)
      expect(parseError('@misc{a,\n  year = 2020a}').reason).to.match(/braces/)
    })
  })
})
