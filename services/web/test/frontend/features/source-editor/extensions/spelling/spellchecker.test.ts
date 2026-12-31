import {
  getWordsFromLine,
  SpellChecker,
  buildSpellCheckResult,
  Word,
} from '@/features/source-editor/extensions/spelling/spellchecker'
import {
  addMisspelledWords,
  misspelledWordsField,
} from '@/features/source-editor/extensions/spelling/misspelled-words'
import { expect } from 'chai'
import { ChangeSet, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { parserWatcher } from '@/features/source-editor/extensions/wait-for-parser'
import { LanguageSupport } from '@codemirror/language'

const extensions = [new LanguageSupport(LaTeXLanguage), parserWatcher]

describe('SpellChecker', function () {
  it('checks a line with very many words', function () {
    const view = new EditorView({ doc: 'xy '.repeat(200000), extensions })
    const checker = Object.assign(Object.create(SpellChecker.prototype), {
      trackedChanges: ChangeSet.empty(0),
      language: 'en',
    })
    expect(checker.getWordsToCheck(view)).to.have.length(200000)
  })

  describe('getWordsFromLine', function () {
    let lang: string
    beforeEach(function () {
      /* Note: ignore the word 'test' */
      lang = 'en'
    })

    it('should get words from a line', function () {
      const view = new EditorView({
        doc: 'Hello test one two',
        extensions,
      })
      const line = view.state.doc.line(1)
      const words = Array.from(getWordsFromLine(view, line, lang))
      expect(words).to.deep.equal([
        { text: 'Hello', from: 0, to: 5, lineNumber: 1, lang: 'en' },
        { text: 'test', from: 6, to: 10, lineNumber: 1, lang: 'en' },
        { text: 'one', from: 11, to: 14, lineNumber: 1, lang: 'en' },
        { text: 'two', from: 15, to: 18, lineNumber: 1, lang: 'en' },
      ])
    })

    it('should get no words from an empty line', function () {
      const view = new EditorView({
        doc: '    ',
        extensions,
      })
      const line = view.state.doc.line(1)
      const words = Array.from(getWordsFromLine(view, line, lang))
      expect(words).to.deep.equal([])
    })

    it('should ignore content of some commands in the text', function () {
      const view = new EditorView({
        doc: '\\usepackage[foo]{ bar } seven eight',
        extensions,
      })
      const line = view.state.doc.line(1)
      const words = Array.from(getWordsFromLine(view, line, lang))
      expect(words).to.deep.equal([
        { text: 'seven', from: 24, to: 29, lineNumber: 1, lang: 'en' },
        { text: 'eight', from: 30, to: 35, lineNumber: 1, lang: 'en' },
      ])
    })

    it('should ignore command names in the text', function () {
      const view = new EditorView({
        doc: '\\foo nine \\bar ten \\baz[]{}',
        extensions,
      })
      const line = view.state.doc.line(1)
      const words = Array.from(getWordsFromLine(view, line, lang))
      expect(words).to.deep.equal([
        { text: 'nine', from: 5, to: 9, lineNumber: 1, lang: 'en' },
        { text: 'ten', from: 15, to: 18, lineNumber: 1, lang: 'en' },
      ])
    })

    for (const [mode, segmenter] of [
      ['regex', undefined],
      ['Intl.Segmenter', new Intl.Segmenter('en', { granularity: 'word' })],
    ] as const) {
      it(`checks prose and skips code, references, math and URLs with ${mode}`, function () {
        const view = new EditorView({
          doc: [
            'First line.',
            String.raw`\texttt{codezzword} \textbf{misspeling} \label{sec:techmarker} \ref{sec:techmarker}`,
            String.raw`\cite{citezzword} \url{https://urlzzword.example.test/techmarker} \verb|verbzzword| $mathzzword=x$`,
            'Before (https://urlzzword.example.test/nested_path?key=value) after www.example.test/techmarker.',
          ].join('\n'),
          extensions,
        })
        try {
          const getWords = (line: number) =>
            Array.from(
              getWordsFromLine(
                view,
                view.state.doc.line(line),
                lang,
                segmenter
              ),
              word => word.text
            )
          expect(getWords(2)).to.deep.equal(['misspeling'])
          expect(getWords(3)).to.deep.equal([])
          expect(getWords(4)).to.deep.equal(['Before', 'after'])
        } finally {
          view.destroy()
        }
      })

      it(`skips non-Latin words when checking English with ${mode}`, function () {
        const view = new EditorView({
          doc: 'hello café नमस्ते தமிழ் বাংলা Ελληνικά Привет 中文 fooनमस्ते नमस्तेfoo 123 ₹100 — ...',
          extensions,
        })
        try {
          const line = view.state.doc.line(1)
          const expected =
            mode === 'Intl.Segmenter'
              ? ['hello', 'café', 'fooनमस्ते', 'नमस्तेfoo', '123', '100']
              : ['hello', 'café', 'fooनमस्ते', 'नमस्तेfoo']

          for (const englishLang of ['en', 'en_US', 'en_GB', 'en-US']) {
            const words = Array.from(
              getWordsFromLine(view, line, englishLang, segmenter),
              word => word.text
            )
            expect(words, englishLang).to.deep.equal(expected)
          }

          const hindiWords = Array.from(
            getWordsFromLine(view, line, 'hi_IN', segmenter),
            word => word.text
          )
          expect(hindiWords).to.include('नमस्ते')
          expect(hindiWords).to.include('தமிழ்')
          expect(hindiWords).to.include('Ελληνικά')
          expect(hindiWords).to.include('Привет')
          expect(hindiWords).to.include('中文')
        } finally {
          view.destroy()
        }
      })
    }
  })

  describe('buildSpellCheckResult', function () {
    it('should build an empty result', function () {
      const knownMisspelledWords: Word[] = []
      const unknownWords: Word[] = []
      const misspellings: { index: number }[] = []
      const result = buildSpellCheckResult(
        knownMisspelledWords,
        unknownWords,
        misspellings
      )
      expect(result).to.deep.equal({
        cacheAdditions: [],
        misspelledWords: [],
      })
    })
    it('should build a realistic result', function () {
      const _makeWord = (text: string) => {
        return new Word({
          text,
          from: 0,
          to: 0,
          lineNumber: 0,
          lang: 'xx',
        })
      }
      // We know this word is misspelled
      const knownMisspelledWords = [_makeWord('fff')]
      // These words we didn't know
      const unknownWords = [
        _makeWord('aaa'),
        _makeWord('bbb'),
        _makeWord('ccc'),
        _makeWord('ddd'),
      ]
      // These are the suggestions we got back from the backend
      const misspellings = [{ index: 1 }, { index: 3 }]
      // Build the result structure
      const result = buildSpellCheckResult(
        knownMisspelledWords,
        unknownWords,
        misspellings
      )
      expect(result).to.have.keys('cacheAdditions', 'misspelledWords')
      // Check cache additions
      expect(result.cacheAdditions.map(([k, v]) => [k.text, v])).to.deep.equal([
        // Put these in cache as known misspellings
        ['bbb', false],
        ['ddd', false],
        // Put these in cache as known-correct
        ['aaa', true],
        ['ccc', true],
      ])
      // Check misspellings
      expect(result.misspelledWords.map(w => w.text)).to.deep.equal([
        // Words in the payload that we now know were misspelled
        'bbb',
        'ddd',
        // Word we already knew was misspelled, preserved here
        'fff',
      ])
    })
  })

  describe('misspelledWordsField', function () {
    it('replaces marks only on affected lines and keeps marks on other lines', function () {
      const doc = 'aaa bbb\nccc ddd\neee fff\n'
      const word = (text: string, from: number, lineNumber: number) =>
        new Word({ text, from, to: from + text.length, lineNumber, lang: 'en' })
      let state = EditorState.create({
        doc,
        extensions: [misspelledWordsField],
      })
      state = state.update({
        effects: addMisspelledWords.of([
          word('aaa', 0, 1),
          word('bbb', 4, 1),
          word('ccc', 8, 2),
          word('eee', 16, 3),
        ]),
      }).state
      state = state.update({
        effects: addMisspelledWords.of([word('ddd', 12, 2)]),
      }).state

      const ranges: string[] = []
      state.field(misspelledWordsField).between(0, doc.length, (from, to) => {
        ranges.push(doc.slice(from, to))
      })
      expect(ranges).to.deep.equal(['aaa', 'bbb', 'ddd', 'eee'])
    })

    it('matches line-based replacement with Hindi, empty lines, out-of-order inputs, and long lines', function () {
      const lines = [
        'शब्द पहला गलत',
        '',
        'alpha ' + 'x'.repeat(200) + ' beta',
        'दो तीन चार',
        'five six',
      ]
      const doc = lines.join('\n')
      const makeWord = (text: string, lineNumber: number, occurrence = 0) => {
        let start = 0
        for (let i = 0; i < lineNumber - 1; i++) start += lines[i].length + 1
        const idx = lines[lineNumber - 1].indexOf(text, occurrence)
        return new Word({
          text,
          from: start + idx,
          to: start + idx + text.length,
          lineNumber,
          lang: 'en',
        })
      }
      let state = EditorState.create({
        doc,
        extensions: [misspelledWordsField],
      })
      state = state.update({
        effects: addMisspelledWords.of([
          makeWord('five', 5),
          makeWord('शब्द', 1),
          makeWord('beta', 3),
          makeWord('गलत', 1),
          makeWord('तीन', 4),
        ]),
      }).state
      // Replace lines 4 and 1 (out of order) while keeping lines 3 and 5
      state = state.update({
        effects: addMisspelledWords.of([
          makeWord('चार', 4),
          makeWord('पहला', 1),
        ]),
      }).state
      const ranges: string[] = []
      state.field(misspelledWordsField).between(0, doc.length, (from, to) => {
        ranges.push(doc.slice(from, to))
      })
      expect(ranges).to.deep.equal(['पहला', 'beta', 'चार', 'five'])
    })
  })

  it('does not spellcheck after destroy while waiting for the parser', async function () {
    let performCalls = 0
    const view = new EditorView({ doc: 'hello', extensions })
    try {
      const checker = Object.assign(Object.create(SpellChecker.prototype), {
        waitingForParser: false,
        destroyed: false,
        _performSpellCheck() {
          performCalls++
        },
      })
      checker._spellCheckWhenParserReady(view)
      checker.destroy()
      await Promise.resolve()
      await Promise.resolve()
      expect(performCalls).to.equal(0)
    } finally {
      view.destroy()
    }
  })
})
