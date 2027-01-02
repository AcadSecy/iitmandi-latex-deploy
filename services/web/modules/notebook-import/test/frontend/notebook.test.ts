import { expect } from 'chai'
import {
  NotebookError,
  parseNotebook,
  plainOutput,
} from '../../frontend/js/notebook'
import { tablesOf } from '../../frontend/js/html-table'
import {
  bytesOf,
  preparePicture,
  printedShare,
  readPicture,
} from '../../frontend/js/pictures'
import { colours } from '../../frontend/js/code-colours'
import {
  code,
  FRAME,
  LEVELS,
  markdown,
  notebook,
  OLD,
  PNG,
  printed,
  REPORT,
  shown,
} from './samples'

const outputsOf = (...outputs: Record<string, unknown>[]) =>
  parseNotebook(notebook([code('x', outputs)]), 'a.ipynb').cells[0].outputs

describe('notebook: reading the file', function () {
  it('reads version 4', function () {
    const { name, language, cells, pictures } = parseNotebook(
      REPORT,
      'My rain.ipynb'
    )
    expect(name).to.equal('My rain')
    expect(language).to.equal('Python')
    expect(cells.map(({ kind }) => kind).join()).to.equal(
      'text,code,text,code,code'
    )
    expect(cells[3].outputs[0].type).to.equal('table')
    expect(pictures).to.have.length(1)
    expect(pictures[0].mime).to.equal('image/png')
  })

  it('reads version 3', function () {
    const { cells, pictures } = parseNotebook(OLD, 'lab.ipynb')
    expect(cells[0].source).to.equal('## Part 1')
    expect(cells[1].source).to.equal('print "hello"\nx')
    expect(cells[1].outputs).to.deep.equal([
      { type: 'text', text: 'hello\n[1, 2]', isWarning: false },
      { type: 'picture', picture: 'picture-1' },
      { type: 'error', name: 'NameError', message: 'no y' },
    ])
    expect(pictures[0].data).to.equal(PNG)
  })

  it('keeps one picture for repeated references to a cell attachment', function () {
    const { cells, pictures } = parseNotebook(
      notebook([
        {
          ...markdown(
            '![First](attachment:chart.png)\n\n![Again](attachment:chart.png)'
          ),
          attachments: { 'chart.png': { 'image/png': PNG } },
        },
      ]),
      'lab.ipynb'
    )
    expect(pictures).to.have.length(1)
    expect(cells[0].source).to.equal(
      '![First](notebook/picture-1)\n\n![Again](notebook/picture-1)'
    )
  })

  it('takes pictures out of text, also those of Colab', function () {
    const { cells, pictures } = parseNotebook(
      notebook([
        markdown(
          `![a](attachment:my%20plot.png) ![b][i]\n\n[i]: <data:image/png;base64,${PNG}>`,
          { attachments: { 'my plot.png': { 'image/png': PNG } } }
        ),
      ]),
      'a.ipynb'
    )
    expect(pictures).to.have.length(2)
    expect(cells[0].source).not.to.include('base64')
    expect(cells[0].source).to.include('![a](notebook/picture-')
  })

  it('knows what its author has hidden', function () {
    const { cells } = parseNotebook(
      notebook([
        code('a', [printed('x')], { cellView: 'form' }),
        code('b', [printed('x')], { tags: ['remove_output'] }),
        code('c', [], { jupyter: { source_hidden: true } }),
      ]),
      'a.ipynb'
    )
    expect(cells.map(cell => cell.hidesCode)).to.deep.equal([true, false, true])
    expect(cells[1].hidesOutput).to.equal(true)
  })

  it('takes the best form of a result', function () {
    expect(
      outputsOf(
        shown({ 'text/latex': '$x$', 'image/png': PNG, 'text/plain': 'x' }),
        shown({ 'text/html': '<b>x</b>', 'text/plain': 'plain' }),
        shown({ 'text/html': '<div></div>', 'text/plain': '<a.B object>' }),
        shown({ 'text/plain': '[<matplotlib.lines.Line2D at 0x7f12ab>]' }),
        shown({ 'application/vnd.plotly.v1+json': {} })
      ).map(({ type }) => type)
    ).to.deep.equal(['latex', 'text', 'other', 'other'])
  })

  it('cleans what a terminal would show', function () {
    expect(plainOutput('\u001b[0;31mred\u001b[0m')).to.equal('red')
    expect(plainOutput('\r10%\r50%\r100%\ndone  \n')).to.equal('100%\ndone')
    expect(plainOutput('abc\b\bX')).to.equal('aX')
    expect(
      outputsOf(printed('a'), printed('b\n'), printed('w', 'stderr'))
    ).to.deep.equal([
      { type: 'text', text: 'ab', isWarning: false },
      { type: 'text', text: 'w', isWarning: true },
    ])
  })

  it('says what is wrong with a file', function () {
    const problem = (text: string) => {
      try {
        parseNotebook(text, 'a.ipynb')
        return null
      } catch (error) {
        return (error as NotebookError).problem
      }
    }
    expect(problem('')).to.equal('not-json')
    expect(problem(REPORT.slice(0, -20))).to.equal('not-json')
    expect(problem('[1]')).to.equal('not-notebook')
    expect(problem('{"cells": 5}')).to.equal('not-notebook')
    expect(problem('{"nbformat": 2, "nbformat_minor": 0}')).to.equal('old')
    expect(problem(notebook([code('')]))).to.equal('empty')
    // parts that are not as they should be do no harm
    expect(
      problem(
        '{"cells":[null,3,{"cell_type":"code","source":7,"outputs":[null,{"output_type":"stream"}]},{"cell_type":"markdown","source":["a",null]}]}'
      )
    ).to.equal(null)
  })
})

describe('notebook: tables', function () {
  it('reads a table of pandas', function () {
    const [table] = tablesOf(FRAME)
    expect(table).to.deep.equal({
      head: [['', 'rain_mm', 'trend', 'type'].map(text => ({ text, span: 1 }))],
      rows: [
        ['0', '1100.5', '-0.25', 'wet & windy'],
        ['1', 'NaN', '1.5e-05', '100% dry'],
      ],
      labels: 1,
      columns: 4,
      note: '500 rows × 3 columns',
    })
  })

  it('reads levels of columns, and cells over several rows', function () {
    const [table] = tablesOf(LEVELS)
    expect(table.head[0]).to.deep.equal([
      { text: '', span: 1 },
      { text: 'marks', span: 2 },
      { text: 'age', span: 1 },
    ])
    // the name of the rows joins the line above
    expect(table.head).to.have.length(2)
    expect(table.head[1].map(({ text }) => text)).to.deep.equal([
      'branch',
      'mean',
      'std',
      'mean',
    ])
    const [other] = tablesOf(
      '<table><tr><th>a</th><th>b</th></tr><tr><td rowspan="2">1</td><td>2</td></tr><tr><td>3</td></tr></table>'
    )
    expect(other.rows).to.deep.equal([
      ['1', '2'],
      ['', '3'],
    ])
  })

  it('never runs or keeps anything of the page', function () {
    const [table] = tablesOf(
      '<table><tr><td onclick="x()">1<script>window.hurt = 1</script></td><td>2</td></tr></table>'
    )
    expect(table.columns).to.equal(2)
    expect('hurt' in window).to.equal(false)
    expect(tablesOf('<p>none</p>')).to.deep.equal([])
    expect(tablesOf('<table><tr><td><img src="x"></td></tr></table>')).to.eql(
      []
    )
  })
})

describe('notebook: pictures', function () {
  it('reads the size of a PNG, and refuses one that was cut off', async function () {
    const bytes = bytesOf(PNG)!
    expect(readPicture(bytes)).to.deep.equal({
      extension: 'png',
      width: 1,
      height: 1,
    })
    expect(readPicture(bytes.slice(0, 50))).to.equal(null)
    const picture = { id: 'p', mime: 'image/png', alt: '' }
    expect(await preparePicture({ ...picture, data: '%%%' })).to.deep.equal({
      id: 'p',
      problem: 'damaged',
    })
    expect(await preparePicture({ ...picture, data: 'AAAA' })).to.have.property(
      'problem',
      'damaged'
    )
  })

  it('reads the size of a JPEG', function () {
    const bytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, 1, 0x2c, 2,
      0x58, 3,
    ])
    expect(readPicture(bytes)).to.deep.equal({
      extension: 'jpg',
      width: 600,
      height: 300,
    })
  })

  it('returns null for a short PNG ending before the header dimensions', function () {
    const crafted = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45,
      0x4e, 0x44, 0, 0, 0, 0,
    ])
    expect(readPicture(crafted)).to.equal(null)
  })

  it('prints pictures as wide as they look', function () {
    const share = (width: number, height: number, twoColumns = false) =>
      printedShare(
        {
          id: '',
          blob: new Blob(),
          extension: 'png',
          alt: '',
          wasConverted: false,
          width,
          height,
        },
        twoColumns
      )
    expect(share(640, 480)).to.equal(0.8)
    expect(share(1200, 300)).to.equal(1)
    expect(share(210, 210)).to.equal(0.3)
    // a tall one has to fit on the page
    expect(share(600, 1200)).to.be.at.most(0.5)
    expect(share(640, 480, true)).to.equal(1)
  })
})

describe('notebook: colours of the preview', function () {
  it('finds words, strings and comments, and loses nothing', function () {
    const source = 'for x in "a # b":  # note\n    print(x)'
    const pieces = colours(source)
    expect(pieces.map(({ text }) => text).join('')).to.equal(source)
    expect(
      pieces.filter(({ kind }) => kind).map(({ kind, text }) => [kind, text])
    ).to.deep.equal([
      ['word', 'for'],
      ['word', 'in'],
      ['string', '"a # b"'],
      ['comment', '# note'],
    ])
  })
})

describe('notebook: large and odd results', function () {
  const plain = (text: string) => outputsOf(shown({ 'text/plain': text }))

  it('knows the names of objects, in long lists too', function () {
    const layers = Array.from(
      { length: 40 },
      (_, i) => `<keras.layers.Dense at 0x7f${i}>`
    ).join(',\n ')
    for (const text of [
      '<Axes: title={"center": "Rain"}>',
      `[${layers}]`,
      `[${layers},\n ...]`,
      "Text(0.5, 1.0, 'Rain in (Mandi)')",
      '(array([1., 2.]), array([0., 1.]), <BarContainer object of 2 artists>)',
    ]) {
      const started = Date.now()
      const found = plain(text).filter(({ type }) => type === 'text')
      expect(found, text).to.deep.equal([])
      expect(Date.now() - started).to.be.below(1000)
    }
  })

  it('keeps what is more than such a name', function () {
    for (const text of [
      '[<a.B at 0x7f1>, 3]',
      'array([1, 2])',
      '...',
      '<b>object</b>',
      '5 < 6',
    ]) {
      expect(plain(text), text).to.have.length(1)
    }
  })

  it('reads a line with very many spaces at once', function () {
    const started = Date.now()
    expect(plainOutput(`a${' '.repeat(200_000)}b  \n\n`)).to.have.length(
      200_002
    )
    expect(Date.now() - started).to.be.below(1000)
  })

  it('ignores prototype names in notebook metadata language', function () {
    const read = parseNotebook(
      JSON.stringify({
        nbformat: 4,
        metadata: { language_info: { name: 'constructor' } },
        cells: [{ cell_type: 'code', source: 'x = 1', outputs: [] }],
      }),
      'proto.ipynb'
    )
    expect(read.language).to.equal(null)
  })
})
