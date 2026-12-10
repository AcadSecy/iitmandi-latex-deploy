import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import {
  buildDraft,
  checkRecognisedTex,
  escapeText,
} from '../../../app/src/ConversionDraft.mjs'

const OPTIONS = { fileName: 'notes.pdf', appName: 'IIT Mandi LaTeX' }

function textPage(page, text, warnings = []) {
  return {
    page,
    route: 'text',
    parts: [{ text, box: [72, 72, 500, 100] }],
    leftOut: [],
    warnings,
    preview: { file: `page-${page}.png`, width: 778, height: 1100 },
  }
}

function pdf(...pages) {
  return { ok: true, kind: 'pdf', recognizer: null, pages }
}

function codes(page) {
  return page.notices.map(notice => notice.code)
}

function pdflatex() {
  try {
    execFileSync('pdflatex', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

describe('escapeText', function () {
  it("escapes each of LaTeX's special characters", function () {
    expect(escapeText('\\ { } # $ % & _ ~ ^').tex).to.equal(
      '\\textbackslash{} \\{ \\} \\# \\$ \\% \\& \\_ \\textasciitilde{} \\textasciicircum{}'
    )
  })

  it('turns commands in the text layer into text, never into commands', function () {
    const { tex } = escapeText('\\input{/etc/passwd} \\write18{rm -rf ~} $x^2$')
    expect(tex).to.equal(
      '\\textbackslash{}input\\{/etc/passwd\\} \\textbackslash{}write18\\{rm -rf \\textasciitilde{}\\} \\$x\\textasciicircum{}2\\$'
    )
  })

  it('keeps accented Latin letters and common punctuation', function () {
    const text = 'Café, naïve Größe, Łódź, “quoted” – em—dash… 20 €'
    expect(escapeText(text)).to.deep.equal({ tex: text, unreadable: 0, unsupported: [] })
  })

  it('writes maths symbols and Greek letters as maths commands', function () {
    expect(escapeText('α ≤ β → ∞').tex).to.equal(
      '\\ensuremath{\\alpha} \\ensuremath{\\le} \\ensuremath{\\beta} \\ensuremath{\\to} \\ensuremath{\\infty}'
    )
    expect(escapeText('Α Β Ο').tex).to.equal('A B O')
    expect(escapeText('5 \u2212 3').tex).to.equal('5 \\ensuremath{-} 3')
  })

  it('reads ligatures, maths letters, full-width forms and super- and subscripts', function () {
    expect(escapeText('\ufb01ne').tex).to.equal('fine')
    expect(escapeText('\u{1d465} \uff21').tex).to.equal('x A')
    expect(escapeText('x\u00b2 + y\u2074 + a\u2081').tex).to.equal(
      'x\u00b2 + y\\textsuperscript{4} + a\\textsubscript{1}'
    )
  })

  it('drops invisible characters and keeps spacing characters as LaTeX spacing', function () {
    expect(escapeText('a\u200bb\ufeffc').tex).to.equal('abc')
    expect(escapeText('10\u00a0km, 5\u2009mm, co\u00adop').tex).to.equal('10~km, 5\\,mm, co\\-op')
  })

  it('boxes characters it cannot read or typeset and counts them', function () {
    const result = escapeText('a\ufffdb\ue000c \u2135 \u0126 \u2135')
    expect(result.tex).to.equal(
      'a\\unreadable{?}b\\unreadable{?}c \\unreadable{U+2135} \\unreadable{U+0126} \\unreadable{U+2135}'
    )
    expect(result.unreadable).to.equal(2)
    expect(result.unsupported).to.deep.equal(['\u2135', '\u0126'])
    expect(escapeText('bell\u0007').tex).to.equal('bell\\unreadable{?}')
  })

  it('keeps lines and paragraph breaks, without trailing space', function () {
    expect(escapeText('one  \r\ntwo\t2\u2028\n\n\n\nthree\n').tex).to.equal('one\ntwo 2\n\nthree')
  })
})

describe('checkRecognisedTex', function () {
  it.each(['E = mc^2', 'x^{2} + \\frac{a}{b}', '\\int_0^1 \\infty \\, dx', '\\{ a \\}'])(
    'accepts %j',
    function (tex) {
      expect(checkRecognisedTex(tex)).to.equal(null)
    }
  )

  it.each([
    ['', 'empty'],
    ['  \n ', 'empty'],
    ['x'.repeat(4001), 'too-long'],
    ['\\input{secret}', 'forbidden'],
    ['\\input {secret}', 'forbidden'],
    ['\\include{secret}', 'forbidden'],
    ['\\immediate\\write18{id}', 'forbidden'],
    ['\\def\\x{y}', 'forbidden'],
    ['\\newcommand{\\x}{y}', 'forbidden'],
    ['\\catcode`\\@=11', 'forbidden'],
    ['\\csname x\\endcsname', 'forbidden'],
    ['x \\] \\input{secret} \\[', 'forbidden'],
    ['$x$', 'forbidden'],
    ['^^5cinput', 'forbidden'],
    ['\\end{document}', 'forbidden'],
    ['\\usepackage{x}', 'forbidden'],
    ['{a', 'unbalanced'],
    ['a}{', 'unbalanced'],
  ])('refuses %j: %s', function (tex, problem) {
    expect(checkRecognisedTex(tex)).to.equal(problem)
  })
})

describe('buildDraft', function () {
  it('makes a pdfLaTeX document with a marked section for each page', function () {
    const built = buildDraft(
      pdf(
        textPage(1, 'First page: 100% done', [{ code: 'columns', message: 'Page 1 has two columns.' }]),
        textPage(2, 'Second page')
      ),
      OPTIONS
    )
    expect(built.available).to.equal(true)
    expect(built.reason).to.equal(null)
    expect(built.original).to.equal('original.pdf')
    const lines = built.draft.split('\n')
    expect(lines[0]).to.equal('% Draft LaTeX made by IIT Mandi LaTeX from "notes.pdf" (2 pages).')
    expect(lines).to.include.members([
      '\\documentclass{article}',
      '\\usepackage[T1]{fontenc}',
      '\\newcommand{\\unreadable}[1]{\\fbox{\\texttt{#1}}}',
      '\\begin{document}',
      '% ==== Page 1 of 2 ====',
      '% Check: Page 1 has two columns.',
      'First page: 100\\% done',
      '% ==== Page 2 of 2 ====',
      'Second page',
      '\\end{document}',
    ])
    expect(lines.indexOf('% ==== Page 1 of 2 ====')).to.be.below(lines.indexOf('% ==== Page 2 of 2 ===='))
    expect(built.pages).to.deep.equal([
      {
        page: 1,
        route: 'text',
        preview: { width: 778, height: 1100 },
        notices: [{ code: 'columns', page: 1, message: 'Page 1 has two columns.' }],
      },
      { page: 2, route: 'text', preview: { width: 778, height: 1100 }, notices: [] },
    ])
  })

  it("replaces the router's character warning with its own, and sorts notices", function () {
    const built = buildDraft(
      pdf(
        textPage(1, 'a\ufffd \u2135', [
          { code: 'left-out', message: 'Left out: 3' },
          { code: 'unmapped-characters', message: 'router says' },
          { code: 'math-as-text', message: 'maths as text' },
        ])
      ),
      OPTIONS
    )
    expect(codes(built.pages[0])).to.deep.equal([
      'math-as-text',
      'unreadable-characters',
      'unsupported-characters',
      'left-out',
    ])
    const unsupported = built.pages[0].notices.find(notice => notice.code === 'unsupported-characters')
    expect(unsupported).to.include({ count: 1, characters: '\u2135' })
  })

  it('leaves out a scanned page, says why and offers the page as an image', function () {
    const built = buildDraft(
      pdf(textPage(1, 'Typed page'), {
        page: 2,
        route: 'ocr',
        parts: [{ ocr: 1, box: [0, 0, 595, 842], whole: true, status: 'unavailable' }],
        leftOut: [],
        warnings: [
          { code: 'no-text-layer', message: 'no text' },
          { code: 'low-resolution', message: 'low' },
          { code: 'blank-page', message: 'blank?' },
        ],
        preview: { file: 'page-2.png', width: 778, height: 1100 },
      }),
      OPTIONS
    )
    expect(built.available).to.equal(true)
    expect(codes(built.pages[1])).to.deep.equal(['page-omitted', 'blank-page'])
    expect(built.draft).to.contain('% \\includegraphics[page=2,width=\\linewidth]{original.pdf}')
  })

  it('leaves out image areas of a mixed page with a count', function () {
    const built = buildDraft(
      pdf({
        page: 3,
        route: 'mixed',
        parts: [
          { text: 'Before', box: [0, 0, 100, 10] },
          { ocr: 1, box: [72.4, 200.6, 300, 260], whole: false, status: 'unavailable' },
          { ocr: 2, box: [72, 300, 300, 360], whole: false, status: 'unavailable' },
          { text: 'After', box: [0, 400, 100, 410] },
        ],
        leftOut: [],
        warnings: [{ code: 'partial-text-layer', message: 'partial' }],
        preview: null,
      }),
      OPTIONS
    )
    expect(built.pages[0].notices).to.deep.equal([
      {
        code: 'areas-omitted',
        page: 3,
        count: 2,
        message:
          'Page 3 has 2 image area(s) without a text layer. They are left out of the draft; copy them from the original.',
      },
    ])
    expect(built.pages[0].preview).to.equal(null)
    const body = built.draft.slice(built.draft.indexOf('Before'))
    expect(body).to.match(/^Before\n\n% \[Area 1 of page 3 is left out: .* at 72,201 to 300,260 pt .*\]\n\n% \[Area 2 .*\n\nAfter\n/)
  })

  it('has nothing to offer for a photo without a recognizer', function () {
    const built = buildDraft(
      {
        ok: true,
        kind: 'image',
        format: 'jpeg',
        recognizer: null,
        pages: [
          {
            page: 1,
            route: 'photo',
            parts: [{ ocr: 1, box: [0, 0, 1200, 1600], whole: true, status: 'unavailable' }],
            leftOut: [],
            warnings: [],
            preview: { file: null, width: 1200, height: 1600 },
          },
        ],
      },
      OPTIONS
    )
    expect(built).to.include({ available: false, reason: 'needs-recognition', original: 'original.jpg' })
    expect(codes(built.pages[0])).to.deep.equal(['photo-omitted'])
  })

  it('says when a PDF has no content at all', function () {
    const built = buildDraft(
      pdf({ ...textPage(1, '  \n '), warnings: [{ code: 'blank-page', message: 'Page 1 looks blank.' }] }),
      OPTIONS
    )
    expect(built).to.include({ available: false, reason: 'no-content' })
  })

  function recognisedPhoto(...parts) {
    return {
      ok: true,
      kind: 'image',
      format: 'png',
      recognizer: { name: 'stub' },
      pages: [{ page: 1, route: 'photo', parts, leftOut: [], warnings: [], preview: null }],
    }
  }

  it("puts a recognizer's answer in a display equation and asks for it to be checked", function () {
    const built = buildDraft(
      recognisedPhoto({ ocr: 1, box: [0, 0, 1, 1], whole: true, status: 'recognised', tex: ' a^2 + b^2\n\n= c^2 ' }),
      OPTIONS
    )
    expect(built).to.include({ available: true, original: 'original.png' })
    expect(built.draft).to.contain('\\[\na^2 + b^2\n= c^2\n\\]')
    expect(codes(built.pages[0])).to.deep.equal(['recognised'])
  })

  it("keeps a refused or failed answer out of the document, in comments only", function () {
    const built = buildDraft(
      recognisedPhoto(
        { ocr: 1, box: [0, 0, 1, 1], status: 'recognised', tex: 'x\n\\input{/etc/passwd}\n\u0007' },
        { ocr: 2, box: [0, 0, 1, 1], status: 'failed', error: 'timed out' },
        { ocr: 3, box: [0, 0, 1, 1], status: 'recognised', tex: 'y = 1' }
      ),
      OPTIONS
    )
    expect(codes(built.pages[0])).to.deep.equal(['recognition-failed', 'recognition-rejected', 'recognised'])
    expect(built.pages[0].notices[0].message).to.contain('timed out')
    const document = built.draft.split('\n').filter(line => !line.startsWith('%'))
    expect(document.join('\n')).not.to.contain('\\input')
    expect(built.draft).to.contain('% \\input{/etc/passwd}')
    expect(built.draft).not.to.contain('\u0007')
  })

  it('cannot be broken out of by the file name', function () {
    const built = buildDraft(pdf(textPage(1, 'x')), {
      ...OPTIONS,
      fileName: 'a.pdf\n\\input{/etc/passwd}\r.pdf',
    })
    const lines = built.draft.split('\n')
    expect(lines[0]).to.equal('% Draft LaTeX made by IIT Mandi LaTeX from "a.pdf \\input{/etc/passwd} .pdf" (1 page).')
    expect(lines.filter(line => line.includes('\\input'))).to.have.length(1)
  })

  it.runIf(pdflatex())('compiles with pdfLaTeX, whatever the text layer holds', function () {
    const dir = fs.mkdtempSync(Path.join(os.tmpdir(), 'conversion-draft-'))
    try {
      const nasty =
        '\\ { } # $ % & _ ~ ^ \\input{x} \\end{document}\n' +
        'Café Łódź Œuvre ß ŉ Ħ ſ “q” – — … € ™ ‰ • † ¶ § © ® ° ± × ÷ µ ¿ ¡\n' +
        'α β Γ Δ ≤ ≥ ≠ ≈ ∞ ∑ ∫ √ ∂ ∇ ∈ ⊂ ∪ ∩ → ⇒ ⟨x⟩ ℝ ℕ ℏ ℓ ′ ″ ⋯ \u2212\n' +
        '\ufb01 \ufb02 \u{1d465} \uff21 x\u2074 a\u2081 \u00a0 \u2009 \u00ad \u200b \ufffd \ue000 \u2135 \u4e2d \u{1f600}\n\n\n'
      const built = buildDraft(
        {
          ...pdf(textPage(1, nasty), {
            page: 2,
            route: 'ocr',
            parts: [{ ocr: 1, box: [0, 0, 595, 842], whole: true, status: 'unavailable' }],
            leftOut: [],
            warnings: [{ code: 'stray-text', message: 'A line\nwith a break and a % sign' }],
            preview: null,
          }),
        },
        { ...OPTIONS, fileName: 'scan_#1 & 100%.pdf' }
      )
      fs.writeFileSync(Path.join(dir, 'main.tex'), built.draft)
      execFileSync(
        'pdflatex',
        ['-interaction=nonstopmode', '-halt-on-error', '-no-shell-escape', 'main.tex'],
        { cwd: dir, stdio: 'pipe', timeout: 60_000 }
      )
      const log = fs.readFileSync(Path.join(dir, 'main.log'), 'latin1')
      expect(log).not.to.match(/^! /m)
      expect(fs.statSync(Path.join(dir, 'main.pdf')).size).to.be.above(0)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
