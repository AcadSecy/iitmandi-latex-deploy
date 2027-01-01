import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { includeAt } from '../../frontend/js/include-target'
import { savePicture } from '../../frontend/js/save-picture'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import {
  followInclude,
  insertFigure,
  replaceInclude,
} from '../../frontend/js/use-picture'

const DOC =
  '\\documentclass{article}\n\\begin{document}\n' +
  'A \\includegraphics[width=5cm]{pump} B\n\\end{document}\n'

describe('saving an edited picture', function () {
  it('asks the upload to keep an existing file if the draft name is taken', async function () {
    resetMeta()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      maxUploadSize: 100,
    } as any)
    const url = '/project/test/upload?folder_id=folder-id'
    fetchMock.post(url, { status: 422, body: { error: 'duplicate_file_name' } })
    try {
      const folder = {
        _id: 'folder-id',
        name: 'figures',
        docs: [],
        fileRefs: [],
        folders: [],
      }
      let error: unknown
      try {
        await savePicture(
          'test',
          folder,
          new Blob(['picture']),
          'pump.png',
          'png'
        )
      } catch (problem) {
        error = problem
      }
      expect(error).to.have.property('code', 'duplicate_file_name')
      const form = fetchMock.callHistory.lastCall(url)!.options.body as FormData
      expect(form.get('noOverwrite')).to.equal('true')
    } finally {
      fetchMock.removeRoutes().clearHistory()
      resetMeta()
    }
  })
})

describe('the new picture in the text', function () {
  const open = (doc = DOC, cursor = doc.indexOf('{pump')) => {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: [history()],
      }),
    })
    const target = includeAt(doc, cursor)
    followInclude(view, target)
    return { view, target }
  }
  const SAME = { isCropped: false, isTurned: false }

  it('takes the place of the old one, and one undo takes it back', function () {
    const { view, target } = open()
    // somebody else types before it
    view.dispatch({ changes: { from: 42, insert: 'New text. ' } })
    const before = view.state.doc.toString()
    expect(replaceInclude(view, target!, 'pump-edited.jpg', SAME)).to.equal(
      true
    )
    expect(view.state.doc.toString()).to.equal(
      before.replace('{pump}', '{pump-edited.jpg}')
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(before)
    view.destroy()
  })

  it('is not written over what somebody else changed', function () {
    const { view, target } = open()
    const at = DOC.indexOf('5cm')
    view.dispatch({ changes: { from: at, to: at + 1, insert: '7' } })
    const before = view.state.doc.toString()
    expect(replaceInclude(view, target!, 'x.jpg', SAME)).to.equal(false)
    expect(view.state.doc.toString()).to.equal(before)
    view.destroy()
  })

  it('makes a figure where there is none, with the package', function () {
    const doc =
      '\\documentclass{article}\n\\begin{document}\nText\n\\end{document}'
    const { view, target } = open(doc, doc.indexOf('Text') + 4)
    expect(target).to.equal(null)
    expect(insertFigure(view, 'img/my pump_1.jpg')).to.equal(true)
    const text = view.state.doc.toString()
    expect(text).to.include('\\usepackage{graphicx}')
    expect(text).to.include(
      'Text\n\\begin{figure}[htbp]\n    \\centering\n' +
        '    \\includegraphics[width=0.8\\linewidth]{img/my pump_1.jpg}\n' +
        '    \\caption{}\n    \\label{fig:my-pump-1}\n\\end{figure}'
    )
    // ready to type the caption
    const { head } = view.state.selection.main
    expect(text.slice(head - 9, head + 1)).to.equal('\\caption{}')
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
    view.destroy()
  })
})
