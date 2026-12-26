import { expect } from 'chai'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  closeSearchPanel,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search'
import {
  getStoredSelection,
  search,
  setStoredSelection,
} from '@/features/source-editor/extensions/search'

describe('search in a file', function () {
  let view: EditorView

  const create = (doc: string) => {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [search(null)] }),
      parent: document.body,
    })
    // there is no layout to measure here
    view.coordsAtPos = () => null
    openSearchPanel(view)
  }

  const find = (
    config: ConstructorParameters<typeof SearchQuery>[0],
    from?: number,
    to?: number
  ) => {
    if (from !== undefined) {
      view.dispatch(
        setStoredSelection(EditorSelection.single(from, to ?? from))
      )
    }
    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          literal: true,
          ...config,
          scope: getStoredSelection(view.state)?.ranges,
        })
      ),
    })
  }

  const count = () => {
    const cursor = getSearchQuery(view.state).getCursor(view.state)
    let total = 0
    while (!cursor.next().done) total++
    return total
  }

  const doc = () => view.state.doc.toString()

  afterEach(function () {
    view.destroy()
  })

  describe('within the selection', function () {
    const replaceOneByOne = (replace: string) => {
      create('cat cat cat cat cat cat')
      find({ search: 'cat', replace }, 0, 11)
      for (let i = 0; i < 10; i++) replaceNext(view)
      return doc()
    }

    it('leaves the text after it alone when shorter words are put in', function () {
      expect(replaceOneByOne('x')).to.equal('x x x cat cat cat')
    })

    it('leaves the text after it alone when nothing is put in', function () {
      expect(replaceOneByOne('')).to.equal('   cat cat cat')
    })

    it('reaches its last word when longer words are put in', function () {
      expect(replaceOneByOne('horses')).to.equal(
        'horses horses horses cat cat cat'
      )
    })

    it('follows the text when someone types before it', function () {
      create('cat cat cat cat')
      find({ search: 'cat', replace: 'dog' }, 4, 11)
      view.dispatch({ changes: { from: 0, insert: 'cat cat ' } })
      replaceAll(view)
      expect(doc()).to.equal('cat cat cat dog dog cat')
    })

    it('keeps text inserted right at either edge outside it', function () {
      create('cat cat cat cat')
      find({ search: 'cat', replace: 'dog' }, 4, 11)
      view.dispatch({ changes: { from: 4, insert: 'cat ' } })
      replaceAll(view)
      expect(doc()).to.equal('cat cat dog dog cat')

      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: 'cat cat cat cat',
        },
      })
      find({ search: 'cat', replace: 'dog' }, 0, 7)
      view.dispatch({ changes: { from: 7, insert: ' cat' } })
      replaceAll(view)
      expect(doc()).to.equal('dog dog cat cat cat')
    })

    it('ends when the text around it is replaced', function () {
      create('a cat b cat')
      find({ search: 'cat' }, 2, 5)
      view.dispatch({ changes: { from: 0, to: 11, insert: 'cat and cat' } })
      expect(doc()).to.equal('cat and cat')
      expect(getStoredSelection(view.state)).to.equal(null)
      expect(count()).to.equal(2)
    })

    it('ends when the panel is closed', function () {
      create('cat cat cat')
      find({ search: 'cat' }, 4, 11)
      expect(count()).to.equal(2)
      closeSearchPanel(view)
      view.dispatch({ selection: { anchor: 0 } })
      openSearchPanel(view)
      expect(count()).to.equal(3)
    })

    it('keeps the selection of the editor when others type', function () {
      create('cat cat cat cat')
      find({ search: 'cat' }, 4, 11)
      view.dispatch({ selection: { anchor: 9 } })
      view.dispatch({ changes: { from: 0, insert: 'one ' } })
      const { from, to } = view.state.selection.main
      expect([from, to]).to.deep.equal([13, 13])
    })
  })

  describe('whole words', function () {
    const cases: [string, string, number][] = [
      ['नमस्ते दुनिया', 'नमस', 0],
      ['नमस्ते दुनिया, नमस्ते', 'नमस्ते', 2],
      ['क\ua8e0ख क', 'क', 1],
      ['क्\u200dष क', 'क', 1],
      ['بے\u200cشک بے', 'بے', 1],
      ['தமிழ் தமிழ்நாடு', 'தமிழ்', 1],
      ['cafe\u0301 cafe', 'cafe', 1],
      ['cat concat cat_a cat', 'cat', 2],
    ]
    for (const [text, word, expected] of cases) {
      it(`finds ${word} ${expected} times in ${text}`, function () {
        create(text)
        find({ search: word, wholeWord: true })
        expect(count()).to.equal(expected)
        // the first one is selected
        expect(view.state.selection.main.empty).to.equal(expected === 0)
      })
    }
  })
})
