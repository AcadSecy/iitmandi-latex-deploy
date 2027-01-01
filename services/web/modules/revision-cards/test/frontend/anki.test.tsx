import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { ankiFile, AnkiWords, writeOutMacros } from '../../frontend/js/anki'
import { readProject } from '../../frontend/js/cards'
import { collectMacros } from '../../frontend/js/macros'
import StudyView from '../../frontend/js/components/study-view'

const WORDS: AnkiWords = {
  kind: kind => kind.charAt(0).toUpperCase() + kind.slice(1),
  proof: 'Proof',
  solution: 'Solution',
  picture: name => (name ? `Picture left out: ${name}` : 'Drawing left out'),
}

const notesOf = (body: string, preamble = '') =>
  readProject(
    new Map([
      [
        'main.tex',
        `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`,
      ],
    ]),
    'main.tex'
  )
const fileOf = (body: string, preamble = '', name = 'Algebra 1') => {
  const notes = notesOf(body, preamble)
  return ankiFile(notes, notes.cards, name, WORDS)
}
const rows = (file: string) =>
  file
    .split('\n')
    .slice(4, -1)
    .map(line => line.split('\t'))

describe('revision cards: the file for Anki', function () {
  it('begins with the lines that the app reads, then one card a line', function () {
    const file = fileOf(
      '\\section{Groups}\n\\begin{definition}[Group]\nA set $G$ with\n\na product.\n\\end{definition}'
    )
    expect(file).to.equal(
      [
        '#separator:tab',
        '#html:true',
        '#tags:Algebra_1',
        '#tags column:3',
        '<small>Definition</small><br><b>Group</b>\tA set \\(G\\) with<br><br>a product.\tDefinition Groups',
        '',
      ].join('\n')
    )
  })

  it('writes displays between \\[ and \\], without what only the PDF needs', function () {
    const [[, answer]] = rows(
      fileOf(
        '\\begin{theorem}[T]\\begin{align}\\label{a} a &= b \\\\ c &< d \\nonumber \\end{align} and \\[ x \\]\\end{theorem}'
      )
    )
    expect(answer).to.equal(
      '\\[\\begin{aligned} a &amp;= b \\\\ c &amp;&lt; d \\end{aligned}\\]and\\[x\\]'
    )
  })

  it('keeps every card on three fields whatever the notes hold', function () {
    const all = rows(
      fileOf(
        [
          '\\begin{definition}[\\#1 "best"\tword]A <b>set</b> & "more"',
          '\\begin{itemize}\n\\item one\t\\item two\n\\end{itemize}',
          '\\begin{verbatim}\n# if (a < b)\n\treturn;\n\\end{verbatim}\\end{definition}',
          '\\begin{definition}[समूह]एक समुच्चय 50\\% \\_ok\\end{definition}',
        ].join('\n')
      )
    )
    expect(all).to.have.length(2)
    for (const row of all) {
      expect(row).to.have.length(3)
      expect(row.join('')).not.to.include('"')
      expect(row[0]).not.to.match(/^#/)
    }
    expect(all[0][1]).to.include('A &lt;b&gt;set&lt;/b&gt;')
    expect(all[0][1]).to.include('<ul><li>one</li><li>two</li></ul>')
    expect(all[0][1]).to.include('# if (a &lt; b)<br> return;')
    expect(all[1][0]).to.include('समूह')
    expect(all[1][1]).to.include('50% _ok')
  })

  it('keeps a formula whole that has words with a formula in them', function () {
    const [[, answer]] = rows(
      fileOf(
        '\\begin{definition}[F]$a \\text{ if $b$} c$ and $\\{d$.\\end{definition}'
      )
    )
    expect(answer).to.equal('\\(a \\text{ if $b$} c\\) and \\(\\{d\\).')
  })

  it('names the pictures that are left out', function () {
    const [[, answer]] = rows(
      fileOf(
        '\\begin{definition}[Tree]See \\includegraphics[width=3cm]{figures/tree.png}\n\\begin{figure}\\includegraphics{b.pdf}\\end{figure}\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}\\end{definition}'
      )
    )
    expect(answer).to.include('[Picture left out: figures/tree.png]')
    expect(answer).to.include('[Picture left out: b.pdf]')
    expect(answer).to.include('[Drawing left out]')
  })

  it('adds the proof, and tells cards with the same question apart', function () {
    const all = rows(
      fileOf(
        [
          '\\section{A}\\begin{theorem}[Same]One.\\end{theorem}\\begin{proof}Easy.\\end{proof}',
          '\\section{B}\\begin{theorem}[Same]Two.\\end{theorem}',
          '\\begin{theorem}[Same]Three.\\end{theorem}',
        ].join('\n')
      )
    )
    expect(all[0][1]).to.equal('One.<hr><b>Proof</b><br>Easy.')
    expect(new Set(all.map(([front]) => front)).size).to.equal(3)
    expect(all[1][0]).to.include('B')
  })

  describe('commands of the project in formulas', function () {
    const write = (tex: string, ...definitions: string[]) =>
      writeOutMacros(tex, collectMacros(definitions.join('\n')))

    it('are written out, with their arguments', function () {
      expect(
        write(
          '\\R^\\n \\norm{\\vv x} \\norm[2]{y} \\argmax x',
          '\\newcommand{\\R}{\\mathbb{R}}',
          '\\newcommand{\\n}{n}',
          '\\newcommand{\\vv}[1]{\\mathbf{#1}}',
          '\\newcommand{\\norm}[2][1]{\\lVert #2\\rVert_{#1}}',
          '\\DeclareMathOperator*{\\argmax}{arg\\,max}'
        )
      ).to.equal(
        '\\mathbb{R}^{n} \\lVert \\mathbf{x}\\rVert_{1} \\lVert y\\rVert_{2} \\operatorname*{arg\\,max} x'
      )
    })

    it('do not run into the next letter', function () {
      expect(write('\\eps x\\eps', '\\def\\eps{\\varepsilon}')).to.equal(
        '\\varepsilon x\\varepsilon'
      )
    })

    it('do not run into their arguments', function () {
      expect(
        write(
          '\\norm{x} \\pair{\\alpha}{b} \\sqrt\\n',
          '\\newcommand{\\norm}[1]{\\left\\lVert#1\\right\\rVert}',
          '\\newcommand{\\pair}[2]{#1#2}',
          '\\newcommand{\\n}{n}'
        )
      ).to.equal('\\left\\lVert x\\right\\rVert \\alpha b \\sqrt n')
    })

    it('that are changed with \\let end, and wrap once', function () {
      expect(
        write(
          '\\vec{\\vec a}',
          '\\let\\oldvec\\vec',
          '\\renewcommand{\\vec}[1]{\\oldvec{\\mathbf{#1}}}'
        )
      ).to.equal('\\vec{\\mathbf{\\vec{\\mathbf{a}}}}')
    })

    it('that use each other for ever come to an end', function () {
      expect(
        write('\\a', '\\newcommand{\\a}{\\b\\b}', '\\newcommand{\\b}{\\a\\a}')
          .length
      ).to.be.below(5000)
    })

    it('leave the line breaks alone', function () {
      const [[, answer]] = rows(
        fileOf(
          '\\begin{theorem}[T]\\[ \\begin{dcases} a \\\\(b) & \\text{if \\(c\\)} \\end{dcases} \\bm{x} \\coloneqq \\SI{5}{\\metre} \\]\\end{theorem}'
        )
      )
      expect(answer).to.include('\\begin{cases} a \\\\(b) &amp; \\text{if $c$}')
      expect(answer).to.include('\\boldsymbol{x} \\mathrel{:=}')
      expect(answer).not.to.include('\\SI')
    })
  })

  it('is saved from the dialog with the chosen cards', async function () {
    resetMeta()
    localStorage.clear()
    const notes = notesOf(
      '\\begin{definition}[A]One.\\end{definition}\\begin{theorem}[B]Two.\\end{theorem}'
    )
    let saved: Blob | null = null
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = blob => {
      saved = blob as Blob
      return 'blob:x'
    }
    URL.revokeObjectURL = () => {}
    sinon.stub(HTMLAnchorElement.prototype, 'click')
    const t = (key: string, options = {}) => i18n.t(key, options)
    const screen = render(
      <StudyView
        projectId="p"
        notes={notes}
        name="N"
        onShowInNotes={() => {}}
      />
    )
    fireEvent.click(
      screen.getByRole('button', { name: t('revision_cards_anki_title') })
    )
    fireEvent.click(screen.getByRole('button', { name: /^Theorem/ }))
    fireEvent.click(
      screen.getByRole('button', {
        name: t('revision_cards_anki_save', { count: 1 }),
      })
    )
    const text = await new Promise<string>(resolve => {
      const reader = new window.FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.readAsText(saved!)
    })
    expect(text).to.include('#tags:N\n')
    expect(text).to.include('One.')
    expect(text).not.to.include('Two.')
    expect(screen.container.textContent).to.include('revision-cards.txt')
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    sinon.restore()
    cleanup()
    localStorage.clear()
  })
})
