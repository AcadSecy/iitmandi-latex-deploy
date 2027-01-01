import { expect } from 'chai'
import { readGuide, textOf } from '../../frontend/js/guide'
import {
  excerpt,
  findSections,
  isHit,
  marks,
  queryWords,
} from '../../frontend/js/find-sections'
import { PAGE } from './page'

const sections = readGuide(PAGE)
const find = (query: string) =>
  findSections(sections, query).map(({ id }) => id)

describe('search the guide: reading the page', function () {
  it('splits the page at headings and questions', function () {
    expect(
      sections.map(({ id, title, parent }) => [id, title, parent])
    ).to.deep.equal([
      ['sharing', 'Sharing and collaborating', ''],
      ['inserting', 'Insert equations, plots, tables', ''],
      ['paste', 'Tables from Excel', 'Insert equations, plots, tables'],
      ['hindi', 'Hindi in a template', 'Insert equations, plots, tables'],
      ['faq', 'Common questions', ''],
      ['faq-errors', 'How do I read a compile error?', 'Common questions'],
    ])
  })

  it('keeps lists, code and links, and leaves pictures out', function () {
    const [sharing] = sections
    expect(sharing.blocks).to.deep.equal([
      {
        type: 'text',
        runs: [
          { text: 'Open ' },
          { text: 'Share', strong: true },
          { text: ' and invite a friend. See ' },
          { text: 'Hindi', section: 'hindi' },
          { text: ' or ' },
          { text: 'write to us', href: '/report-problem' },
          { text: '.' },
        ],
      },
      {
        type: 'list',
        numbered: true,
        items: [
          [{ type: 'text', runs: [{ text: 'First' }] }],
          [
            { type: 'text', runs: [{ text: 'Second' }] },
            {
              type: 'list',
              numbered: false,
              items: [[{ type: 'text', runs: [{ text: 'inner' }] }]],
            },
          ],
        ],
      },
    ])
    expect(textOf(sharing.blocks)).to.equal(
      'Open Share and invite a friend. See Hindi or write to us. First Second inner'
    )
    expect(sections[3].blocks.at(-1)).to.deep.equal({
      type: 'code',
      text: '\\usepackage{polyglossia}\n  \\setotherlanguage{hindi}',
    })
  })

  it('has no button that leads nowhere', function () {
    const [section] = readGuide(
      '<div class="help-article"><h2 id="a">A</h2><ul><li><a href="#top">Up</a> <a href="#a">A</a></li></ul></div>'
    )
    const [list] = section.blocks
    expect(list.type === 'list' && list.items[0]).to.deep.equal([
      {
        type: 'text',
        runs: [
          { text: 'Up', href: '/learn#top' },
          { text: ' ' },
          { text: 'A', section: 'a' },
        ],
      },
    ])
  })

  it('takes no scripts and no odd addresses', function () {
    const [section] = readGuide(
      '<div class="help-article"><h2 id="a">A</h2><p>x<script>alert(1)</script><a href="javascript:alert(1)">b</a><a href="//evil.example">c</a></p></div>'
    )
    expect(section.blocks).to.deep.equal([
      { type: 'text', runs: [{ text: 'x' }, { text: 'b' }, { text: 'c' }] },
    ])
  })

  it('says nothing about a page that is not the guide', function () {
    expect(readGuide('<h1>Sign in</h1>')).to.deep.equal([])
    expect(readGuide('')).to.deep.equal([])
  })
})

describe('search the guide: finding', function () {
  it('finds by heading, by text, and with a slip', function () {
    expect(find('share my project')[0]).to.equal('sharing')
    expect(find('shared')[0]).to.equal('sharing')
    expect(find('excel')[0]).to.equal('paste')
    expect(find('hidni')).to.include('hindi')
    expect(find('invite a freind')[0]).to.equal('sharing')
    expect(find('errors')[0]).to.equal('faq-errors')
    expect(find('quantum')).to.deep.equal([])
    expect(find('  ')).to.deep.equal([])
  })

  it('marks the words that were found', function () {
    const words = queryWords('How do I share tables?')
    expect(words).to.deep.equal(['shar', 'tabl'])
    expect(marks('Tables to share, now', words)).to.deep.equal([
      { text: 'Tables', hit: true },
      { text: ' to ', hit: false },
      { text: 'share', hit: true },
      { text: ', now', hit: false },
    ])
    expect(isHit('Hindi', ['hidni'])).to.equal(true)
    expect(marks('No query', [])).to.deep.equal([
      { text: 'No query', hit: false },
    ])
  })

  it('shows the part of a long text that has the words', function () {
    const text = `${'Nothing here at all. '.repeat(20)}The button is called Recompile and it is green. ${'More words follow. '.repeat(20)}`
    const shown = excerpt(text, ['recompile'])
    expect(shown).to.match(/^The button is called Recompile/)
    expect(shown.length).to.be.lessThan(155)
    expect(shown).to.match(/…$/)
    expect(excerpt('Short.', ['x'])).to.equal('Short.')
  })
})
