import { expect } from 'chai'
import { synctexFilePath } from '@/features/pdf-preview/util/synctex-path'

describe('synctexFilePath', function () {
  it('adds /./ after a root folder containing (', function () {
    expect(synctexFilePath('Thesis (v2)/ch1.tex', 'Thesis (v2)')).to.equal(
      'Thesis (v2)/./ch1.tex'
    )
  })

  it('adds /./ after root folders containing + or starting with *', function () {
    expect(synctexFilePath('C++ notes/a.tex', 'C++ notes')).to.equal(
      'C++ notes/./a.tex'
    )
    expect(synctexFilePath('*x/a.tex', '*x')).to.equal('*x/./a.tex')
  })

  it('leaves a file in a sibling folder with the same prefix unchanged', function () {
    expect(synctexFilePath('Theses2/a.tex', 'Theses')).to.equal('Theses2/a.tex')
    expect(synctexFilePath('Theses/a.tex', 'Theses')).to.equal(
      'Theses/./a.tex'
    )
  })

  it('leaves the path unchanged when the root is at the top level', function () {
    expect(synctexFilePath('chap/ch1.tex', '')).to.equal('chap/ch1.tex')
  })
})
