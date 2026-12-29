import { expect } from 'chai'
import { SearchQuery } from '@codemirror/search'
import {
  applyReplacements,
  expandReplacement,
  findReplacements,
  toShareJsOps,
  unquoteReplacement,
} from '../../../frontend/js/util/replace'

const query = (spec: Partial<ConstructorParameters<typeof SearchQuery>[0]>) =>
  new SearchQuery({
    search: '',
    caseSensitive: false,
    regexp: false,
    wholeWord: false,
    literal: true,
    ...spec,
  })

// apply a ShareJS text operation the way the text type does, one component
// after another
const applyShareJsOps = (
  content: string,
  ops: ReturnType<typeof toShareJsOps>
) => {
  let result = content
  for (const op of ops) {
    if ('d' in op) {
      expect(result.slice(op.p, op.p + op.d.length)).to.equal(op.d)
      result = result.slice(0, op.p) + result.slice(op.p + op.d.length)
    } else {
      result = result.slice(0, op.p) + op.i + result.slice(op.p)
    }
  }
  return result
}

describe('full project replace', function () {
  describe('findReplacements', function () {
    it('puts in only what a document can hold', function () {
      const inserted = (replace: string, regexp = false) =>
        findReplacements('a dog', query({ search: 'dog', regexp }), replace)[0]
          .insert
      expect(inserted('\u{1f600}!')).to.equal('!')
      expect(inserted('$&\u{1f600}', true)).to.equal('dog')
      expect(inserted('x\\r\\ny\\rz', true)).to.equal('x\ny\nz')
    })

    it('skips zero-length matches whose replacement becomes empty', function () {
      expect(
        findReplacements(
          'a\nb',
          query({ search: '^', regexp: true, literal: false }),
          '\u{1f600}'
        )
      ).to.deep.equal([])
      expect(
        findReplacements('a dog', query({ search: 'dog' }), '\u{1f600}')
      ).to.deep.equal([{ from: 2, to: 5, insert: '' }])
    })

    it('replaces every literal match, ignoring case by default', function () {
      const content = 'Figure one.\nsee figure two, FIGURE three'
      const replacements = findReplacements(
        content,
        query({ search: 'figure' }),
        'Table'
      )
      expect(replacements).to.have.length(3)
      expect(applyReplacements(content, replacements)).to.equal(
        'Table one.\nsee Table two, Table three'
      )
    })

    it('respects match case', function () {
      const content = 'Figure figure FIGURE'
      const replacements = findReplacements(
        content,
        query({ search: 'figure', caseSensitive: true }),
        'x'
      )
      expect(applyReplacements(content, replacements)).to.equal(
        'Figure x FIGURE'
      )
    })

    it('respects whole word', function () {
      const content = 'cat concat cat.\ncats'
      const replacements = findReplacements(
        content,
        query({ search: 'cat', wholeWord: true }),
        'dog'
      )
      expect(applyReplacements(content, replacements)).to.equal(
        'dog concat dog.\ncats'
      )
    })

    it('knows whole words in every script', function () {
      const replaceWord = (content: string, search: string, regexp = false) =>
        applyReplacements(
          content,
          findReplacements(
            content,
            query({ search, regexp, wholeWord: true }),
            'x'
          )
        )
      // a longer word, a vowel sign and an accented letter
      expect(replaceWord('कमल कमला कमलम्', 'कमल')).to.equal('x कमला कमलम्')
      expect(replaceWord('कमल कमला', 'कमल', true)).to.equal('x कमला')
      expect(replaceWord('caf café Cafés', 'caf')).to.equal('x café Cafés')
      // joiners keep a word whole in Hindi, Arabic and Urdu
      expect(replaceWord('بے\u200cشک بے', 'بے')).to.equal('بے\u200cشک x')
      expect(replaceWord('بے\u200cشک بے', 'بے', true)).to.equal('بے\u200cشک x')
      expect(replaceWord('کتاب\u200cخانه کتاب', 'کتاب')).to.equal(
        'کتاب\u200cخانه x'
      )
      expect(replaceWord('हिंदी\u200cभाषा हिंदी', 'हिंदी')).to.equal(
        'हिंदी\u200cभाषा x'
      )
      expect(replaceWord('क्\u200dष क', 'क')).to.equal('क्\u200dष x')
    })

    it('expands groups in regular expression mode', function () {
      const content = '\\section{Intro}\n\\section{Methods}'
      const replacements = findReplacements(
        content,
        query({
          search: '\\\\section\\{(\\w+)\\}',
          regexp: true,
          literal: false,
        }),
        '\\\\chapter{$1}'
      )
      expect(applyReplacements(content, replacements)).to.equal(
        '\\chapter{Intro}\n\\chapter{Methods}'
      )
    })

    it('treats the replacement literally outside regular expression mode', function () {
      const content = 'a+b'
      const replacements = findReplacements(
        content,
        query({ search: 'a+b' }),
        '$1\\n'
      )
      expect(applyReplacements(content, replacements)).to.equal('$1\\n')
    })

    it('can delete the matches', function () {
      const content = 'TODO: fix\nTODO: test'
      const replacements = findReplacements(
        content,
        query({ search: 'TODO: ' }),
        ''
      )
      expect(applyReplacements(content, replacements)).to.equal('fix\ntest')
    })

    it('matches across lines when the expression has a newline', function () {
      const content = 'end\n\nstart'
      const replacements = findReplacements(
        content,
        query({ search: 'end\\n\\nstart', regexp: true, literal: false }),
        'joined'
      )
      expect(applyReplacements(content, replacements)).to.equal('joined')
    })

    it('does not take a letter that only shares a ligature with the match', function () {
      const content = 'o\ufb03le, \ufb01le, file and FILE'
      expect(
        applyReplacements(
          content,
          findReplacements(content, query({ search: 'file' }), 'doc')
        )
      ).to.equal('o\ufb03le, doc, doc and doc')
    })

    it('replaces later whole-word matches for multiline regular expressions after a partial match', function () {
      const cases: [string, string, string, string][] = [
        ['concat\ncat\n', 'cat\\n', 'dog\\n', 'concat\ndog\n'],
        ['afoo bar foo bar', 'foo\\s+bar', 'baz', 'afoo bar baz'],
        ['concat! cat!', 'cat\\W', 'dog!', 'concat! dog!'],
        ['कमला\nकमल\n', 'कमल\\n', 'फूल\\n', 'कमला\nफूल\n'],
      ]
      for (const [content, search, replace, expected] of cases) {
        const replacements = findReplacements(
          content,
          query({ search, regexp: true, literal: false, wholeWord: true }),
          replace
        )
        expect(applyReplacements(content, replacements), search).to.equal(
          expected
        )
      }
    })

    it('finds nothing for an empty search', function () {
      expect(findReplacements('abc', query({ search: '' }), 'x')).to.deep.equal(
        []
      )
    })
  })

  describe('expandReplacement and unquoteReplacement', function () {
    it('expands $&, $$ and groups, and keeps unknown groups', function () {
      const match = /(a)(b)/.exec('ab')!
      expect(expandReplacement('[$&] $2$1 $$ $3', match)).to.equal(
        '[ab] ba $ $3'
      )
    })

    it('reads one digit after $, as the editor search does', function () {
      const match = /(a)/.exec('a')!
      expect(expandReplacement('$10', match)).to.equal('a0')
    })

    it('unquotes \\n, \\t and \\\\', function () {
      expect(unquoteReplacement('a\\nb\\tc\\\\d')).to.equal('a\nb\tc\\d')
    })
  })

  describe('toShareJsOps', function () {
    it('gives an operation with the same result as the replacements', function () {
      const content = 'alpha beta alpha\ngamma alpha'
      const replacements = findReplacements(
        content,
        query({ search: 'alpha' }),
        'omega!'
      )
      const ops = toShareJsOps(content, replacements)
      expect(ops).to.have.length(6)
      expect(applyShareJsOps(content, ops)).to.equal(
        applyReplacements(content, replacements)
      )
    })

    it('leaves out empty inserts and deletes', function () {
      const content = 'line\nline'
      const deletions = findReplacements(content, query({ search: 'line' }), '')
      expect(toShareJsOps(content, deletions).every(op => 'd' in op)).to.equal(
        true
      )
      const inserts = findReplacements(
        content,
        query({ search: '^', regexp: true, literal: false }),
        '% '
      )
      const ops = toShareJsOps(content, inserts)
      expect(ops.every(op => 'i' in op)).to.equal(true)
      expect(applyShareJsOps(content, ops)).to.equal('% line\n% line')
    })
  })
})
