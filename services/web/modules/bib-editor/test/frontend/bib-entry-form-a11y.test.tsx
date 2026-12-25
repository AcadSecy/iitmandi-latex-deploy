import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BibtexEntry } from '@shared/bibtex/bibtex-entry.mts'
import { BibtexFieldValue } from '@shared/bibtex/bibtex-field-value.mts'
import { OLModal, OLModalBody, OLModalHeader, OLModalTitle } from '@/shared/components/ol/ol-modal'
import BibEntryForm from '../../frontend/js/components/bib-entry-form'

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
  const ids = (el.getAttribute('aria-describedby') || '').trim().split(/\s+/).filter(Boolean)
  return ids.map(id => document.getElementById(id)?.textContent || '').join(' ')
}

function makeEntry(key: string, fields: Record<string, string>, type = 'article') {
  return new BibtexEntry({
    type,
    key,
    fields: new Map(
      Object.entries(fields).map(([k, v]) => [k, new BibtexFieldValue().addString(v)])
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

    const citationKey = document.getElementById('a11y-ref-key') as HTMLInputElement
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

    const authorRow2 = document.getElementById('a11y-author-1') as HTMLInputElement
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

    const typeButton = document.getElementById('combo-ref-type') as HTMLButtonElement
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
    const bannerFgMatch = bannerBlock![1].match(/color:\s*var\(--([a-z0-9-]+)\)/)
    const bannerBgMatch = bannerBlock![1].match(/background(?:-color)?:\s*var\(--([a-z0-9-]+)\)/)
    expect(bannerFgMatch).to.not.equal(null)
    expect(bannerBgMatch).to.not.equal(null)

    const readThemeVar = (scope: RegExp, name: string) =>
      css.match(scope)?.[0].match(new RegExp(`--${name}:\\s*var\\(--([a-z0-9-]+)\\)`))?.[1]

    const resolveBanner = (matchName: string, light: boolean) => {
      const scope = light ? /\[data-theme='light'\]\s*\{[^}]*\}/s : /:root\s*\{[^}]*\}/s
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
    expect(contrastRatio(tokens['content-danger-dark'], tokens['bg-dark-primary'])).to.be.at.least(4.5)
    expect(contrastRatio(tokens['content-danger'], tokens['bg-light-primary'])).to.be.at.least(4.5)
    expect(contrastRatio(tokens['content-warning-dark'], tokens['bg-dark-primary'])).to.be.at.least(4.5)
    expect(contrastRatio(tokens['content-warning'], tokens['bg-light-primary'])).to.be.at.least(4.5)
  })

  it('handles empty entries, Hindi names, very long values, and text-mode author lists without dangling ids', function () {
    const longTitle = 'अ'.repeat(500) + '{'
    const longAuthor = 'शर्मा, '.padEnd(128, 'क')
    const manyAuthors = Array.from({ length: 25 }, (_, i) => `लेखक ${i + 1}, नाम`).join(' and ') + ' and {broken'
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
      const ids = (el.getAttribute('aria-describedby') || '').trim().split(/\s+/).filter(Boolean)
      for (const id of ids) {
        expect(document.getElementById(id), `missing id ${id}`).to.not.equal(null)
      }
    })

    // Feedback uses themed semantic classes instead of low-contrast Bootstrap utilities
    expect(container.querySelectorAll('.text-danger, .text-warning')).to.have.length(0)
    expect(container.querySelector('.bibtex-entry-feedback-error')).to.not.equal(null)

    // Hindi additional author rows stay uniquely labelled
    expect((document.getElementById('edge-author-1') as HTMLInputElement).getAttribute('aria-label')).to.equal('Author 2')
    expect((document.getElementById('edge-author-2') as HTMLInputElement).getAttribute('aria-label')).to.equal('Author 3')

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

    const typeButton = document.getElementById('ime-ref-type') as HTMLButtonElement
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
          entry={makeEntry(`k${idx}`, { title, author: 'Doe, Jane', journal: 'J', year: '2025' })}
          kind="existing"
          onFormChange={() => {}}
          idPrefix={`fuzz-${idx}-`}
        />
      )
      const input = document.getElementById(`fuzz-${idx}-title`) as HTMLTextAreaElement
      expect(input.getAttribute('aria-invalid'), title).to.equal(expectedMessage ? 'true' : null)
      const desc = describedByText(input)
      if (expectedMessage) expect(desc, title).to.match(expectedMessage)
      else expect(desc, title).to.equal('')
      unmount()
    }
  })
})
