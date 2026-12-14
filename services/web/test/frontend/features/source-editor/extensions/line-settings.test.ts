import { expect } from 'chai'
import { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  lineWrapping,
  setLineWrapping,
} from '../../../../../frontend/js/features/source-editor/extensions/line-wrapping'
import {
  lineNumbersSetting,
  setLineNumbers,
} from '../../../../../frontend/js/features/source-editor/extensions/line-numbers'

const doc = `\\documentclass{article}
\\begin{document}
Hello world
\\end{document}`

describe('line numbers and line wrapping settings', function () {
  let view: EditorView
  let container: HTMLElement

  beforeEach(function () {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(function () {
    view?.destroy()
    container?.remove()
  })

  function createView(extensions: Extension[]) {
    view = new EditorView({ parent: container, doc, extensions })
    return view
  }

  const wraps = () => view.contentDOM.classList.contains('cm-lineWrapping')
  const hasLineNumbers = () =>
    view.dom.querySelector('.cm-lineNumbers') !== null

  it('wraps long lines by default and stops when the setting is off', function () {
    createView([lineWrapping(true, false)])
    expect(wraps()).to.equal(true)

    view.dispatch(setLineWrapping(false, false))
    expect(wraps()).to.equal(false)

    view.dispatch(setLineWrapping(true, false))
    expect(wraps()).to.equal(true)
  })

  it('always wraps in the visual editor', function () {
    createView([lineWrapping(false, true)])
    expect(wraps()).to.equal(true)
  })

  it('shows line numbers unless the setting is off', function () {
    createView([lineNumbersSetting(true, false)])
    expect(hasLineNumbers()).to.equal(true)

    view.dispatch(setLineNumbers(false, false))
    expect(hasLineNumbers()).to.equal(false)

    view.dispatch(setLineNumbers(true, false))
    expect(hasLineNumbers()).to.equal(true)
  })

  it('keeps line numbers in the visual editor', function () {
    createView([lineNumbersSetting(false, true)])
    expect(hasLineNumbers()).to.equal(true)
  })
})
