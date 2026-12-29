import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { LanguageSupport } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  getSpellChecker,
  setSpellCheckLanguage,
  spelling,
} from '@/features/source-editor/extensions/spelling'
import { misspelledWordsField } from '@/features/source-editor/extensions/spelling/misspelled-words'
import { cacheField } from '@/features/source-editor/extensions/spelling/cache'
import { spellingMenuField } from '@/features/source-editor/extensions/spelling/context-menu'
import {
  addLearnedWord,
  learnedWords,
} from '@/features/source-editor/extensions/spelling/learned-words'
import DictionaryModalContent from '@/features/dictionary/components/dictionary-modal-content'
import type { HunspellManager } from '@/features/source-editor/hunspell/HunspellManager'

type Message =
  | { type: 'spell'; words: string[] }
  | { type: 'suggest'; word: string }
  | { type: 'add_word'; word: string }
  | { type: 'remove_word'; word: string }

// Stands in for the Hunspell worker: flags the given words (in any case)
// unless they were added, and answers asynchronously like the worker.
class FakeHunspell {
  messages: Message[] = []
  added = new Set<string>()

  constructor(
    private readonly misspelled: string[],
    private readonly suggestions: Record<string, string[]> = {}
  ) {}

  flags(word: string) {
    const lower = word.toLowerCase()
    return this.misspelled.includes(lower) && !this.added.has(lower)
  }

  send(message: Message, callback: (result: any) => void) {
    this.messages.push(message)
    window.setTimeout(() => {
      switch (message.type) {
        case 'spell':
          callback({
            misspellings: message.words.flatMap((word, index) =>
              this.flags(word) ? [{ index }] : []
            ),
          })
          break
        case 'suggest':
          callback({ suggestions: this.suggestions[message.word] ?? [] })
          break
        case 'add_word':
          this.added.add(message.word.toLowerCase())
          callback({})
          break
        case 'remove_word':
          this.added.delete(message.word.toLowerCase())
          callback({})
          break
      }
    })
  }

  spellRequests() {
    return this.messages.flatMap(message =>
      message.type === 'spell' ? [message.words] : []
    )
  }

  asManager() {
    return this as unknown as HunspellManager
  }
}

const markedWords = (view: EditorView) => {
  const words: string[] = []
  view.state
    .field(misspelledWordsField)
    .between(0, view.state.doc.length, (from, to) => {
      words.push(view.state.doc.sliceString(from, to))
    })
  return words
}

const LANGUAGES = [
  { code: 'en_US', name: 'English (American)', dic: 'en_US' },
  { code: 'en_GB', name: 'English (British)', dic: 'en_GB' },
]

describe('Spelling in the source editor', function () {
  let container: HTMLElement
  let view: EditorView
  let originalLearnedWords: Set<string>
  let originalGetClientRects: Range['getClientRects']

  before(function () {
    // jsdom has no layout; the editor measures text to place the menu
    originalGetClientRects = window.Range.prototype.getClientRects
    window.Range.prototype.getClientRects = () => [] as any as DOMRectList
  })

  after(function () {
    window.Range.prototype.getClientRects = originalGetClientRects
  })

  beforeEach(function () {
    window.metaAttributesCache.set('ol-languages', LANGUAGES)
    originalLearnedWords = learnedWords.global
    learnedWords.global = new Set()
    container = document.createElement('div')
    document.body.appendChild(container)
    fetchMock.removeRoutes().clearHistory()
  })

  afterEach(function () {
    view?.destroy()
    container.remove()
    learnedWords.global = originalLearnedWords
    fetchMock.removeRoutes().clearHistory()
  })

  const createEditor = (doc: string, hunspell: FakeHunspell) => {
    view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [
          new LanguageSupport(LaTeXLanguage),
          spelling({
            spellCheckLanguage: 'en_US',
            hunspellManager: hunspell.asManager(),
          }),
        ],
      }),
    })
    // the word cache is shared by every editor on the page
    view.state.field(cacheField).reset()
    // the first update once the editor is editable starts the first check
    view.dispatch({})
    return view
  }

  const waitForMarks = (expected: string[]) =>
    waitFor(() => expect(markedWords(view)).to.deep.equal(expected), {
      timeout: 3000,
    })

  it('marks the words the dictionary flags, and sends it no code or links', async function () {
    const hunspell = new FakeHunspell(['colour', 'zzwrong'])
    createEditor(
      String.raw`The colour of zzwrong text \texttt{zzcode} https://zzlink.example.org/zzpath`,
      hunspell
    )

    await waitForMarks(['colour', 'zzwrong'])
    expect(hunspell.spellRequests()).to.deep.equal([
      ['The', 'colour', 'of', 'zzwrong', 'text'],
    ])
  })

  it('checks again in the new language, and stops checking when turned off', async function () {
    const american = new FakeHunspell(['colour', 'zzwrong'])
    const british = new FakeHunspell(['color', 'zzwrong'])
    createEditor('The colour and color of zzwrong text', american)
    await waitForMarks(['colour', 'zzwrong'])

    view.dispatch(
      setSpellCheckLanguage({
        spellCheckLanguage: 'en_GB',
        hunspellManager: british.asManager(),
      })
    )
    // marks from the old language go at once
    expect(markedWords(view)).to.deep.equal([])
    // and the words are checked again: the cache keeps languages apart
    await waitForMarks(['color', 'zzwrong'])
    expect(british.spellRequests()).to.deep.equal([
      ['The', 'colour', 'and', 'color', 'of', 'zzwrong', 'text'],
    ])

    view.dispatch(setSpellCheckLanguage({ spellCheckLanguage: '' }))
    expect(getSpellChecker(view.state)).to.equal(null)
    expect(markedWords(view)).to.deep.equal([])

    const requests = american.messages.length + british.messages.length
    view.dispatch({ changes: { from: 0, insert: 'zzwrong ' } })
    // longer than the pause after typing before a check
    await new Promise(resolve => window.setTimeout(resolve, 1200))
    expect(american.messages.length + british.messages.length).to.equal(
      requests
    )
    expect(markedWords(view)).to.deep.equal([])
  })

  it('clears marks when a flagged word becomes a comment or label without being edited itself', async function () {
    const hunspell = new FakeHunspell(['zzwrong'])
    createEditor('zzwrong word\nKeep zzwrong here', hunspell)
    await waitForMarks(['zzwrong', 'zzwrong'])

    // Comment out the first line without touching "zzwrong" itself
    view.dispatch({ changes: { from: 0, insert: '% ' } })
    await waitForMarks(['zzwrong'])

    // Wrap the remaining word in \label{...} without touching its letters
    const doc = view.state.doc.toString()
    const pos = doc.indexOf('zzwrong', doc.indexOf('\n'))
    view.dispatch({
      changes: [
        { from: pos, insert: '\\label{' },
        { from: pos + 'zzwrong'.length, insert: '}' },
      ],
    })
    await waitForMarks([])
  })

  it('stops marking a learned word, and marks it again once removed from the dictionary', async function () {
    fetchMock.post('/spelling/unlearn', 204)
    const hunspell = new FakeHunspell(['zzname'])
    createEditor('Zzname met zzname at the lab.', hunspell)
    await waitForMarks(['Zzname', 'zzname'])

    view.dispatch(addLearnedWord('zzname'))
    // the marks for the word and its capitalised form go at once
    expect(markedWords(view)).to.deep.equal([])
    expect([...learnedWords.global]).to.deep.equal(['zzname'])
    await waitFor(() =>
      expect(hunspell.messages).to.deep.include({
        type: 'add_word',
        word: 'zzname',
      })
    )
    // the visible text is checked again after the dictionary changes
    await waitFor(() => expect(hunspell.spellRequests()).to.have.length(2))
    await waitForMarks([])

    // Removing it in the dictionary dialog tells the server, then the editor
    render(<DictionaryModalContent handleHide={() => {}} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove from dictionary' })
    )

    await waitForMarks(['Zzname', 'zzname'])
    expect(fetchMock.callHistory.calls('/spelling/unlearn')).to.have.length(1)
    const [call] = fetchMock.callHistory.calls('/spelling/unlearn')
    expect(call.options.method).to.equal('post')
    expect(JSON.parse(call.options.body as string)).to.deep.equal({
      word: 'zzname',
    })
    expect(hunspell.messages).to.deep.include({
      type: 'remove_word',
      word: 'zzname',
    })
    expect(learnedWords.global.has('zzname')).to.be.false
    screen.getByText('Your custom dictionary is empty.')
  })

  describe('suggestions menu', function () {
    const pressSpellingShortcut = (options: KeyboardEventInit) =>
      view.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
          ...options,
        })
      )

    const openMenuAt = async (pos: number, shortcut: KeyboardEventInit) => {
      view.dispatch({ selection: { anchor: pos } })
      pressSpellingShortcut(shortcut)
      expect(view.state.field(spellingMenuField)).not.to.equal(null)
      const menu = await waitFor(() => {
        const menu = view.dom.querySelector<HTMLElement>(
          '.ol-cm-spelling-context-menu-tooltip .dropdown-menu'
        )
        expect(menu).not.to.equal(null)
        // the menu takes focus once the suggestions are in
        expect(document.activeElement).to.equal(menu)
        return menu!
      })
      return menu
    }

    const menuItems = (menu: HTMLElement) =>
      [...menu.querySelectorAll<HTMLElement>('.dropdown-item')].map(item =>
        item.textContent?.trim()
      )

    it('opens the menu at the right word when the page is scrolled', async function () {
      const hunspell = new FakeHunspell(['zzwrong'], { zzwrong: ['wrong'] })
      createEditor('A zzwrong word.', hunspell)
      await waitForMarks(['zzwrong'])

      // jsdom cannot lay out text or scroll. Only the viewport point hits the word.
      const posAtCoords = sinon.stub(view, 'posAtCoords').returns(0)
      posAtCoords.withArgs(sinon.match({ x: 40, y: 20 })).returns(4)
      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 20,
      })
      Object.defineProperty(event, 'pageY', { value: 120 })
      view.contentDOM.dispatchEvent(event)

      expect(event.defaultPrevented).to.be.true
      fireEvent.click(await screen.findByRole('menuitem', { name: 'wrong' }))
      expect(view.state.doc.toString()).to.equal('A wrong word.')
    })

    it('opens from the keyboard and closes with Escape or Tab', async function () {
      const hunspell = new FakeHunspell(['zzwrong'], {
        zzwrong: ['wrong', 'strong'],
      })
      createEditor('A zzwrong word.', hunspell)
      await waitForMarks(['zzwrong'])

      // Outside a flagged word the shortcut is left to other bindings
      view.dispatch({ selection: { anchor: 0 } })
      expect(pressSpellingShortcut({ ctrlKey: true })).to.be.true
      expect(view.state.field(spellingMenuField)).to.equal(null)

      const menu = await openMenuAt(4, { ctrlKey: true })
      const items = menuItems(menu)
      expect(items.slice(0, 3)).to.deep.equal([
        'wrong',
        'strong',
        'Add to dictionary',
      ])
      // and the language, which opens the settings
      expect(items[3]).to.match(/English \(American\)$/)
      expect(items).to.have.length(4)
      expect(hunspell.messages).to.deep.include({
        type: 'suggest',
        word: 'zzwrong',
      })

      fireEvent.keyDown(menu, { key: 'Escape' })
      expect(view.state.field(spellingMenuField)).to.equal(null)
      // and typing carries on in the editor
      expect(document.activeElement).to.equal(view.contentDOM)

      const reopened = await openMenuAt(4, { altKey: true })
      fireEvent.keyDown(reopened, { key: 'Tab' })
      expect(view.state.field(spellingMenuField)).to.equal(null)

      // switching language closes an open menu
      await openMenuAt(4, { ctrlKey: true })
      view.dispatch(
        setSpellCheckLanguage({
          spellCheckLanguage: 'en_GB',
          hunspellManager: new FakeHunspell([]).asManager(),
        })
      )
      expect(view.state.field(spellingMenuField)).to.equal(null)
    })

    it('replaces the word with a suggestion chosen with the keyboard', async function () {
      const user = userEvent.setup()
      const hunspell = new FakeHunspell(['zzwrong'], {
        zzwrong: ['wrong', 'strong'],
      })
      createEditor('A zzwrong word.', hunspell)
      await waitForMarks(['zzwrong'])

      await openMenuAt(4, { ctrlKey: true })
      await user.keyboard('{ArrowDown}{ArrowDown}')
      expect(document.activeElement?.textContent).to.equal('strong')
      await user.keyboard('{Enter}')

      await waitFor(() =>
        expect(view.state.doc.toString()).to.equal('A strong word.')
      )
      expect(view.state.field(spellingMenuField)).to.equal(null)
    })

    it('replaces the intended word if a remote edit moves it after the click', async function () {
      const hunspell = new FakeHunspell(['zzwrong'], { zzwrong: ['wrong'] })
      createEditor('A zzwrong word.', hunspell)
      await waitForMarks(['zzwrong'])

      await openMenuAt(4, { ctrlKey: true })
      fireEvent.click(screen.getByRole('menuitem', { name: 'wrong' }))
      view.dispatch({
        changes: { from: 0, insert: 'New ' },
        annotations: Transaction.remote.of(true),
      })

      await new Promise(resolve => window.setTimeout(resolve, 0))
      expect(view.state.doc.toString()).to.equal('New A wrong word.')
    })

    it('adds the word to the dictionary with a POST', async function () {
      const user = userEvent.setup()
      fetchMock.post('/spelling/learn', 204)
      const hunspell = new FakeHunspell(['zzwrong'], { zzwrong: ['wrong'] })
      createEditor('A zzwrong word, zzwrong again.', hunspell)
      await waitForMarks(['zzwrong', 'zzwrong'])

      await openMenuAt(4, { ctrlKey: true })
      await user.keyboard('{ArrowDown}{ArrowDown}')
      expect(document.activeElement?.textContent).to.equal('Add to dictionary')
      await user.keyboard('{Enter}')

      await waitForMarks([])
      const calls = fetchMock.callHistory.calls('/spelling/learn')
      expect(calls).to.have.length(1)
      expect(calls[0].options.method).to.equal('post')
      expect(JSON.parse(calls[0].options.body as string)).to.deep.equal({
        word: 'zzwrong',
      })
      expect(learnedWords.global.has('zzwrong')).to.be.true
      expect(hunspell.messages).to.deep.include({
        type: 'add_word',
        word: 'zzwrong',
      })
      expect(view.state.field(spellingMenuField)).to.equal(null)
    })

    it('reports a failure, closes the menu, and does not remember the word when POST /spelling/learn fails', async function () {
      const user = userEvent.setup()
      const toasts: string[] = []
      const onToast = (event: Event) =>
        toasts.push((event as CustomEvent).detail.key)
      window.addEventListener('ide:show-toast', onToast)
      try {
        fetchMock.post('/spelling/learn', 500)
        const hunspell = new FakeHunspell(['zzwrong'], { zzwrong: ['wrong'] })
        createEditor('A zzwrong word.', hunspell)
        await waitForMarks(['zzwrong'])

        await openMenuAt(4, { ctrlKey: true })
        await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')

        await waitFor(() =>
          expect(toasts).to.deep.equal(['settings:not-saved'])
        )
        expect(learnedWords.global.has('zzwrong')).to.be.false
        expect(view.state.field(spellingMenuField)).to.equal(null)
      } finally {
        window.removeEventListener('ide:show-toast', onToast)
      }
    })
  })

  describe('dictionary modal without an open editor', function () {
    it('removes the word from learnedWords.global so reopening the modal does not show it again', async function () {
      const user = userEvent.setup()
      fetchMock.post('/spelling/unlearn', 204)
      learnedWords.global = new Set(['zzsaved'])

      const first = render(<DictionaryModalContent handleHide={() => {}} />)
      await user.click(
        screen.getByRole('button', { name: 'Remove from dictionary' })
      )
      await waitFor(() => expect(screen.queryByText('zzsaved')).to.be.null)
      first.unmount()

      expect(learnedWords.global.has('zzsaved')).to.be.false
      render(<DictionaryModalContent handleHide={() => {}} />)
      expect(screen.queryByText('zzsaved')).to.be.null
    })
  })
})
