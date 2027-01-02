import { expect } from 'chai'
import { changeFor, readBib, valueOf } from '../../frontend/js/read-bib'
import { REFS } from './samples'

describe('check references: reading .bib files', function () {
  it('reads entries with their lines, words of @string and numbers', function () {
    const entries = readBib(REFS, 'refs.bib')
    expect(entries.map(({ key, line }) => [key, line])).to.deep.equal([
      ['rao2020', 3],
      ['iyer2019', 12],
      ['negi2018', 17],
      ['extra', 18],
      ['again', 19],
      ['rao2020', 25],
    ])
    expect(valueOf(entries[0], 'journal')).to.equal(
      'Journal of Geophysical Research'
    )
    expect(valueOf(entries[0], 'year')).to.equal('2020')
    expect(entries.every(({ isOpen }) => !isOpen)).to.equal(true)
    for (const entry of entries) {
      for (const { inner, value } of entry.fields.values()) {
        if (inner) expect(REFS.slice(inner.from, inner.to)).to.equal(value)
      }
    }
  })

  it('takes what it can of odd files', function () {
    const keys = (text: string) => readBib(text, '').map(({ key }) => key)
    expect(
      keys('% @article{no, title={x}}\n@article(yes, title="a {"} b")')
    ).to.deep.equal(['yes'])
    expect(keys('mail me@iit.ac.in or @home {no}')).to.deep.equal(['no'])
    expect(keys('@comment{@article{no,title={x}}}\n@misc{a,}')).to.deep.equal([
      'a',
    ])
    expect(keys('@misc{a:b_c-d/1, title={x}}@misc{b}')).to.deep.equal([
      'a:b_c-d/1',
      'b',
    ])
    expect(keys('')).to.deep.equal([])
  })

  it('goes on after an entry that is never closed', function () {
    const entries = readBib(
      '@article{a, title={never closed, year=2020\n}\n@article{b, title={Fine}}\n',
      ''
    )
    expect(entries.map(({ key, isOpen }) => [key, isOpen])).to.deep.equal([
      ['a', true],
      ['b', false],
    ])
  })

  it('joins pieces, and knows that they cannot be corrected in place', function () {
    const [entry] = readBib('@misc{a, date = "3~" # mar # { 2020}}', '')
    expect(entry.fields.get('date')!.value).to.equal('3~March 2020')
    expect(entry.fields.get('date')!.inner).to.equal(null)
  })

  it('changes one value in the file as it is now', function () {
    const fix = {
      key: 'again',
      field: 'pages',
      before: 'pp. 12--15',
      after: '12--15',
    }
    const now = `% typed above\n${REFS}`
    const change = changeFor(now, fix)!
    expect(
      now.slice(0, change.from) + change.insert + now.slice(change.to)
    ).to.equal(now.replace('pp. 12', '12'))
    expect(changeFor(now.replace('pp. 12', 'pp. 13'), fix)).to.equal(null)
    expect(changeFor('', fix)).to.equal(null)
  })

  it('reads 5000 entries quickly', function () {
    const text = Array.from(
      { length: 5000 },
      (_, i) => `@article{k${i},\n  title = {Title ${i}},\n  year = ${i}\n}\n`
    ).join('\n')
    const started = performance.now()
    expect(readBib(text, '')).to.have.length(5000)
    expect(performance.now() - started).to.be.lessThan(1500)
  })

  it('handles repeated unclosed @comment entries quickly', function () {
    const started = performance.now()
    expect(readBib('@comment{'.repeat(15_000), '')).to.deep.equal([])
    expect(performance.now() - started).to.be.lessThan(1000)
  })
})
