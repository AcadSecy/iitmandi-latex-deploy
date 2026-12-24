import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { BibtexFieldValue } from '../../../../shared/bibtex/bibtex-field-value.mts'
import { extension } from '../../frontend/js/extensions/bib-editor-extension'
import {
  BIB_DELETE_EVENT,
  BIB_ENTRIES_EVENT,
  BIB_WRITE_EVENT,
  dispatchBibMutation,
  type BibEntriesDetail,
} from '../../frontend/js/utils/bib-editor-events'

// What people's files look like: comments, abbreviations, Hindi, accents,
// braces in braces, quotes, odd spacing, and an entry that is not complete
const SOURCE = `% my references, please keep this line
@string{ieee = "IEEE Transactions"}
@preamble{"\\newcommand{\\noop}[1]{}"}

@article{sharma2020,
  author    = {Sharma, Asha and {IIT Mandi}},
  title     = {A {Hindi} title: हिंदी में शीर्षक},
  journal   = ieee # " on Things",
  year      = 2020,
  note      = "quoted, with a comma",
}

@comment{ an old entry
}
@Book{knuth, Author="Donald E. Knuth", title={The {\\TeX}book}, YEAR=1984, publisher = {Addison--Wesley}}

  @inproceedings {muller-2019,
     author = {M{\\"u}ller, J{\\"o}rg},
     title  = {Line one
               and line two},
     booktitle = {Proc. of X},
     year = {2019}
}
text between the entries stays as well
@misc{last, title={Last one}, howpublished={\\url{https://example.org/a_b%20c}}, year={2021}}
`

describe('what the bibliography editor writes', function () {
  let view: EditorView
  let detail: BibEntriesDetail
  const listen = (event: Event) => {
    detail = (event as CustomEvent<BibEntriesDetail>).detail
  }

  beforeEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      enableBibEditor: true,
    })
    document.addEventListener(BIB_ENTRIES_EVENT, listen)
    view = new EditorView({
      state: EditorState.create({
        doc: SOURCE,
        extensions: [
          history(),
          extension({ currentDoc: { currentDoc: { doc_id: 'doc' } } }),
        ],
      }),
    })
  })

  afterEach(function () {
    view.destroy()
    document.removeEventListener(BIB_ENTRIES_EVENT, listen)
  })

  const text = () => view.state.doc.toString()
  const find = (key: string) => detail.entries.find(e => e.entry.key === key)!

  function write(key: string, field: string, value: string) {
    const { entry } = find(key)
    return dispatchBibMutation(
      BIB_WRITE_EVENT,
      {
        entry: entry.setField(
          field,
          BibtexFieldValue.fromEditableString(value)
        ),
        mode: 'existing',
        entryId: entry.id,
        expectedEntry: entry,
        fieldTarget: { kind: 'field', name: field },
      },
      view
    )
  }

  it('changes nothing when a file is only opened', function () {
    expect(detail.entries.map(({ entry }) => entry.key)).to.deep.equal([
      'sharma2020',
      'knuth',
      'muller-2019',
      'last',
    ])
    expect(text()).to.equal(SOURCE)
  })

  for (const key of ['sharma2020', 'knuth', 'muller-2019', 'last']) {
    for (const [field, value] of [
      ['title', 'नया शीर्षक, a new {Title}'],
      ['year', '1999'],
      ['doi', '10.1000/xyz_1'],
    ]) {
      it(`leaves everything else alone: ${field} of ${key}`, function () {
        const { from, to, entry } = find(key)
        const others = entry
          .getFieldsArray()
          .filter(({ key: name }) => name.toLowerCase() !== field)
          .map(({ key: name, value: old }) => [name, String(old)])
        const before = SOURCE.slice(0, from)
        const after = SOURCE.slice(to)

        expect(write(key, field, value)).to.equal(true)

        expect(text().startsWith(before), 'text before').to.equal(true)
        expect(text().endsWith(after), 'text after').to.equal(true)
        const now = find(key).entry
        expect(now.getField(field).toEditableString()).to.equal(value)
        for (const [name, old] of others) {
          expect(String(now.getField(name)), name).to.equal(old)
        }
        expect(detail.entries).to.have.length(4)

        undo(view)
        expect(text()).to.equal(SOURCE)
      })
    }
  }

  it('deletes one entry only', function () {
    const { from, to, entry } = find('knuth')
    const event = new CustomEvent(BIB_DELETE_EVENT, {
      detail: { entryId: entry.id, view, accepted: false },
      cancelable: true,
    })
    document.dispatchEvent(event)
    expect(text()).to.not.contain('knuth')
    for (const part of [SOURCE.slice(0, from), SOURCE.slice(to)]) {
      expect(text()).to.contain(part.trim())
    }
    undo(view)
    expect(text()).to.equal(SOURCE)
  })

  it('does not write into a file that can only be read', function () {
    const { entry } = find('knuth')
    view.setState(
      EditorState.create({
        doc: SOURCE,
        extensions: [EditorState.readOnly.of(true), extension()],
      })
    )
    dispatchBibMutation(
      BIB_WRITE_EVENT,
      {
        entry: entry.setField(
          'title',
          BibtexFieldValue.fromEditableString('x')
        ),
        mode: 'existing',
        entryId: entry.id,
        fieldTarget: { kind: 'field', name: 'title' },
      },
      view
    )
    expect(text()).to.equal(SOURCE)
  })
})
