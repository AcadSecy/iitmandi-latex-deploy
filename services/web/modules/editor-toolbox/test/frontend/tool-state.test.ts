import { expect } from 'chai'
import { Tool, toolState, ToolSurroundings } from '../../frontend/js/tools'

const tool = (extra: Partial<Tool>) =>
  ({ id: 'x', group: 'draw', name: '', text: '', words: '', ...extra }) as Tool
const around = (
  commands: Record<string, boolean>,
  extra: Partial<ToolSurroundings> = {}
): ToolSurroundings => ({
  commands: new Map(
    Object.entries(commands).map(([id, disabled]) => [id, { disabled }])
  ),
  isPhone: false,
  canEdit: true,
  editorOpen: true,
  ...extra,
})

describe('whether a tool can be used', function () {
  const tex = tool({ command: 'draw', needs: 'tex' })

  it('needs its command, registered and enabled', function () {
    expect(toolState(tex, around({ draw: false }))).to.equal('ready')
    const plain = tool({ command: 'map' })
    expect(toolState(plain, around({ map: false }))).to.equal('ready')
    expect(toolState(plain, around({ map: true }))).to.equal('hidden')
    expect(toolState(plain, around({}))).to.equal('hidden')
  })

  it('says that a .tex file has to be open', function () {
    expect(toolState(tex, around({}))).to.equal('needs-tex')
    // to somebody who can only read, no file helps
    expect(toolState(tex, around({}, { canEdit: false }))).to.equal('hidden')
    // a file is open and still no command: this server has no such tool
    expect(toolState(tex, around({ 'insert-inline-math': false }))).to.equal(
      'hidden'
    )
  })

  it('says that a .bib file or a PDF is needed', function () {
    const bib = tool({ command: 'tidy', needs: 'bib' })
    expect(toolState(bib, around({ tidy: true }))).to.equal('needs-bib')
    expect(toolState(bib, around({}))).to.equal('hidden')
    expect(toolState(bib, around({ tidy: true }, { canEdit: false }))).to.equal(
      'hidden'
    )
    const pdf = tool({ command: 'present', needs: 'pdf' })
    expect(toolState(pdf, around({}))).to.equal('needs-pdf')
    expect(toolState(pdf, around({ present: true }))).to.equal('needs-pdf')
  })

  it('says that a file has to be open for what works in any file', function () {
    const any = tool({ command: 'snippets', needs: 'editor' })
    expect(toolState(any, around({}, { editorOpen: false }))).to.equal(
      'needs-tex'
    )
    expect(toolState(any, around({}))).to.equal('hidden')
  })

  it('hides what the server leaves out, and rail tabs on a phone', function () {
    expect(toolState({ ...tex, on: false }, around({ draw: false }))).to.equal(
      'hidden'
    )
    const tab = tool({ tab: 'project-health' })
    expect(toolState(tab, around({}))).to.equal('ready')
    expect(toolState(tab, around({}, { isPhone: true }))).to.equal('hidden')
    const wide = tool({ command: 'focus', phone: false })
    expect(toolState(wide, around({ focus: false }))).to.equal('ready')
    expect(
      toolState(wide, around({ focus: false }, { isPhone: true }))
    ).to.equal('hidden')
  })
})
