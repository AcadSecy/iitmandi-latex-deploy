import { expect } from 'chai'
import {
  escapeQr,
  fromSelection,
  isDense,
  MAX_LENGTH,
  qrCode,
  QrInput,
  QrKind,
  qrProblem,
  qrText,
  sizeFor,
} from '../../frontend/js/qr-code'
import { qrSquares } from '../../frontend/js/qr-squares'

const input = (kind: QrKind, content: string, subject = ''): QrInput => ({
  kind,
  content,
  subject,
})

// What the LaTeX package makes of the escapes
const read = (code: string) =>
  code.replace(/\\(.)/g, (_, ch) => (ch === '?' ? '\n' : ch))

describe('qrText', function () {
  it('keeps telephone numbers and places', function () {
    for (const link of [
      'tel:+919876543210',
      'tel:1905267',
      'geo:31.77,76.98',
    ]) {
      expect(qrText(input('link', link))).to.equal(link)
    }
    expect(qrText(input('link', 'localhost:3000'))).to.equal(
      'https://localhost:3000'
    )
  })

  it('keeps a link as it is, and adds https where nothing is said', function () {
    const link = 'http://example.org/~a/b%20c?x=1&y={2}#part_3'
    expect(qrText(input('link', ` ${link} `))).to.equal(link)
    expect(qrText(input('link', 'example.org/a'))).to.equal(
      'https://example.org/a'
    )
    expect(qrText(input('link', 'example.org:8080/a'))).to.equal(
      'https://example.org:8080/a'
    )
    expect(qrText(input('link', 'tel:+911905'))).to.equal('tel:+911905')
    expect(qrText(input('link', '  '))).to.equal('')
  })

  it('spells other letters of a link in ASCII', function () {
    expect(
      qrText(
        input('link', 'https://b\u00fccher.example/\u00fc?q=\u0939#\u{1f600}')
      )
    ).to.equal('https://xn--bcher-kva.example/%C3%BC?q=%E0%A4%B9#%F0%9F%98%80')
  })

  it('writes an email address with a subject', function () {
    expect(qrText(input('email', 'a@example.org'))).to.equal(
      'mailto:a@example.org'
    )
    expect(qrText(input('email', 'mailto:a@example.org', 'R&D 5%'))).to.equal(
      'mailto:a@example.org?subject=R%26D%205%25'
    )
  })

  it('keeps the lines and spaces of a text', function () {
    expect(qrText(input('text', ' a  b\r\nc\n'))).to.equal('a  b\nc')
  })
})

describe('qrProblem', function () {
  it('names what cannot go into a code', function () {
    expect(qrProblem(input('link', ''))).to.deep.equal({ kind: 'empty' })
    expect(qrProblem(input('link', 'https://example.org'))).to.equal(null)
    expect(qrProblem(input('text', 'caf\u00e9 \u0939 \u00e9'))).to.deep.equal({
      kind: 'letters',
      letters: '\u00e9 \u0939',
    })
    expect(qrProblem(input('text', 'a\tb'))?.kind).to.equal('letters')
    expect(qrProblem(input('text', 'x'.repeat(MAX_LENGTH)))).to.equal(null)
    expect(qrProblem(input('text', 'x'.repeat(MAX_LENGTH + 1)))).to.deep.equal({
      kind: 'long',
      length: MAX_LENGTH + 1,
    })
  })

  it('takes one email address', function () {
    for (const good of ['a@example.org', 'a.b+c_d@mail.example.ac.in']) {
      expect(qrProblem(input('email', good, 'x y')), good).to.equal(null)
    }
    for (const bad of ['a', 'a@b', 'a b@example.org', 'a@b.c,d@e.f', 'a@b.']) {
      expect(qrProblem(input('email', bad)), bad).to.deep.equal({
        kind: 'email',
      })
    }
  })
})

describe('qrCode', function () {
  it('escapes all that is special to LaTeX, and can be read back', function () {
    expect(escapeQr('a%b#c&d~e_f^g$h{i}\\j k')).to.equal(
      'a\\%b\\#c\\&d\\~e\\_f\\^g\\$h\\{i\\}\\\\j\\ k'
    )
    const ascii = Array.from({ length: 95 }, (_, i) =>
      String.fromCharCode(32 + i)
    ).join('')
    for (const text of [ascii, 'two  spaces\n\nand \\\\? lines\\']) {
      expect(read(escapeQr(text))).to.equal(text)
    }
  })

  it('writes the code with text below it', function () {
    expect(
      qrCode({
        text: 'https://example.org/a_b',
        size: 2.5,
        caption: ' R&D  $x^2$ ',
      })
    ).to.equal(
      '\\begin{center}\n  \\qrcode*[height=2.5cm]{https://example.org/a\\_b}\\\\[6pt]\n  R\\&D $x^2$\n\\end{center}'
    )
    expect(qrCode({ text: 'a', size: 3, caption: '' })).to.equal(
      '\\begin{center}\n  \\qrcode*[height=3cm]{a}\n\\end{center}'
    )
  })
})

describe('the size of a QR code', function () {
  it('knows when the squares get too small', function () {
    expect(isDense(25, 2.5)).to.equal(false)
    expect(isDense(57, 2.5)).to.equal(true)
    for (const modules of [21, 25, 57, 85]) {
      expect(isDense(modules, sizeFor(modules))).to.equal(false)
    }
  })
})

describe('qrSquares', function () {
  it('draws every black square once', async function () {
    const { size, path } = await qrSquares('https://example.org')
    expect(size).to.equal(25)
    const cells = new Set<string>()
    for (const [, x, y, length] of path.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) {
      for (let i = 0; i < Number(length); i++)
        cells.add(`${Number(x) + i},${y}`)
    }
    // the three corner patterns
    for (const [x, y] of [
      [0, 0],
      [18, 0],
      [0, 18],
    ]) {
      expect(cells.has(`${x},${y}`)).to.equal(true)
      expect(cells.has(`${x + 1},${y + 1}`)).to.equal(false)
      expect(cells.has(`${x + 3},${y + 3}`)).to.equal(true)
    }
  })
})

describe('fromSelection', function () {
  it('takes a link or an address from the selected text', function () {
    expect(fromSelection('\\url{https://example.org/a\\_b}')).to.deep.equal({
      kind: 'link',
      content: 'https://example.org/a_b',
    })
    expect(fromSelection(' https://example.org ')).to.deep.equal({
      kind: 'link',
      content: 'https://example.org',
    })
    expect(fromSelection('a@example.org')).to.deep.equal({
      kind: 'email',
      content: 'a@example.org',
    })
    expect(fromSelection('some words')).to.deep.equal({})
  })
})
