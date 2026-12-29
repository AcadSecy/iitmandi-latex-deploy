import { expect } from 'chai'
import { EditorSelection, EditorState } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { history, undo } from '@codemirror/commands'
import { SyntaxNode } from '@lezer/common'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { atomicDecorations } from '@/features/source-editor/extensions/visual/atomic-decorations'
import { markDecorations } from '@/features/source-editor/extensions/visual/mark-decorations'
import { visualKeymap } from '@/features/source-editor/extensions/visual/visual-keymap'
import { listItemMarker } from '@/features/source-editor/extensions/visual/list-item-marker'
import { typedSigns } from '@/features/source-editor/extensions/visual/typed-signs'
import {
  indentDecrease,
  indentIncrease,
  toggleBold,
  toggleBulletList,
  toggleItalic,
  toggleNumberedList,
} from '@/features/source-editor/extensions/toolbar/commands'
import { generateTable } from '@/features/source-editor/components/table-generator/utils'
import { removeRowOrColumns } from '@/features/source-editor/components/table-generator/toolbar/commands'
import { TableSelection } from '@/features/source-editor/components/table-generator/contexts/selection-context'
import { Positions } from '@/features/source-editor/components/table-generator/tabular'

const STUDENT_DOCS: Record<string, string> = {
  'B.Tech report': `\\documentclass[12pt,a4paper]{report}
\\usepackage{graphicx}
\\usepackage{amsmath,amssymb}
\\usepackage{siunitx}
\\usepackage{hyperref}
\\title{Smart Grid Monitoring System}
\\author{Rohan Sharma \\and Priya Verma}
\\date{\\today}
\\begin{document}
\\maketitle
\\tableofcontents
\\begin{abstract}
This report studies R \\& D trends at 50\\% load over \\SI{10}{\\kilo\\meter}.
\\end{abstract}
\\chapter{Introduction}
\\label{chap:intro}
The system measures voltage and current\\footnote{Sampled at 1 kHz.}. See \\cite{knuth1984} and Figure~\\ref{fig:arch}.
More info at \\href{https://example.edu/grid}{project page} or \\url{https://example.edu}.
\\section{Objectives}
\\begin{itemize}
  \\item Measure power factor accurately % inline note
  \\begin{enumerate}
    \\item Single-phase load
    \\item Three-phase load
  \\end{enumerate}
  \\item Reduce transmission losses
\\end{itemize}
\\begin{description}
  \\item[RMS] Root mean square value.
  \\item[THD] Total harmonic distortion.
\\end{description}
\\section{Model}
\\begin{equation}
  P = VI \\cos\\phi
\\end{equation}
For small angles, $\\cos\\phi \\approx 1 - \\phi^2/2$.
\\[
  I_{\\text{rms}} = \\sqrt{\\frac{1}{T}\\int_0^T i(t)^2\\,dt}
\\]
\\end{document}
`,
  'lab report': `\\documentclass{article}
\\usepackage{graphicx}
\\usepackage{amsmath}
\\usepackage{siunitx}
\\usepackage{array}
\\title{Physics Lab 4: Ohm's Law}
\\author{Asha Patel}
\\begin{document}
\\maketitle
\\section{Procedure}
We measured R \\& D resistor values at 25\\% humidity.
\\begin{figure}[htbp]
  \\centering
  \\includegraphics[width=0.8\\linewidth]{circuit.png}
  \\caption{Experimental setup for measuring $V$-$I$ curve.}
  \\label{fig:setup}
\\end{figure}
\\section{Observations}
\\begin{table}[h]
  \\centering
  \\caption{Measured voltage and current}
  \\label{tab:data}
  \\begin{tabular}{|l|c|r|}
    \\hline
    Trial & Voltage (V) & Current (A) \\\\ % header comment
    \\hline
    1 & 2.0 & 0.10 \\\\ % row 1
    \\hline
    2 & 4.0 & 0.21 \\\\
    \\hline
    \\multicolumn{2}{|c|}{R \\& D avg} & 0.15 \\\\
    \\hline
  \\end{tabular}
\\end{table}
\\begin{table}[h]
  \\centering
  \\begin{tabular}{l S[table-format=2.2] p{3cm}}
    Trial & {Value} & Notes \\\\
    A & 1.25 & Good run \\\\
    B & 2.50 & Slight drift
  \\end{tabular}
\\end{table}
\\end{document}
`,
  'thesis chapter': `\\documentclass{report}
\\usepackage{booktabs}
\\usepackage{tabularx}
\\usepackage{longtable}
\\usepackage{multirow}
\\usepackage{subfig}
\\usepackage{subcaption}
\\usepackage{amsmath}
\\usepackage{hyperref}
\\usepackage{cleveref}
\\begin{document}
\\chapter{Methodology}
\\label{chap:method}
As shown in \\cref{fig:combined}, \\Cref{eq:loss}, \\crefrange{fig:a}{fig:b}, \\autoref{tab:big}, and \\eqref{eq:loss}:
\\begin{equation}
  \\label{eq:loss}
  \\mathcal{L} = \\sum_{i=1}^n (y_i - \\hat{y}_i)^2
\\end{equation}
\\begin{figure}[htbp]
  \\centering
  \\subfloat[First plot\\label{fig:a}]{\\includegraphics[width=0.45\\textwidth]{a.png}}
  \\hfill
  \\subfloat[Second plot\\label{fig:b}]{\\includegraphics[width=0.45\\textwidth]{b.png}}
  \\caption{Using subfloat.}
  \\label{fig:combined}
\\end{figure}
\\begin{figure}[htbp]
  \\centering
  \\begin{subfigure}[b]{0.45\\textwidth}
    \\includegraphics[width=\\linewidth]{c.png}
    \\caption{Subfigure C}
    \\label{fig:c}
  \\end{subfigure}
  \\caption{Using subfigure.}
\\end{figure}
\\begin{table}[htbp]
  \\centering
  \\caption{Summary results}
  \\label{tab:big}
  \\begin{tabular}{lccc}
    \\toprule
    Model & \\multicolumn{2}{c}{Accuracy (\\%)} & F1 \\\\
    \\cmidrule(lr){2-3}
    & Train & Test & \\\\
    \\midrule
    \\multirow{2}{*}{Baseline} & 91.2 & 85.4 & 0.85 \\\\
    & 92.0 & 86.1 & 0.86 \\\\
    Ours & 95.3 & 90.7 & 0.91 \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}
\\begin{tabularx}{\\textwidth}{l X r}
  \\toprule
  Key & Description & Score \\\\
  \\midrule
  A & Very long description spanning across width & 10 \\\\
  \\bottomrule
\\end{tabularx}
\\begin{longtable}{lcc}
  \\caption{Long data table} \\label{tab:long} \\\\
  \\toprule
  ID & Metric & Value \\\\
  \\midrule
  \\endfirsthead
  \\multicolumn{3}{c}{Continued from previous page} \\\\
  \\toprule
  ID & Metric & Value \\\\
  \\midrule
  \\endhead
  \\bottomrule
  \\endfoot
  1 & Precision & 0.88 \\\\
  2 & Recall & 0.92 \\\\
\\end{longtable}
\\end{document}
`,
  'article with code': `\\documentclass{article}
\\usepackage{algorithm}
\\usepackage{algpseudocode}
\\usepackage{listings}
\\usepackage{minted}
\\usepackage{amsthm}
\\newtheorem{theorem}{Theorem}
\\title{Fast Sorting in Practice}
\\author{Kiran Rao\\thanks{Dept of CS} \\and Neha Gupta}
\\begin{document}
\\maketitle
\\begin{abstract}
We benchmark quicksort and mergesort.
\\end{abstract}
\\keywords{sorting, algorithms}
\\section{Algorithm}
\\begin{algorithm}
  \\caption{Binary Search}
  \\label{alg:bs}
  \\begin{algorithmic}[1]
    \\State $l \\gets 0$, $r \\gets n - 1$
    \\While{$l \\le r$}
      \\State $m \\gets \\lfloor (l + r)/2 \\rfloor$
    \\EndWhile
  \\end{algorithmic}
\\end{algorithm}
\\begin{theorem}[Correctness]
The loop terminates in $O(\\log n)$ steps.
\\end{theorem}
\\section{Listings}
Inline code \\lstinline|x_1 = a % 2| and \\lstinline{y_2 = b & c} and \\verb|a&b%c|.
\\begin{lstlisting}[language=Python, caption=Quick example]
def f(x):
    return x % 2 # comment with \\end{document}
\\end{lstlisting}
\\section{Minted}
Inline minted \\mintinline{python}{d = {'a': 1 % 2}}.
\\begin{minted}{python}
def g(y):
    # 100% safe, x_1 = y & 1
    return y ** 2
\\end{minted}
\\begin{verbatim}
raw & text % 100 # not a macro
\\end{verbatim}
\\end{document}
`,
  CV: `\\documentclass[11pt,a4paper]{article}
\\usepackage{hyperref}
\\usepackage{xcolor}
\\newcommand{\\resumeItem}[1]{\\item\\small{#1}}
\\begin{document}
\\begin{center}
  {\\LARGE \\textbf{Student Name}} \\\\
  \\href{mailto:student@example.edu}{student@example.edu} \\textbar{} \\url{https://example.edu/student}
\\end{center}
\\section*{Education}
\\begin{tabular*}{\\textwidth}{l@{\\extracolsep{\\fill}}r}
  \\textbf{B.Tech Computer Science} & 2022--2026 \\\\
  CGPA: 8.9/10 & R \\& D Track \\\\
\\end{tabular*}
\\section*{Experience}
\\begin{itemize}
  \\resumeItem{Built API handling 50\\% more traffic with \\#1 latency.}
  \\item \\textbf{Intern}, Example Labs \\hfill Summer 2025
  \\begin{itemize}
    \\item Reduced cost by \\$1,000 using \\texttt{cache\\_key}.
  \\end{itemize}
\\end{itemize}
\\section*{Skills}
\\begin{description}
  \\item[Languages:] Python, C++, \\LaTeX{}, \\TeX{}
  \\item[Tools:] \\textcolor{blue}{Git}, \\colorbox{yellow}{Docker}
\\end{description}
\\end{document}
`,
  'Beamer slides': `\\documentclass{beamer}
\\usetheme{Madrid}
\\title{Neural Pruning}
\\subtitle{A Brief Overview}
\\author{Speaker Name}
\\begin{document}
\\begin{frame}
  \\titlepage
\\end{frame}
\\begin{frame}{Key Ideas}{Why prune?}
  \\begin{itemize}
    \\item<1-> Dense models are expensive (100\\% FLOPs)
    \\item<2-> Structured pruning saves memory
  \\end{itemize}
  \\pause
  \\textbf<2>{Highlighted} and \\only<2>{Only on slide 2}.
\\end{frame}
\\begin{frame}[fragile]{Code Slide}
  \\begin{lstlisting}[language=Python]
mask = weights.abs() > threshold
  \\end{lstlisting}
\\end{frame}
\\begin{frame}{Results}
  \\begin{tabular}{lc}
    \\hline
    Method & Acc (\\%) \\\\
    \\hline
    Dense & 92.1 \\\\
    Pruned & 91.8 \\\\
    \\hline
  \\end{tabular}
\\end{frame}
\\end{document}
`,
}

function makeView(
  doc: string,
  selection: EditorSelection | number,
  parseAll = true
) {
  window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  const parent = document.body.appendChild(document.createElement('div'))
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection:
        typeof selection === 'number'
          ? EditorSelection.cursor(selection)
          : selection,
      extensions: [
        history(),
        LaTeXLanguage,
        atomicDecorations,
        markDecorations,
        listItemMarker,
        visualKeymap,
        typedSigns,
      ],
    }),
  })
  if (parseAll) {
    ensureSyntaxTree(view.state, doc.length, 5000)
  }
  return {
    view,
    cleanup() {
      view.destroy()
      parent.remove()
    },
  }
}

function parseFirstTable(view: EditorView) {
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  let foundTabular: SyntaxNode | null = null
  syntaxTree(view.state).iterate({
    enter(ref) {
      if (ref.type.is('TabularEnvironment')) {
        foundTabular = ref.node
        return false
      }
    },
  })
  const tabularNode = foundTabular as SyntaxNode | null
  if (!tabularNode) {
    throw new Error('No TabularEnvironment found')
  }
  const parsed = generateTable(tabularNode, view.state)
  const positions: Positions = {
    cells: parsed.cellPositions,
    columnDeclarations: parsed.specification,
    rowPositions: parsed.rowPositions,
    tabular: { from: tabularNode.from, to: tabularNode.to },
  }
  return { parsed, positions }
}

function preambleRanges(view: EditorView) {
  const ranges: Array<{ from: number; to: number }> = []
  for (const facet of view.state.facet(EditorView.decorations)) {
    if (typeof facet === 'function') continue
    facet.between(0, view.state.doc.length, (from, to, deco: Decoration) => {
      if (deco.spec.widget?.constructor.name === 'PreambleWidget') {
        ranges.push({ from, to })
      }
    })
  }
  return ranges
}

function pressEnter(view: EditorView) {
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
  })
  view.contentDOM.dispatchEvent(event)
  return event.defaultPrevented
}

describe('Visual editor on student documents', function () {
  this.timeout(15000)

  for (const [name, doc] of Object.entries(STUDENT_DOCS)) {
    it(`loads a ${name} without crashing or hiding the document body`, function () {
      const { view, cleanup } = makeView(doc, doc.indexOf('\\end{document}'))
      try {
        expect(view.state.doc.toString()).to.equal(doc)
        const preambles = preambleRanges(view)
        expect(preambles).to.have.length(1)
        const bodyStart = doc.indexOf('\\begin{document}')
        const maketitlePos = doc.indexOf('\\maketitle')
        const expectedMax =
          maketitlePos !== -1
            ? maketitlePos
            : bodyStart + '\\begin{document}'.length + 1
        expect(preambles[0].to).to.be.at.most(expectedMax)
      } finally {
        cleanup()
      }
    })
  }

  it('does not hide body text inside the preamble when \\title, \\author, or \\affiliation appears after \\begin{document}', function () {
    for (const command of [
      '\\title{Late Title}',
      '\\author{Late Author}',
      '\\affil{Dept}',
      '\\affiliation{Dept}',
    ]) {
      const doc = `\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n${command}\nSecond paragraph.\n\\end{document}`
      const { view, cleanup } = makeView(doc, doc.indexOf('Second paragraph.'))
      try {
        const preambles = preambleRanges(view)
        expect(preambles, command).to.have.length(1)
        expect(preambles[0].to, command).to.be.at.most(
          doc.indexOf('First paragraph.')
        )
      } finally {
        cleanup()
      }
    }
  })

  it('does not insert \\item when pressing Enter inside code, equations, tables, or math within a list', function () {
    const cases: Array<[string, string, string]> = [
      [
        'lstlisting',
        '\\begin{itemize}\n\\item Code:\n\\begin{lstlisting}\nx = 1\n\\end{lstlisting}\n\\end{itemize}',
        'x = 1',
      ],
      [
        'verbatim',
        '\\begin{itemize}\n\\item V:\n\\begin{verbatim}\nfoo\n\\end{verbatim}\n\\end{itemize}',
        'foo',
      ],
      [
        'minted',
        '\\begin{itemize}\n\\item M:\n\\begin{minted}{python}\ndef f():\n\\end{minted}\n\\end{itemize}',
        'def f():',
      ],
      [
        'equation',
        '\\begin{itemize}\n\\item Eq:\n\\begin{equation}\na = b\n\\end{equation}\n\\end{itemize}',
        'a = b',
      ],
      [
        'tabular',
        '\\begin{itemize}\n\\item T:\n\\begin{tabular}{cc}\na & b \\\\\n\\end{tabular}\n\\end{itemize}',
        'a & b',
      ],
      [
        'inline math',
        '\\begin{itemize}\n  \\item See $a + b$ here\n\\end{itemize}',
        'a +',
      ],
    ]
    for (const [label, doc, marker] of cases) {
      const pos = doc.indexOf(marker) + marker.length
      const { view, cleanup } = makeView(doc, pos)
      try {
        const handled = pressEnter(view)
        expect(handled, label).to.equal(false)
        expect(view.state.doc.toString(), label).to.equal(doc)
      } finally {
        cleanup()
      }
    }

    // Normal nested list Enter still creates a new \item
    const nested =
      '\\begin{itemize}\n  \\item Outer\n  \\begin{enumerate}\n    \\item Inner\n  \\end{enumerate}\n\\end{itemize}'
    const { view, cleanup } = makeView(
      nested,
      nested.indexOf('Inner') + 'Inner'.length
    )
    try {
      expect(pressEnter(view)).to.equal(true)
      expect(view.state.doc.toString()).to.equal(
        '\\begin{itemize}\n  \\item Outer\n  \\begin{enumerate}\n    \\item Inner\n    \\item \n  \\end{enumerate}\n\\end{itemize}'
      )
    } finally {
      cleanup()
    }
  })

  it('does not break braces when toggling bold or italic at \\textbf|{ab} or at EOF after }', function () {
    const mid = 'x \\textbf{ab} y'
    const { view: v1, cleanup: c1 } = makeView(mid, mid.indexOf('{'))
    try {
      toggleBold(v1)
      expect(v1.state.doc.toString()).to.equal('x \\textbf{}\\textbf{ab} y')
      undo(v1)
      expect(v1.state.doc.toString()).to.equal(mid)
    } finally {
      c1()
    }

    const eof = '\\textbf{ab}'
    const { view: v2, cleanup: c2 } = makeView(eof, eof.length)
    try {
      toggleBold(v2)
      expect(v2.state.doc.toString()).to.equal('\\textbf{ab}\\textbf{}')
      undo(v2)
      expect(v2.state.doc.toString()).to.equal(eof)
    } finally {
      c2()
    }

    const italicEof = '\\textit{ab}'
    const { view: v3, cleanup: c3 } = makeView(italicEof, italicEof.length)
    try {
      toggleItalic(v3)
      expect(v3.state.doc.toString()).to.equal('\\textit{ab}\\textit{}')
    } finally {
      c3()
    }
  })

  it('shrinks or deletes \\multicolumn cells accurately when removing a column', function () {
    const mcLeft =
      '\\begin{tabular}{lcr}\n\\hline\nA & B & C \\\\\n\\hline\n\\multicolumn{2}{c}{AB} & C \\\\\n\\hline\n1 & 2 & 3 \\\\\n\\hline\n\\end{tabular}'
    for (const col of [0, 1]) {
      const { view, cleanup } = makeView(mcLeft, 0)
      try {
        const { parsed, positions } = parseFirstTable(view)
        removeRowOrColumns(
          view,
          new TableSelection({ row: 0, cell: col }, { row: 2, cell: col }),
          positions,
          parsed.cellSeparators,
          parsed.table
        )
        expect(view.state.doc.toString(), `mcLeft col ${col}`).to.include(
          '\\multicolumn{1}{c}{AB}'
        )
        const reparsed = parseFirstTable(view)
        expect(reparsed.parsed.table.columns).to.have.length(2)
        for (const row of reparsed.parsed.table.rows) {
          const width = row.cells.reduce(
            (sum, cell) => sum + (cell.multiColumn?.columnSpan ?? 1),
            0
          )
          expect(width, `mcLeft col ${col}`).to.equal(2)
        }
        undo(view)
        expect(view.state.doc.toString()).to.equal(mcLeft)
      } finally {
        cleanup()
      }
    }

    const mcRight =
      '\\begin{tabular}{lcr}\n\\hline\nA & B & C \\\\\n\\hline\nA2 & \\multicolumn{2}{c}{BC} \\\\\n\\hline\n1 & 2 & 3 \\\\\n\\hline\n\\end{tabular}'
    for (const col of [1, 2]) {
      const { view, cleanup } = makeView(mcRight, 0)
      try {
        const { parsed, positions } = parseFirstTable(view)
        removeRowOrColumns(
          view,
          new TableSelection({ row: 0, cell: col }, { row: 2, cell: col }),
          positions,
          parsed.cellSeparators,
          parsed.table
        )
        expect(view.state.doc.toString(), `mcRight col ${col}`).to.include(
          '\\multicolumn{1}{c}{BC}'
        )
        const reparsed = parseFirstTable(view)
        for (const row of reparsed.parsed.table.rows) {
          const width = row.cells.reduce(
            (sum, cell) => sum + (cell.multiColumn?.columnSpan ?? 1),
            0
          )
          expect(width, `mcRight col ${col}`).to.equal(2)
        }
      } finally {
        cleanup()
      }
    }

    const mcFull =
      '\\begin{tabular}{cc}\nA & B \\\\\n\\multicolumn{2}{c}{AB} \\\\\n\\end{tabular}'
    const { view: vFull, cleanup: cFull } = makeView(mcFull, 0)
    try {
      const { parsed, positions } = parseFirstTable(vFull)
      removeRowOrColumns(
        vFull,
        new TableSelection({ row: 0, cell: 0 }, { row: 1, cell: 0 }),
        positions,
        parsed.cellSeparators,
        parsed.table
      )
      expect(vFull.state.doc.toString()).to.include('\\multicolumn{1}{c}{AB}')
      const reparsed = parseFirstTable(vFull)
      expect(reparsed.parsed.table.columns).to.have.length(1)
    } finally {
      cFull()
    }

    // Deleting both columns covered by \multicolumn{2} removes the cell cleanly
    const { view: vBoth, cleanup: cBoth } = makeView(mcLeft, 0)
    try {
      const { parsed, positions } = parseFirstTable(vBoth)
      removeRowOrColumns(
        vBoth,
        new TableSelection({ row: 0, cell: 0 }, { row: 2, cell: 1 }),
        positions,
        parsed.cellSeparators,
        parsed.table
      )
      expect(vBoth.state.doc.toString()).to.not.include('\\multicolumn')
      const reparsed = parseFirstTable(vBoth)
      expect(reparsed.parsed.table.columns).to.have.length(1)
      for (const row of reparsed.parsed.table.rows) {
        expect(row.cells).to.have.length(1)
      }
    } finally {
      cBoth()
    }
  })

  it('toggles and indents lists past 3KB in a document not yet parsed to the cursor', function () {
    const prefix =
      '\\documentclass{article}\n\\begin{document}\n' +
      'line of text here\n'.repeat(250)
    const doc =
      prefix +
      '\\begin{itemize}\n  \\item one\n  \\item two\n\\end{itemize}\n\\end{document}'

    const { view: v1, cleanup: c1 } = makeView(doc, doc.indexOf('one'), false)
    try {
      toggleBulletList(v1)
      expect(v1.state.doc.toString().slice(prefix.length)).to.equal(
        'one\ntwo\n\\end{document}'
      )
      undo(v1)
      expect(v1.state.doc.toString()).to.equal(doc)
    } finally {
      c1()
    }

    const { view: v2, cleanup: c2 } = makeView(doc, doc.indexOf('one'), false)
    try {
      toggleNumberedList(v2)
      expect(v2.state.doc.toString().slice(prefix.length)).to.equal(
        '\\begin{enumerate}\n  \\item one\n  \\item two\n\\end{enumerate}\n\\end{document}'
      )
    } finally {
      c2()
    }

    const { view: v3, cleanup: c3 } = makeView(doc, doc.indexOf('two'), false)
    try {
      expect(indentIncrease(v3)).to.equal(true)
      expect(v3.state.doc.toString().slice(prefix.length)).to.include(
        '  \\begin{itemize}\n    \\item two\n  \\end{itemize}'
      )
      expect(indentDecrease(v3)).to.equal(true)
      expect(v3.state.doc.toString()).to.equal(doc)
    } finally {
      c3()
    }
  })
})
