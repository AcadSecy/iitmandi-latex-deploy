import { expect } from 'chai'
import {
  figureLine,
  graphicsPath,
  isFigureFile,
} from '../../../../../frontend/js/features/file-tree/util/copy-path'

describe('copy path', function () {
  describe('isFigureFile', function () {
    it('takes the image types \\includegraphics can include', function () {
      expect(isFigureFile('plot.png')).to.be.true
      expect(isFigureFile('scan.JPG')).to.be.true
      expect(isFigureFile('diagram.pdf')).to.be.true
      expect(isFigureFile('old.eps')).to.be.true
    })

    it('leaves out other files', function () {
      expect(isFigureFile('main.tex')).to.be.false
      expect(isFigureFile('logo.svg')).to.be.false
      expect(isFigureFile('.png')).to.be.false
      expect(isFigureFile('png')).to.be.false
    })
  })

  describe('graphicsPath', function () {
    it('drops the extension when LaTeX finds the file without it', function () {
      expect(graphicsPath('figures/plot.png', ['plot.png'])).to.equal(
        'figures/plot'
      )
      expect(graphicsPath('plot.pdf', ['plot.pdf', 'main.tex'])).to.equal(
        'plot'
      )
    })

    it('keeps it when another file has the same name before the extension', function () {
      expect(
        graphicsPath('figures/plot.png', ['plot.png', 'plot.pdf'])
      ).to.equal('figures/plot.png')
      expect(graphicsPath('figures/plot.png', ['plot.png', 'plot'])).to.equal(
        'figures/plot.png'
      )
    })

    it('keeps it when another dot or a space could confuse LaTeX', function () {
      expect(graphicsPath('figures/plot.v2.png', ['plot.v2.png'])).to.equal(
        'figures/plot.v2.png'
      )
      expect(graphicsPath('fig.v1/plot.png', ['plot.png'])).to.equal(
        'fig.v1/plot.png'
      )
      expect(graphicsPath('figures/my plot.png', ['my plot.png'])).to.equal(
        'figures/my plot.png'
      )
    })

    it('follows what the compiler looks for', function () {
      expect(graphicsPath('plot.png', ['plot.png'], 'latex')).to.equal(
        'plot.png'
      )
      expect(graphicsPath('old.eps', ['old.eps'], 'latex')).to.equal('old')
      expect(graphicsPath('old.eps', ['old.eps'], 'pdflatex')).to.equal(
        'old.eps'
      )
      expect(graphicsPath('scan.JPG', ['scan.JPG'], 'pdflatex')).to.equal(
        'scan'
      )
      expect(graphicsPath('scan.JPG', ['scan.JPG'], 'xelatex')).to.equal(
        'scan.JPG'
      )
    })

    it('leaves a path without an extension alone', function () {
      expect(graphicsPath('figures/plot', ['plot'])).to.equal('figures/plot')
    })
  })

  it('makes a figure line as wide as the text', function () {
    expect(figureLine('figures/plot')).to.equal(
      '\\includegraphics[width=\\linewidth]{figures/plot}'
    )
  })
})
