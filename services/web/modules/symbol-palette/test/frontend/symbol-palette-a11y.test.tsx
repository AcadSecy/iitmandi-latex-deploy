import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import sinon from 'sinon'
import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import {
  EditorPropertiesContext,
  type EditorPropertiesContextValue,
} from '@/features/ide-react/context/editor-properties-context'
import SymbolPaletteContent from '../../frontend/components/symbol-palette-content'

const COLORS_SCSS = path.resolve(
  __dirname,
  '../../../../frontend/stylesheets/foundations/colors.scss'
)
const SYMBOL_PALETTE_SCSS = path.resolve(
  __dirname,
  '../../../../frontend/stylesheets/modules/symbol-palette.scss'
)

function loadColorTokens() {
  const scss = fs.readFileSync(COLORS_SCSS, 'utf8')
  const map: Record<string, string> = {}
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    map[match[1]] = match[2].trim()
  }
  const resolve = (name: string): string => {
    const val = map[name]
    if (!val) throw new Error(`Unknown color token: ${name}`)
    return val.startsWith('$') ? resolve(val.slice(1)) : val
  }
  return Object.fromEntries(Object.keys(map).map(k => [k, resolve(k)]))
}

function luminance(hex: string) {
  const normalized = hex.replace('#', '')
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map(ch => ch + ch)
          .join('')
      : normalized
  const channels = [0, 2, 4].map(i => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrastRatio(fgHex: string, bgHex: string) {
  const l1 = luminance(fgHex)
  const l2 = luminance(bgHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function renderPalette() {
  const toggleSymbolPalette = sinon.stub()
  const handleSelect = sinon.stub()
  const contextValue: EditorPropertiesContextValue = {
    showVisual: false,
    setShowVisual: () => {},
    showVisualForFile: () => false,
    showSymbolPalette: true,
    setShowSymbolPalette: () => {},
    toggleSymbolPalette,
    opening: false,
    setOpening: () => {},
    trackChanges: false,
    setTrackChanges: () => {},
    wantTrackChanges: false,
    setWantTrackChanges: () => {},
    errorState: false,
    setErrorState: () => {},
  }
  render(
    <EditorPropertiesContext.Provider value={contextValue}>
      <SymbolPaletteContent handleSelect={handleSelect} />
    </EditorPropertiesContext.Provider>
  )
  return { toggleSymbolPalette, handleSelect }
}

describe('<SymbolPaletteContent /> keyboard accessibility', function () {
  it('closes and focuses the editor on Escape from search, tabs, and close button', function () {
    const focusListener = sinon.stub()
    window.addEventListener('editor:focus', focusListener)
    try {
      const { toggleSymbolPalette } = renderPalette()

      const search = screen.getByRole('searchbox')
      expect(document.activeElement).to.equal(search)
      fireEvent.keyDown(search, { key: 'Escape' })
      expect(toggleSymbolPalette).to.have.callCount(1)
      expect(focusListener).to.have.callCount(1)

      const greekTab = screen.getByRole('tab', { name: 'Greek' })
      fireEvent.keyDown(greekTab, { key: 'Escape' })
      expect(toggleSymbolPalette).to.have.callCount(2)
      expect(focusListener).to.have.callCount(2)

      const closeButton = screen.getByRole('button', { name: 'Close' })
      fireEvent.keyDown(closeButton, { key: 'Escape' })
      expect(toggleSymbolPalette).to.have.callCount(3)
      expect(focusListener).to.have.callCount(3)
    } finally {
      window.removeEventListener('editor:focus', focusListener)
    }
  })

  it('calls toggleSymbolPalette only once on Escape inside the symbol grid', function () {
    const focusListener = sinon.stub()
    window.addEventListener('editor:focus', focusListener)
    try {
      const { toggleSymbolPalette } = renderPalette()
      const firstOption = screen.getAllByRole('option')[0]
      fireEvent.keyDown(firstOption, { key: 'Escape' })
      expect(toggleSymbolPalette).to.have.callCount(1)
      expect(focusListener).to.have.callCount(1)
    } finally {
      window.removeEventListener('editor:focus', focusListener)
    }
  })

  it('keeps tablist out of the tab order and prevents default on arrow, Home, and End keys', function () {
    renderPalette()
    const tablist = screen.getByRole('tablist')
    expect(tablist.getAttribute('tabindex')).to.equal(null)

    const greekTab = screen.getByRole('tab', { name: 'Greek' })
    greekTab.focus()
    const rightEvent = createEvent.keyDown(greekTab, { key: 'ArrowRight' })
    fireEvent(greekTab, rightEvent)
    expect(rightEvent.defaultPrevented).to.equal(true)

    const arrowsTab = screen.getByRole('tab', { name: 'Arrows' })
    expect(arrowsTab.getAttribute('aria-selected')).to.equal('true')
    expect(document.activeElement).to.equal(arrowsTab)

    const endEvent = createEvent.keyDown(arrowsTab, { key: 'End' })
    fireEvent(arrowsTab, endEvent)
    expect(endEvent.defaultPrevented).to.equal(true)

    const miscTab = screen.getByRole('tab', { name: 'Misc' })
    expect(miscTab.getAttribute('aria-selected')).to.equal('true')
    expect(document.activeElement).to.equal(miscTab)

    const homeEvent = createEvent.keyDown(miscTab, { key: 'Home' })
    fireEvent(miscTab, homeEvent)
    expect(homeEvent.defaultPrevented).to.equal(true)
    expect(greekTab.getAttribute('aria-selected')).to.equal('true')

    // Modified navigation keys are left to the browser
    const altLeft = createEvent.keyDown(greekTab, {
      key: 'ArrowLeft',
      altKey: true,
    })
    fireEvent(greekTab, altLeft)
    expect(altLeft.defaultPrevented).to.equal(false)
    expect(greekTab.getAttribute('aria-selected')).to.equal('true')
    const ctrlRight = createEvent.keyDown(greekTab, {
      key: 'ArrowRight',
      ctrlKey: true,
    })
    fireEvent(greekTab, ctrlRight)
    expect(ctrlRight.defaultPrevented).to.equal(false)
    expect(greekTab.getAttribute('aria-selected')).to.equal('true')
  })

  it('ignores Escape during IME composition or with modifier keys, and handles Hindi and long queries', function () {
    const focusListener = sinon.stub()
    window.addEventListener('editor:focus', focusListener)
    try {
      const { toggleSymbolPalette } = renderPalette()
      const search = screen.getByRole('searchbox') as HTMLInputElement

      fireEvent.change(search, {
        target: { value: 'अल्फा ' + 'λ'.repeat(400) },
      })
      fireEvent.keyDown(search, { key: 'Escape', isComposing: true })
      fireEvent.keyDown(search, { key: 'Escape', keyCode: 229 })
      fireEvent.keyDown(search, { key: 'Escape', shiftKey: true })
      fireEvent.keyDown(search, { key: 'Escape', ctrlKey: true })
      expect(toggleSymbolPalette).to.have.callCount(0)
      expect(focusListener).to.have.callCount(0)

      fireEvent.keyDown(search, { key: 'Escape' })
      expect(toggleSymbolPalette).to.have.callCount(1)
      expect(focusListener).to.have.callCount(1)
    } finally {
      window.removeEventListener('editor:focus', focusListener)
    }
  })

  it('uses themed border tokens and full-opacity draw instructions in symbol-palette.scss', function () {
    const tokens = loadColorTokens()
    const scss = fs.readFileSync(SYMBOL_PALETTE_SCSS, 'utf8')

    const canvasBlock = scss.match(/\.symbol-palette-draw-canvas\s*\{([^}]+)\}/)
    const clearBlock = scss.match(/\.symbol-palette-draw-clear\s*\{([^}]+)\}/)
    const instructionsBlock = scss.match(
      /\.symbol-palette-draw-instructions\s*\{([^}]+)\}/
    )
    expect(canvasBlock?.[1]).to.include('var(--border-primary-themed)')
    expect(clearBlock?.[1]).to.include('var(--border-primary-themed)')
    expect(instructionsBlock?.[1]).to.not.match(/opacity\s*:/)

    expect(
      contrastRatio(tokens['border-primary-dark'], tokens['bg-dark-tertiary'])
    ).to.be.at.least(3)
    expect(
      contrastRatio(tokens['border-primary'], tokens['bg-light-primary'])
    ).to.be.at.least(3)
  })

  it('keeps phone draw targets at least 24px and caps canvas width', function () {
    const scss = fs.readFileSync(SYMBOL_PALETTE_SCSS, 'utf8')
    const clearBlock = scss.match(/\.symbol-palette-draw-clear\s*\{([^}]+)\}/)
    expect(clearBlock?.[1]).to.match(/min-height:\s*24px/)
    const toolbarBlock = scss.match(
      /\.symbol-palette-draw-toolbar\s*\{([^}]+)\}/
    )
    expect(toolbarBlock?.[1]).to.match(/flex-wrap:\s*wrap/)
    expect(scss).to.match(
      /@include\s+phone-layout\s*\{[\s\S]*\.symbol-palette-draw-canvas-panel[\s\S]*width:\s*50%/
    )

    const varsScss = fs.readFileSync(
      path.resolve(
        __dirname,
        '../../../../frontend/stylesheets/abstracts/variable-overrides.scss'
      ),
      'utf8'
    )
    expect(varsScss).to.match(/\$btn-close-padding-y:\s*7px;/)
    expect(varsScss).to.match(/\$btn-close-padding-x:\s*7px;/)
  })
})
