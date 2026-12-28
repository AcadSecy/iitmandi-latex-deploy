import fs from 'node:fs'
import path from 'node:path'
import cheerio from 'cheerio'
import pug from 'pug'
import { describe, expect, it } from 'vitest'
import LandingPageFiles from '../../../app/src/LandingPageFiles.mjs'

const moduleDir = path.resolve(import.meta.dirname, '../../..')
const publicDir = path.resolve(moduleDir, '../../public')
const view = path.join(moduleDir, 'app/views/landing-page.pug')

function render(settings = {}) {
  const html = pug.renderFile(view, {
    settings: { appName: 'Test LaTeX', ...settings },
    pictures: LandingPageFiles.getPictures(),
    sourceLines: LandingPageFiles.getSourceLines(),
    scriptNonce: 'the-nonce',
    translate: key => key,
    buildBaseAssetPath: () => '/',
    buildImgPath: file => `/img/${file}`,
    entrypointStyles: name => [`/${name}.css`],
    entrypointScripts: name => [`/${name}.js`],
  })
  return { html, $: cheerio.load(html) }
}

describe('landing-page.pug', function () {
  it('takes the product name from the settings', function () {
    const { html, $ } = render()
    expect($('.landing-logo').attr('alt')).to.equal('Test LaTeX')
    expect($('.landing-footer span').text()).to.equal('Test LaTeX')
    expect(html).not.to.contain('IIT Mandi LaTeX')
  })

  it('has one login button, at the top', function () {
    const { $ } = render()
    expect($('a[href^="/login"]').length).to.equal(1)
    expect($('header a[href^="/login"]').text()).to.equal('log_in')
  })

  it('links to the pages that open without a login', function () {
    const { $ } = render()
    const links = new Set(
      $('header a, footer a')
        .toArray()
        .map(link => $(link).attr('href'))
    )
    expect([...links]).to.have.members([
      '/',
      '/learn',
      '/login?signed_out=1',
      '/report-problem',
      '/license',
    ])
    expect($('footer a[href="/license"]').text()).to.equal(
      'License and source code'
    )
  })

  it('has every script allowed by the content security policy', function () {
    const { html, $ } = render()
    expect($('script').length).to.equal(1)
    expect($('script').attr('nonce')).to.equal('the-nonce')
    expect(html).not.to.match(/\son[a-z]+="/)
  })

  it('uses only pictures that exist', function () {
    const { $ } = render()
    const urls = [
      ...$('img[src]')
        .toArray()
        .map(image => $(image).attr('src')),
      ...$('source')
        .toArray()
        .map(source => $(source).attr('srcset')),
      ...JSON.parse($('#mountain').attr('data-frames')),
    ]
    expect(urls.length).to.be.greaterThan(60)
    for (const url of urls) {
      const file = path.join(publicDir, url.split('?')[0])
      expect(fs.existsSync(file), file).to.equal(true)
    }
  })

  it('has the words of every typeset part as text', function () {
    const { $ } = render()
    const parts = $('.landing-typeset').toArray()
    expect(parts.length).to.equal(11)
    for (const part of parts) {
      const name = $(part).attr('data-block')
      expect($(part).find('.landing-text').text(), name).not.to.equal('')
      // and lines in the source for a click to find
      expect(
        $(`.landing-source-line[data-block="${name}"]`).length,
        name
      ).to.be.greaterThan(0)
    }
    expect($('h1').length).to.equal(1)
    expect($('.landing-text').text()).to.contain('In New project, choose')
    expect($('.landing-text').text()).to.contain('A LaTeX project you can edit')
    expect($('body').text()).not.to.match(/overleaf/i)
    expect($('.landing-text').text()).to.contain(
      'A suggestion and a comment, as a reviewer leaves them.'
    )
    expect($('.landing-text').text()).to.contain(
      'This proves agrees with the calculated value and the error is small.'
    )
  })

  it('shows the source exactly as it is in the files', function () {
    const { $ } = render()
    const shown = $('.landing-source-line')
      .toArray()
      .map(line => $(line).text())
      .join('\n')
    for (const file of ['landing.tex', 'hindi.tex', 'mountain.tex']) {
      const source = fs.readFileSync(
        path.join(moduleDir, 'latex', file),
        'utf8'
      )
      expect(shown).to.contain(source.trimEnd())
    }
  })
})
