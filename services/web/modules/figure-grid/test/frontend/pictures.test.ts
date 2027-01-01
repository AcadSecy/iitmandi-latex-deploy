import { expect } from 'chai'
import type { Folder } from '../../../../types/folder'
import {
  graphicsFolders,
  latexPath,
  picturesIn,
  ratioInFile,
} from '../../frontend/js/pictures'

const folder = (name: string, files: string[], folders: Folder[] = []) =>
  ({
    _id: name,
    name,
    docs: [],
    fileRefs: files.map(name => ({ _id: name, name, hash: name })),
    folders,
  }) as unknown as Folder

describe('the pictures of the project', function () {
  it('lists what LaTeX can show, and names the rest', function () {
    const { pictures, unusable } = picturesIn(
      folder(
        'rootFolder',
        ['b10.png', 'b2.JPG', 'data.csv', 'old.gif'],
        [folder('my plots', ['a b.pdf', 'c#.eps', 'd.svg'])]
      )
    )
    expect(
      pictures.map(({ path, kind, badName }) => [path, kind, badName])
    ).to.deep.equal([
      ['b2.JPG', 'image', false],
      ['b10.png', 'image', false],
      ['my plots/a b.pdf', 'pdf', false],
      ['my plots/c#.eps', 'eps', true],
    ])
    expect(unusable).to.deep.equal(['old.gif', 'my plots/d.svg'])
  })

  it('finds the folders of \\graphicspath', function () {
    const main =
      '\\documentclass{article}\n% \\graphicspath{{no/}}\n\\graphicspath{ {./images/} {../plots/}{bare} }'
    expect(graphicsFolders(main, 'main.tex')).to.deep.equal(['images/'])
    expect(graphicsFolders(main, 'thesis/main.tex')).to.deep.equal([
      'thesis/images/',
      'plots/',
    ])
  })

  it('writes the path that LaTeX needs', function () {
    const files = ['images/a.png', 'plots/a.png', 'plots/b c.png']
    const path = (picture: string, main: string, folders: string[] = []) =>
      latexPath(picture, main, folders, name => files.includes(name))
    expect(path('images/a.png', 'main.tex')).to.equal('images/a.png')
    expect(path('images/a.png', 'main.tex', ['images/'])).to.equal('a.png')
    expect(path('plots/b c.png', 'main.tex', ['plots/'])).to.equal('b c.png')
    // another picture with this name would be found first
    expect(path('plots/a.png', 'main.tex', ['images/', 'plots/'])).to.equal(
      'plots/a.png'
    )
    expect(path('images/a.png', 'thesis/main.tex')).to.equal('../images/a.png')
    expect(path('thesis/x/a.png', 'thesis/main.tex')).to.equal('x/a.png')
    expect(path('a.png', 'main.tex', [''])).to.equal('a.png')
  })

  it('reads the shape of a PDF or EPS file', function () {
    expect(ratioInFile('/MediaBox [0 0 200 100]', 'pdf')).to.equal(2)
    expect(
      ratioInFile('/MediaBox[0 0 200 100]/CropBox [ 50 0 150 100 ]', 'pdf')
    ).to.equal(1)
    expect(ratioInFile('/Rotate 90 /MediaBox [0 0 200 100]', 'pdf')).to.equal(
      0.5
    )
    expect(ratioInFile('%%BoundingBox: 10 10 110 60\n', 'eps')).to.equal(2)
    expect(ratioInFile('%%BoundingBox: (atend)', 'eps')).to.equal(null)
    expect(ratioInFile('', 'pdf')).to.equal(null)
  })
})
