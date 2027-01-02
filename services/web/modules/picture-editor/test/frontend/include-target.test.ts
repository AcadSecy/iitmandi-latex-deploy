import { expect } from 'chai'
import {
  findPath,
  includeAt,
  renamedInclude,
} from '../../frontend/js/include-target'

const at = (marked: string) => {
  const cursor = marked.indexOf('¦')
  return includeAt(marked.replace('¦', ''), cursor)
}
const SAME = { isCropped: false, isTurned: false }

describe('the picture at the cursor', function () {
  it('is the command that the cursor is in', function () {
    expect(
      at('a \\includegraphics[width=5cm]{im¦g/a.jpg} \\includegraphics{b}')
    ).to.include({ name: 'img/a.jpg', from: 2 })
    expect(
      at('\\includegraphics\n  [width=\\linewidth,\n angle=90]{a b.png¦}')
    ).to.include({ name: 'a b.png' })
  })

  it('is the only one on the line or in the figure', function () {
    expect(at('¦\\centering \\includegraphics{a}')?.name).to.equal('a')
    expect(
      at(
        '\\begin{figure}\n\\includegraphics{a}\n\\caption{T¦ext}\n\\end{figure}'
      )?.name
    ).to.equal('a')
    expect(
      at(
        '\\begin{figure}\n\\includegraphics{a}\n\\includegraphics{b}\n¦\\end{figure}'
      )
    ).to.equal(null)
    expect(at('\\includegraphics{a}\n\nText¦')).to.equal(null)
  })

  it('is not in a comment or in verbatim text', function () {
    expect(at('% \\includegraphics{a¦}')).to.equal(null)
    expect(
      at('\\begin{verbatim}\n\\includegraphics{a¦}\n\\end{verbatim}')
    ).to.equal(null)
    expect(at('\\verb|\\includegraphics{a¦}|')).to.equal(null)
  })

  it('is found in the project as LaTeX finds it', function () {
    const paths = ['a.png', 'img/a.png', 'img/b.JPG', 'x/c.jpg', 'y/c.jpg']
    expect(findPath('a', paths, [''])).to.equal('a.png')
    expect(findPath('img/b', paths, [''])).to.equal('img/b.JPG')
    expect(findPath('b', paths, ['', 'img/'])).to.equal('img/b.JPG')
    expect(findPath('../img/a.png', paths, ['text/'])).to.equal('img/a.png')
    // one that fits is enough, two are not
    expect(findPath('b.JPG', paths, [''])).to.equal('img/b.JPG')
    expect(findPath('c', paths, [''])).to.equal(null)
    expect(findPath('', paths, [''])).to.equal(null)
  })

  it('names the new picture and keeps the rest', function () {
    const target = at('\\includegraphics[width=5cm]{img/a¦}')!
    expect(renamedInclude(target, 'a-edited.jpg', SAME)).to.deep.equal({
      text: '\\includegraphics[width=5cm]{img/a-edited.jpg}',
      dropped: [],
    })
  })

  it('takes out options that were for the old picture', function () {
    const target = at(
      '\\includegraphics[angle=-90, trim={1cm 2cm 0 0}, clip, width=.5\\linewidth]{a¦}'
    )!
    expect(
      renamedInclude(target, 'n.jpg', { isCropped: true, isTurned: false })
    ).to.deep.equal({
      text: '\\includegraphics[angle=-90, width=.5\\linewidth]{n.jpg}',
      dropped: ['trim={1cm 2cm 0 0}', 'clip'],
    })
    expect(
      renamedInclude(target, 'n.jpg', { isCropped: false, isTurned: true }).text
    ).to.equal('\\includegraphics[width=.5\\linewidth]{n.jpg}')
  })

  it('puts another picture in its place with its own path', function () {
    const target = at('\\includegraphics[page=2,width=5cm]{plots/a.pdf¦}')!
    expect(
      renamedInclude(target, 'img/n.jpg', { ...SAME, isSame: false }).text
    ).to.equal('\\includegraphics[width=5cm]{img/n.jpg}')
  })

  it('keeps quotes around a path with spaces', function () {
    const target = at(
      '\\includegraphics[width=0.5\\linewidth]{"my folder/photo.png"¦}'
    )!
    expect(renamedInclude(target, 'photo-edited.png', SAME).text).to.equal(
      '\\includegraphics[width=0.5\\linewidth]{"my folder/photo-edited.png"}'
    )
  })
})
