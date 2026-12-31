import { expect } from 'chai'
import { getClickedText } from '@/features/pdf-preview/util/clicked-text'

describe('getClickedText', function () {
  let textLayer: HTMLElement

  beforeEach(function () {
    textLayer = document.createElement('div')
    textLayer.innerHTML =
      '<span>The river is wide and the</span><br>' +
      '<span class="markedContent"><span>river</span><span> is cold.</span></span>'
    document.body.append(textLayer)
  })

  afterEach(function () {
    window.getSelection()?.removeAllRanges()
    textLayer.remove()
  })

  function select(start: Node, from: number, end: Node, to: number) {
    const selection = window.getSelection()!
    selection.setBaseAndExtent(start, from, end, to)
    return getClickedText(textLayer, selection)
  }

  const textOf = (index: number) =>
    textLayer.querySelectorAll('span:not(.markedContent)')[index].firstChild!

  it('gives the word and the text around it, with a break between lines', function () {
    expect(select(textOf(0), 4, textOf(0), 9)).to.deep.equal({
      text: 'river',
      before: 'The ',
      after: ' is wide and the\nriver is cold.',
    })
    expect(select(textOf(1), 0, textOf(1), 5)).to.deep.equal({
      text: 'river',
      before: 'The river is wide and the\n',
      after: ' is cold.',
    })
  })

  it('takes a selection that ends at the start of the next piece', function () {
    expect(select(textOf(1), 0, textOf(2), 0)).to.deep.equal({
      text: 'river',
      before: 'The river is wide and the\n',
      after: ' is cold.',
    })
  })

  it('leaves out the space that some systems select with a word', function () {
    expect(select(textOf(0), 4, textOf(0), 10)?.text).to.equal('river')
  })

  it('gives nothing without a word', function () {
    expect(select(textOf(0), 3, textOf(0), 4)).to.equal(undefined)
    expect(getClickedText(textLayer, null)).to.equal(undefined)
  })

  it('ignores a selection outside the text layer or in another document', function () {
    const outside = document.createElement('div')
    outside.textContent = 'toolbar button'
    const iframe = document.createElement('iframe')
    document.body.append(outside, iframe)

    try {
      expect(select(outside.firstChild!, 0, outside.firstChild!, 7)).to.equal(
        undefined
      )

      const iframeDoc = iframe.contentDocument!
      iframeDoc.body.textContent = 'iframe word'
      const iframeSelection = iframeDoc.getSelection()!
      iframeSelection.setBaseAndExtent(
        iframeDoc.body.firstChild!,
        0,
        iframeDoc.body.firstChild!,
        6
      )
      expect(getClickedText(textLayer, iframeSelection)).to.equal(undefined)
    } finally {
      outside.remove()
      iframe.remove()
    }
  })
})
