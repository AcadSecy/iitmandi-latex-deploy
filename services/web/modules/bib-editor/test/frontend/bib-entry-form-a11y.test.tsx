import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BibtexEntry } from '@shared/bibtex/bibtex-entry.mts'
import { BibtexFieldValue } from '@shared/bibtex/bibtex-field-value.mts'
import {
  OLModal,
  OLModalBody,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import BibEntryForm from '../../frontend/js/components/bib-entry-form'
import BibEntryCard from '../../frontend/js/components/bib-entry-card'
import BibEntryPreview from '../../frontend/js/components/bib-entry-preview'
import { computeComboboxPosition } from '../../frontend/js/components/bib-entry-form-comboboxes'

const COLORS_SCSS = path.resolve(
  __dirname,
  '../../../../frontend/stylesheets/foundations/colors.scss'
)
const BIB_CSS = path.resolve(
  __dirname,
  '../../frontend/stylesheets/bib-editor-panel.css'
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
  const resolved: Record<string, string> = {}
  for (const key of Object.keys(map)) {
    resolved[key] = resolve(key)
  }
  return resolved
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

function describedByText(el: HTMLElement) {
  const ids = (el.getAttribute('aria-describedby') || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return ids.map(id => document.getElementById(id)?.textContent || '').join(' ')
}

function makeEntry(
  key: string,
  fields: Record<string, string>,
  type = 'article'
) {
  return new BibtexEntry({
    type,
    key,
    fields: new Map(
      Object.entries(fields).map(([k, v]) => [
        k,
        new BibtexFieldValue().addString(v),
      ])
    ),
  })
}

describe('<BibEntryForm /> accessibility', function () {
  it('links validation errors, warnings, and helper text to fields and sets aria-invalid', function () {
    const entry = makeEntry('bad key!', {
      title: '{Unbalanced',
      journal: '{Bad journal',
      year: 'twenty',
      note: '{Broken',
      author: 'Doe, Jane and {Broken',
    })

    render(
      <BibEntryForm
        entry={entry}
        kind="existing"
        onFormChange={() => {}}
        idPrefix="a11y-"
      />
    )

    const citationKey = document.getElementById(
      'a11y-ref-key'
    ) as HTMLInputElement
    expect(citationKey.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(citationKey)).to.match(/invalid/i)
    expect(describedByText(citationKey)).to.match(/generated/i)

    const title = document.getElementById('a11y-title') as HTMLTextAreaElement
    expect(title.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(title)).to.match(/curly braces/i)

    const journal = document.getElementById('a11y-journal') as HTMLInputElement
    expect(journal.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(journal)).to.match(/curly braces/i)

    const year = document.getElementById('a11y-year') as HTMLInputElement
    expect(year.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(year)).to.include('YYYY')

    const authorRow2 = document.getElementById(
      'a11y-author-1'
    ) as HTMLInputElement
    expect(authorRow2.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(authorRow2)).to.match(/curly braces/i)

    const note = document.getElementById('a11y-note') as HTMLTextAreaElement
    expect(note.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(note)).to.match(/curly braces/i)
  })

  it('gives every additional author row an accessible name', function () {
    const entry = makeEntry('Doe2025', {
      author: 'Doe, Jane and Smith, John and Patel, Asha',
    })

    render(
      <BibEntryForm
        entry={entry}
        kind="existing"
        onFormChange={() => {}}
        idPrefix="names-"
      />
    )

    const first = screen.getByRole('textbox', { name: 'Author' })
    expect(first.id).to.equal('names-author')

    const second = document.getElementById('names-author-1') as HTMLInputElement
    const third = document.getElementById('names-author-2') as HTMLInputElement
    expect(second.getAttribute('aria-label')).to.equal('Author 2')
    expect(third.getAttribute('aria-label')).to.equal('Author 3')
  })

  it('exposes combobox state, closes only the combobox on Escape, and returns focus to its trigger', async function () {
    const onHide = sinon.stub()
    const entry = makeEntry('Doe2025', { title: 'Sample' })

    render(
      <OLModal show onHide={onHide} animation={false}>
        <OLModalHeader>
          <OLModalTitle>Edit entry</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          <BibEntryForm
            entry={entry}
            kind="existing"
            optionalExpanded
            onFormChange={() => {}}
            idPrefix="combo-"
          />
        </OLModalBody>
      </OLModal>
    )

    const typeButton = document.getElementById(
      'combo-ref-type'
    ) as HTMLButtonElement
    expect(typeButton.getAttribute('aria-haspopup')).to.equal('listbox')
    expect(typeButton.getAttribute('aria-expanded')).to.equal('false')

    fireEvent.click(typeButton)
    expect(typeButton.getAttribute('aria-expanded')).to.equal('true')
    const typeInput = screen.getByPlaceholderText(/enter type/i)
    fireEvent.keyDown(typeInput, { key: 'Escape' })

    await waitFor(() => {
      expect(typeButton.getAttribute('aria-expanded')).to.equal('false')
      expect(document.activeElement).to.equal(typeButton)
    })
    expect(onHide).to.not.have.been.called

    const addFieldButton = screen.getByRole('button', { name: 'Add field' })
    expect(addFieldButton.getAttribute('aria-haspopup')).to.equal('listbox')
    expect(addFieldButton.getAttribute('aria-expanded')).to.equal('false')

    fireEvent.click(addFieldButton)
    expect(addFieldButton.getAttribute('aria-expanded')).to.equal('true')
    const fieldInput = screen.getByPlaceholderText(/enter field name/i)
    fireEvent.keyDown(fieldInput, { key: 'Escape' })

    await waitFor(() => {
      expect(addFieldButton.getAttribute('aria-expanded')).to.equal('false')
      expect(document.activeElement).to.equal(addFieldButton)
    })
    expect(onHide).to.not.have.been.called
  })

  it('uses defined, accessible color tokens in bib-editor-panel.css', function () {
    const tokens = loadColorTokens()
    const css = fs.readFileSync(BIB_CSS, 'utf8')

    expect(css).to.not.include('--color-primary-themed')

    const requiredBlock = css.match(/\.bibtex-form-required\s*\{([^}]+)\}/)
    expect(requiredBlock?.[1]).to.include('var(--content-danger-themed)')

    const errorIconBlock = css.match(/\.bibtex-entry-error-icon\s*\{([^}]+)\}/)
    expect(errorIconBlock?.[1]).to.include('var(--content-danger-themed)')

    const darkBorderMatch = css.match(
      /:root\s*\{[^}]*--bibtex-preview-input-border:\s*var\(--([a-z0-9-]+)\)/s
    )
    const lightBorderMatch = css.match(
      /\[data-theme='light'\]\s*\{[^}]*--bibtex-preview-input-border:\s*var\(--([a-z0-9-]+)\)/s
    )
    expect(darkBorderMatch).to.not.equal(null)
    expect(lightBorderMatch).to.not.equal(null)
    expect(
      contrastRatio(tokens[darkBorderMatch![1]], tokens['bg-dark-primary'])
    ).to.be.at.least(3)
    expect(
      contrastRatio(tokens[lightBorderMatch![1]], tokens['bg-light-primary'])
    ).to.be.at.least(3)

    const resolveSemantic = (token: string, light: boolean): string => {
      if (token === 'content-danger-themed') {
        return tokens[light ? 'content-danger' : 'content-danger-dark']
      }
      if (token === 'content-primary-themed') {
        return tokens[light ? 'content-primary' : 'content-primary-dark']
      }
      if (token === 'bg-tertiary-themed') {
        return tokens[light ? 'bg-light-tertiary' : 'bg-dark-tertiary']
      }
      if (token === 'bg-primary-themed') {
        return tokens[light ? 'bg-light-primary' : 'bg-dark-primary']
      }
      return tokens[token]
    }

    const bannerBlock = css.match(/\.bibtex-write-failure-banner\s*\{([^}]+)\}/)
    expect(bannerBlock).to.not.equal(null)
    const bannerFgMatch = bannerBlock![1].match(
      /color:\s*var\(--([a-z0-9-]+)\)/
    )
    const bannerBgMatch = bannerBlock![1].match(
      /background(?:-color)?:\s*var\(--([a-z0-9-]+)\)/
    )
    expect(bannerFgMatch).to.not.equal(null)
    expect(bannerBgMatch).to.not.equal(null)

    const readThemeVar = (scope: RegExp, name: string) =>
      css
        .match(scope)?.[0]
        .match(new RegExp(`--${name}:\\s*var\\(--([a-z0-9-]+)\\)`))?.[1]

    const resolveBanner = (matchName: string, light: boolean) => {
      const scope = light
        ? /\[data-theme='light'\]\s*\{[^}]*\}/s
        : /:root\s*\{[^}]*\}/s
      const mapped = readThemeVar(scope, matchName)
      return resolveSemantic(mapped ?? matchName, light)
    }

    expect(
      contrastRatio(
        resolveBanner(bannerFgMatch![1], false),
        resolveBanner(bannerBgMatch![1], false)
      )
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(
        resolveBanner(bannerFgMatch![1], true),
        resolveBanner(bannerBgMatch![1], true)
      )
    ).to.be.at.least(4.5)

    const fbError = css.match(/\.bibtex-entry-feedback-error\s*\{([^}]+)\}/)
    const fbWarning = css.match(/\.bibtex-entry-feedback-warning\s*\{([^}]+)\}/)
    expect(fbError?.[1]).to.include('var(--content-danger-themed)')
    expect(fbWarning?.[1]).to.include('var(--content-warning-themed)')
    expect(
      contrastRatio(tokens['content-danger-dark'], tokens['bg-dark-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-danger'], tokens['bg-light-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-warning-dark'], tokens['bg-dark-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-warning'], tokens['bg-light-primary'])
    ).to.be.at.least(4.5)
  })

  it('handles empty entries, Hindi names, very long values, and text-mode author lists without dangling ids', function () {
    const longTitle = 'अ'.repeat(500) + '{'
    const longAuthor = 'शर्मा, '.padEnd(128, 'क')
    const manyAuthors =
      Array.from({ length: 25 }, (_, i) => `लेखक ${i + 1}, नाम`).join(' and ') +
      ' and {broken'
    const entry = makeEntry('', {
      title: longTitle,
      author: `${longAuthor} and डॉ. अशोक शर्मा and श्रीमती मीरा पटेल`,
      editor: manyAuthors,
      note: 'x'.repeat(2000),
      year: '2026',
    })

    const { container } = render(
      <BibEntryForm
        entry={entry}
        kind="existing"
        onFormChange={() => {}}
        idPrefix="edge-"
      />
    )

    // No dangling aria-describedby ids anywhere in the form
    container.querySelectorAll('[aria-describedby]').forEach(el => {
      const ids = (el.getAttribute('aria-describedby') || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
      for (const id of ids) {
        expect(document.getElementById(id), `missing id ${id}`).to.not.equal(
          null
        )
      }
    })

    // Feedback uses themed semantic classes instead of low-contrast Bootstrap utilities
    expect(
      container.querySelectorAll('.text-danger, .text-warning')
    ).to.have.length(0)
    expect(
      container.querySelector('.bibtex-entry-feedback-error')
    ).to.not.equal(null)

    // Hindi additional author rows stay uniquely labelled
    expect(
      (
        document.getElementById('edge-author-1') as HTMLInputElement
      ).getAttribute('aria-label')
    ).to.equal('Author 2')
    expect(
      (
        document.getElementById('edge-author-2') as HTMLInputElement
      ).getAttribute('aria-label')
    ).to.equal('Author 3')

    // Over-limit editor field falls back to text mode with linked brace error and help text
    const editor = document.getElementById('edge-editor') as HTMLTextAreaElement
    expect(editor.tagName).to.equal('TEXTAREA')
    expect(editor.getAttribute('aria-invalid')).to.equal('true')
    expect(describedByText(editor)).to.match(/curly braces/i)
    expect(describedByText(editor)).to.match(/separate multiple names/i)
  })

  it('ignores Escape during IME composition or with modifier keys in comboboxes', function () {
    const entry = makeEntry('Doe2025', { title: 'Sample' })
    render(
      <BibEntryForm
        entry={entry}
        kind="existing"
        optionalExpanded
        onFormChange={() => {}}
        idPrefix="ime-"
      />
    )

    const typeButton = document.getElementById(
      'ime-ref-type'
    ) as HTMLButtonElement
    fireEvent.click(typeButton)
    const typeInput = screen.getByPlaceholderText(/enter type/i)
    fireEvent.keyDown(typeInput, { key: 'Escape', isComposing: true })
    expect(typeButton.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.keyDown(typeInput, { key: 'Escape', keyCode: 229 })
    expect(typeButton.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.keyDown(typeInput, { key: 'Escape', altKey: true })
    expect(typeButton.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.keyDown(typeInput, { key: 'Escape', ctrlKey: true })
    expect(typeButton.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.keyDown(typeInput, { key: 'Escape' })
    expect(typeButton.getAttribute('aria-expanded')).to.equal('false')
  })

  it('keeps aria-invalid and aria-describedby synchronized across varied brace inputs', function () {
    const samples: Array<[string, RegExp | null]> = [
      ['', /required/i],
      ['plain text', null],
      ['{balanced}', null],
      ['{nested {ok}}', null],
      ['{unbalanced', /curly braces/i],
      ['extra}', /curly braces/i],
      ['\\{escaped\\}', null],
      ['शोध {पत्र', /curly braces/i],
      ['a{b}c{d', /curly braces/i],
    ]
    for (const [idx, [title, expectedMessage]] of samples.entries()) {
      const { unmount } = render(
        <BibEntryForm
          entry={makeEntry(`k${idx}`, {
            title,
            author: 'Doe, Jane',
            journal: 'J',
            year: '2025',
          })}
          kind="existing"
          onFormChange={() => {}}
          idPrefix={`fuzz-${idx}-`}
        />
      )
      const input = document.getElementById(
        `fuzz-${idx}-title`
      ) as HTMLTextAreaElement
      expect(input.getAttribute('aria-invalid'), title).to.equal(
        expectedMessage ? 'true' : null
      )
      const desc = describedByText(input)
      if (expectedMessage) expect(desc, title).to.match(expectedMessage)
      else expect(desc, title).to.equal('')
      unmount()
    }
  })

  it('keeps bib search shrinkable, action targets at least 24px, and comboboxes inside visualViewport', function () {
    const css = fs.readFileSync(BIB_CSS, 'utf8')
    const searchBlock = css.match(
      /\.bibtex-visual-editor\s+\.bibtex-search\s*\{([^}]+)\}/
    )
    expect(searchBlock?.[1]).to.match(/flex:\s*0\s+1\s+320px/)
    expect(searchBlock?.[1]).to.match(/min-width:\s*0/)
    expect(css).to.match(
      /\.bibtex-optional-field-row\s+\.bibtex-form-actions\s+\.btn\s*\{[^}]*min-width:\s*24px/
    )
    expect(css).to.match(
      /\.bibtex-name-handle,\s*\.bibtex-name-add,\s*\.bibtex-generate-key\s*\{[^}]*min-width:\s*24px/
    )
    expect(css).to.match(
      /\.button-autocomplete-container\s*\{[^}]*overflow:\s*hidden/
    )
    expect(css).to.match(
      /\.button-autocomplete-container\s+\.ol-autocomplete\s*>\s*div\s*\{[^}]*flex-shrink:\s*0/
    )

    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      'innerHeight'
    )
    const originalInnerWidth = Object.getOwnPropertyDescriptor(
      window,
      'innerWidth'
    )
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 360,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 844,
    })
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: { offsetTop: 40, offsetLeft: 0, width: 360, height: 380 },
    })
    try {
      // Bottom of visualViewport is 420; trigger sits near keyboard at y=360..404.
      const pos = computeComboboxPosition(
        { left: 260, top: 360, bottom: 404, width: 100 },
        { preferExpandUp: true }
      )
      // Clamped inside right edge (360 - 8 - 280 = 72) and height bounded by space above.
      expect(pos.left).to.equal(72)
      expect(pos.maxWidth).to.equal(344)
      expect(pos.maxHeight).to.equal(308)
      expect(pos.bottom).to.equal(844 - 360 + 4)

      // When preferExpandUp trigger is near the top of the visualViewport, flip downward.
      const flippedDown = computeComboboxPosition(
        { left: 16, top: 48, bottom: 84, width: 120 },
        { preferExpandUp: true }
      )
      expect(flippedDown.bottom).to.equal(undefined)
      expect(flippedDown.top).to.equal(88)
      expect(flippedDown.maxHeight).to.equal(420 - 88 - 8)

      // Trigger hidden behind the keyboard still anchors the upward menu above the keyboard.
      const aboveKeyboard = computeComboboxPosition(
        { left: 16, top: 600, bottom: 640, width: 120 },
        { preferExpandUp: true }
      )
      expect(aboveKeyboard.bottom).to.equal(844 - 420 + 8)
      expect(aboveKeyboard.maxHeight).to.equal(380 - 16)

      // Opening below when keyboard leaves room keeps menu within visualViewport.
      const below = computeComboboxPosition(
        { left: 16, top: 80, bottom: 120, width: 320 },
        { matchTriggerWidth: true }
      )
      expect(below.top).to.equal(124)
      expect(below.maxHeight).to.equal(420 - 124 - 8)
      expect(below.width).to.equal(320)

      // Malformed/zero visualViewport falls back to layout viewport.
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { offsetTop: Number.NaN, offsetLeft: 0, width: 0, height: 0 },
      })
      const fallback = computeComboboxPosition(
        { left: 16, top: 80, bottom: 120, width: 320 },
        { matchTriggerWidth: true }
      )
      expect(fallback.maxWidth).to.equal(344)
      expect(fallback.top).to.equal(124)

      // Deterministic fuzz across phone widths and keyboard heights.
      let seed = 7
      const next = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }
      for (let i = 0; i < 200; i++) {
        const vw = Math.floor(next() * 300) + 120
        const vh = Math.floor(next() * 700) + 100
        const offsetTop = Math.floor(next() * 120)
        const offsetLeft = Math.floor(next() * 40)
        Object.defineProperty(window, 'visualViewport', {
          configurable: true,
          value: { offsetTop, offsetLeft, width: vw, height: vh },
        })
        const rect = {
          left: Math.floor(next() * vw) - 20,
          top: Math.floor(next() * 900) - 50,
          width: Math.floor(next() * 400),
          bottom: 0,
        }
        rect.bottom = rect.top + 36
        const out = computeComboboxPosition(rect, {
          matchTriggerWidth: next() < 0.5,
          preferExpandUp: next() < 0.5,
        })
        expect(out.maxWidth)
          .to.be.at.least(0)
          .and.at.most(vw - 16)
        expect(out.maxHeight)
          .to.be.at.least(0)
          .and.at.most(vh - 16)
        expect(out.left).to.be.at.least(offsetLeft + 8)
      }
    } finally {
      if (originalVV) {
        Object.defineProperty(window, 'visualViewport', originalVV)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
      if (originalInnerHeight) {
        Object.defineProperty(window, 'innerHeight', originalInnerHeight)
      }
      if (originalInnerWidth) {
        Object.defineProperty(window, 'innerWidth', originalInnerWidth)
      }
    }
  })
})

describe('<BibEntryCard /> accessibility', function () {
  it('does not nest checkbox or warning buttons inside a button role and handles empty, Hindi, and long keys', function () {
    const onSelect = sinon.stub()
    const onToggleSelect = sinon.stub()
    const bibEntry = makeEntry('Doe2025', { title: 'Sample paper' })
    const positioned = {
      entry: bibEntry,
      start: 0,
      end: 10,
      diagnostics: [],
    }

    const { container, rerender, unmount } = render(
      <BibEntryCard
        entry={positioned as any}
        displayKey="Doe2025"
        onSelect={onSelect}
        previewing={false}
        checked={false}
        onToggleSelect={onToggleSelect}
        search=""
        rowId="row-1"
        duplicate
      />
    )

    const card = container.querySelector('.bibtex-entry-card') as HTMLElement
    expect(card.getAttribute('role')).to.equal(null)
    expect(
      card.querySelectorAll(
        'button [role="button"], [role="button"] button, [role="button"] input'
      )
    ).to.have.length(0)

    const openButton = screen.getByRole('button', {
      name: 'Doe2025: Sample paper',
    })
    fireEvent.click(openButton)
    expect(onSelect.callCount).to.equal(1)

    const checkbox = screen.getByRole('checkbox', { name: 'Select entry' })
    fireEvent.click(checkbox)
    expect(onToggleSelect.callCount).to.equal(1)
    expect(onSelect.callCount).to.equal(1)

    const duplicateButton = card.querySelector(
      '.bibtex-entry-error-icon'
    ) as HTMLButtonElement
    fireEvent.click(duplicateButton)
    expect(onSelect.callCount).to.equal(1)

    const titleEl = card.querySelector(
      '.bibtex-entry-card-title'
    ) as HTMLElement
    fireEvent.click(titleEl)
    expect(onSelect.callCount).to.equal(2)

    const getFieldSpy = sinon.spy(bibEntry, 'getField')
    const updatedEntry = { ...positioned, start: 20, end: 30 }
    rerender(
      <BibEntryCard
        entry={updatedEntry as any}
        displayKey="Doe2025"
        onSelect={onSelect}
        previewing={false}
        checked={false}
        onToggleSelect={onToggleSelect}
        search=""
        rowId="row-1"
        duplicate
      />
    )
    expect(getFieldSpy.callCount).to.equal(0)
    getFieldSpy.restore()

    fireEvent.click(openButton)
    expect(onSelect.callCount).to.equal(3)
    expect(onSelect.lastCall.args[0]).to.equal(updatedEntry)
    unmount()

    const edgeCases: Array<[string, string, string]> = [
      ['', '   ', 'Untitled'],
      ['शोध2026', 'हिंदी शीर्षक', 'शोध2026: हिंदी शीर्षक'],
      ['k'.repeat(200), '   ', 'k'.repeat(200)],
      ['key<>&"\'', 'Title [a+b]*?', 'key<>&"\': Title [a+b]*?'],
      ['', 'केवल शीर्षक', 'केवल शीर्षक'],
    ]
    for (const [idx, [key, title, expectedName]] of edgeCases.entries()) {
      const res = render(
        <BibEntryCard
          entry={
            {
              entry: makeEntry(key, { title }),
              start: 0,
              end: 1,
              diagnostics: [],
            } as any
          }
          displayKey={key}
          onSelect={sinon.stub()}
          previewing={false}
          checked={false}
          search=""
          rowId={`edge-${idx}`}
        />
      )
      expect(screen.getByRole('button', { name: expectedName })).to.exist
      res.unmount()
    }

    const css = fs.readFileSync(BIB_CSS, 'utf8')
    expect(css).to.match(
      /\.bibtex-entry-card-open-btn\s*\{[^}]*overflow-wrap:\s*anywhere/
    )
  })
})

describe('<BibEntryPreview /> accessibility', function () {
  it('switches between Details and Abstract tabs with arrow, Home, and End keys', function () {
    const bibEntry = makeEntry('Doe2025', {
      title: 'Sample paper',
      abstract: 'Sample abstract text',
    })
    const entry = {
      id: bibEntry.id,
      entry: bibEntry,
      from: 0,
      to: 10,
      diagnostics: [],
    }

    render(
      <BibEntryPreview
        entries={[entry as any]}
        entry={entry as any}
        previewIndex={0}
        onPrev={() => {}}
        onNext={() => {}}
        onClose={() => {}}
        onDownload={() => {}}
        onDelete={() => {}}
        onFormChange={() => {}}
        existingIds={['Doe2025']}
        canDelete
      />
    )

    const detailsTab = screen.getByRole('tab', { name: 'Details' })
    const abstractTab = screen.getByRole('tab', { name: 'Abstract' })
    expect(detailsTab.getAttribute('aria-selected')).to.equal('true')
    expect(detailsTab.tabIndex).to.equal(0)
    expect(abstractTab.tabIndex).to.equal(-1)

    detailsTab.focus()
    fireEvent.keyDown(detailsTab, { key: 'ArrowRight' })
    expect(abstractTab.getAttribute('aria-selected')).to.equal('true')
    expect(abstractTab.tabIndex).to.equal(0)
    expect(detailsTab.tabIndex).to.equal(-1)
    expect(document.activeElement).to.equal(abstractTab)

    fireEvent.keyDown(abstractTab, { key: 'ArrowLeft' })
    expect(detailsTab.getAttribute('aria-selected')).to.equal('true')
    expect(document.activeElement).to.equal(detailsTab)

    fireEvent.keyDown(detailsTab, { key: 'End' })
    expect(abstractTab.getAttribute('aria-selected')).to.equal('true')
    expect(document.activeElement).to.equal(abstractTab)

    fireEvent.keyDown(abstractTab, { key: 'Home' })
    expect(detailsTab.getAttribute('aria-selected')).to.equal('true')
    expect(document.activeElement).to.equal(detailsTab)
  })
})
