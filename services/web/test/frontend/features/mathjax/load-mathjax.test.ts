import { expect } from 'chai'
import { loadMathJax } from '@/features/mathjax/load-mathjax'

describe('loadMathJax', function () {
  let script: HTMLScriptElement | null = null

  beforeEach(function () {
    window.metaAttributesCache.set(
      'ol-mathJaxPath',
      '/js/libs/mathjax-0.0.0/tex-svg.js'
    )
  })

  afterEach(function () {
    script?.remove()
    window.metaAttributesCache.delete('ol-mathJaxPath')
  })

  it('loads the letters that tex-svg.js does not hold from this site', function () {
    // jsdom does not run the script, so the promise stays open
    loadMathJax()
    script = document.head.querySelector('script[src*="mathjax-0.0.0"]')
    expect(script).to.exist
    expect(window.MathJax.loader.paths['mathjax-newcm']).to.equal(
      new URL('/js/libs/mathjax-0.0.0/font', document.baseURI).href
    )
    // \ce, \mathbbm and \mathds ask for `[fonts]/mathjax-NAME-font-extension`
    expect(window.MathJax.loader.paths.fonts).to.equal(
      new URL('/js/libs/mathjax-0.0.0/font-extensions', document.baseURI).href
    )
  })
})
