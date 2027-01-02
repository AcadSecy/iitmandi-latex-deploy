import { expect } from 'chai'
import i18n, { TFunction } from 'i18next'
import { getHowTos } from '../../frontend/js/how-to'
import { oneSlip, search, tokens } from '../../frontend/js/search'
import { getTools } from '../../frontend/js/tools'
import { iconOf } from '../../frontend/js/tool-icons'
import { Toolbox } from '@phosphor-icons/react'

const t = ((key: string) => i18n.t(key)) as TFunction

describe('searching the toolbox', function () {
  const all = () => [...getTools(t), ...getHowTos(t)]
  const first = (query: string) => search(all(), query)[0]?.id

  const everyday: Record<string, string> = {
    'line spacing': 'page-setup',
    'double spacing': 'page-setup',
    'how do i change the margin': 'page-setup',
    'times new roman': 'page-setup',
    'font size': 'page-setup',
    footnote: 'footnote',
    'foot notes': 'footnote',
    'page number': 'page-numbers',
    'remove page number': 'no-page-number',
    'table of contents': 'contents',
    toc: 'contents',
    bullet: 'bullets',
    'bullet points': 'bullets',
    landscape: 'landscape',
    excel: 'excel-table',
    'photo of notes': 'handwriting',
    handwriting: 'handwriting',
    graph: 'plot',
    'bar chart': 'chart',
    timeline: 'gantt',
    'flow chart': 'flowchart',
    flowchrat: 'flowchart',
    resistor: 'circuit',
    'word count': 'word-count',
    'number of words': 'word-count',
    'convert to word': 'word-export',
    docx: 'word-export',
    'flash cards': 'revision-cards',
    'cheat sheet': 'formula-sheet',
    'slide show': 'presentation',
    'old version': 'history',
    'dark mode': 'settings',
    'spell check': 'settings',
    'two columns': 'columns',
    'page break': 'new-page',
    'cover page': 'title',
    'insert picture': 'picture',
    image: 'picture',
    'image moves': 'picture-place',
    'wrap text': 'picture-beside-text',
    'text colour': 'text-color',
    'text color': 'text-color',
    highlight: 'highlight',
    underline: 'bold',
    'merge cells': 'merge-cells',
    'table too wide': 'wide-table',
    'square root': 'fraction',
    'greek letters': 'symbol',
    piecewise: 'cases',
    hindi: 'hindi-typing',
    rupee: 'rupee',
    python: 'code',
    references: 'bibliography',
    hyperlink: 'link',
    header: 'header-footer',
    centre: 'center',
    screenshot: 'paste-picture',
    'ctrl s': 'save',
    'find and replace': 'find',
  }
  for (const [query, id] of Object.entries(everyday)) {
    it(`leads from "${query}" to ${id}`, function () {
      expect(first(query)).to.equal(id)
    })
  }

  it('shows only what matches the most words', function () {
    const ids = search(all(), 'table of contents').map(({ id }) => id)
    expect(ids).to.deep.equal(['contents'])
  })

  it('finds nothing for nothing and for nonsense', function () {
    for (const query of ['', '   ', '!?', 'zzqxv']) {
      expect(search(all(), query)).to.deep.equal([])
    }
  })

  it('works while somebody is still typing', function () {
    expect(first('foot')).to.equal('footnote')
    expect(search(all(), 'marg').map(({ id }) => id)).to.include('page-setup')
  })

  it('takes words apart, accents and other scripts included', function () {
    expect(tokens(' 1.5 Spacing, naïve\\x ')).to.deep.equal([
      '1.5',
      'spacing',
      'naive',
      'x',
    ])
    expect(tokens('परिचय')).to.have.length(1)
  })

  it('forgives one slip', function () {
    for (const slip of ['margn', 'margiin', 'magrin', 'nargin', 'margin']) {
      expect(oneSlip(slip, 'margin'), slip).to.be.true
    }
    for (const other of ['marg', 'morgen', 'margins2']) {
      expect(oneSlip(other, 'margin'), other).to.be.false
    }
  })
})

describe('the lists of the toolbox', function () {
  it('have different ids, a text for everything and an icon for each tool', function () {
    const tools = getTools(t)
    const howTos = getHowTos(t)
    const ids = [...tools, ...howTos].map(({ id }) => id)
    expect(new Set(ids).size).to.equal(ids.length)
    for (const { id, name } of [...tools, ...howTos]) {
      expect(name, id)
        .to.match(/\S/)
        .and.not.to.match(/^toolbox_/)
    }
    for (const { id, text, command, tab } of tools) {
      expect(text, id).not.to.match(/^toolbox_/)
      expect(Boolean(command) !== Boolean(tab), id).to.be.true
      expect(iconOf(id), id).not.to.equal(Toolbox)
    }
    expect(howTos.length).to.be.at.least(40)
  })

  it('has lines of LaTeX that close what they open', function () {
    for (const { id, preamble = '', body = '', note } of getHowTos(t)) {
      expect(preamble + body + (note ?? ''), id).not.to.equal('')
      const code = `${preamble}\n${body}`.replace(/\\[{}]/g, '')
      expect(code.split('{').length, id).to.equal(code.split('}').length)
      const names = (command: string) =>
        [...code.matchAll(new RegExp(`\\\\${command}\\{([^}]+)\\}`, 'g'))]
          .map(match => match[1])
          .sort()
      expect(names('begin'), id).to.deep.equal(names('end'))
      expect(preamble, id).not.to.include('\\begin')
      expect(body, id).not.to.include('\\usepackage')
    }
  })
})
