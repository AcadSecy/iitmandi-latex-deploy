import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { LanguageSupport, ensureSyntaxTree } from '@codemirror/language'
import { getWordsFromLine } from '@/features/source-editor/extensions/spelling/spellchecker'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'

// Each line of the source, with the words the spellchecker should send to
// the dictionary for it. Made-up words start with "zz" so a mistake shows.
const LINES: [string, string[]][] = [
  [String.raw`\documentclass[a4paper,11pt]{article}`, []],
  [String.raw`\usepackage[utf8]{inputenc}`, []],
  [
    String.raw`\section{Introductoin to zzsection}\label{sec:zzlabel}`,
    ['Introductoin', 'to', 'zzsection'],
  ],
  [
    String.raw`As shown by \citet{zzkeyone} and \cite{zzkeytwo, zzkeythree}, the results hold.`,
    ['As', 'shown', 'by', 'and', 'the', 'results', 'hold'],
  ],
  [
    String.raw`See \ref{fig:zzref}, \eqref{eq:zzeq}, \cref{tab:zzcref} and \autoref{sec:zzauto}.`,
    ['See', 'and'],
  ],
  [
    String.raw`Inline $\alpha + zzmath$ and \(zzparen\) and \[zzdisplay\] end`,
    ['Inline', 'and', 'and', 'end'],
  ],
  // text inside math is prose
  [String.raw`$E = mc^2 \text{where zzintext}$`, ['where', 'zzintext']],
  [
    String.raw`\verb|zzverb| and \lstinline{zzlst} and \texttt{zztt a\_b} and \url{https://zzurl.example.org/p}`,
    ['and', 'and', 'and'],
  ],
  // the link text is prose, the address is not
  [
    String.raw`\href{https://zzhref.example.org/x}{link zztext} and https://zzbare.example.org/a?b=c and www.zzwww.example.org.`,
    ['link', 'zztext', 'and', 'and'],
  ],
  [
    String.raw`\emph{zzemph} \textbf{zzbold} and a note\footnote{zzfoot here}.`,
    ['zzemph', 'zzbold', 'and', 'a', 'note', 'zzfoot', 'here'],
  ],
  ['% a comment with zzcomment', []],
  [String.raw`Text before % zzcomment after`, ['Text', 'before']],
  [
    String.raw`\input{chapters/zzinput} \include{zzinclude} \includegraphics[width=\linewidth]{figures/zzfigure.pdf}`,
    [],
  ],
  [String.raw`\bibliography{zzbib}`, []],
  [String.raw`\begin{verbatim}`, []],
  ['zzverbatim text', []],
  [String.raw`\end{verbatim}`, []],
  [String.raw`\begin{lstlisting}[language=Python]`, []],
  ['zzlisting = 1', []],
  [String.raw`\end{lstlisting}`, []],
  [String.raw`\begin{minted}{python}`, []],
  ['zzminted = 2', []],
  [String.raw`\end{minted}`, []],
  [String.raw`\begin{equation}`, []],
  [String.raw`zzequation = 3 \label{eq:zzlabel}`, []],
  [String.raw`\end{equation}`, []],
  [String.raw`\begin{align}`, []],
  ['zzalign &= 4', []],
  [String.raw`\end{align}`, []],
  ['After the code.', ['After', 'the', 'code']],
  // colours
  [String.raw`\definecolor{zzred}{RGB}{255,0,0} \color{zzred}`, []],
  [
    String.raw`\textcolor{zzred}{coloured zztext} \colorbox{zzred}{boxed} \fcolorbox{zzred}{zzblue}{framed}`,
    ['coloured', 'zztext', 'boxed', 'framed'],
  ],
  // lengths and numbers with a unit
  [String.raw`\vspace{2em} \hspace*{1.5cm} \rule{2mm}{10pt}`, []],
  [String.raw`\setcounter{zzdepth}{3} \numberwithin{zzeq}{section}`, []],
  [
    'Keep 1.5cm or 10 pt free, run at 5kHz, but check two zzmm.',
    ['Keep', 'or', 'free', 'run', 'at', 'but', 'check', 'two', 'zzmm'],
  ],
  // settings of packages, with the text in them that is shown to the reader
  [String.raw`\hypersetup{`, []],
  ['  zzlinks=true,', []],
  ['  pdftitle={The zztitle here},', ['The', 'zztitle', 'here']],
  ['  zzcolor=zzred', []],
  ['}', []],
  [String.raw`\lstset{zzstyle=\ttfamily, zzlines} \setlist{zzsep}`, []],
  [String.raw`\emph{\setlist*{zzsep} inner}`, ['inner']],
  [String.raw`\setlist*{zzsep} text zzafter`, ['text', 'zzafter']],
  [String.raw`\setmainfont{Zznoto Serif} \usetikzlibrary{zzarrows}`, []],
  [
    String.raw`\pagestyle{zzfancy} \fancyhead[ZZLE]{The zzhead}`,
    ['The', 'zzhead'],
  ],
  [
    String.raw`\usetheme{Zzmadrid} \setbeamertemplate{zzline}{A zzfoot}`,
    ['A', 'zzfoot'],
  ],
  [
    String.raw`\zzunknown[zzkey=2, title=A zztitle]{some zztext}`,
    ['A', 'zztitle', 'some', 'zztext'],
  ],
  // definitions, keys and formulas
  [String.raw`\newtheorem{zzthm}{Zztheorem}[zzsection]`, ['Zztheorem']],
  [String.raw`\DeclareMathOperator*{\zzargmin}{zzargmin}`, []],
  [
    String.raw`The \gls{zzkey} and \newacronym{zzkey}{ZZK}{long zzname}`,
    ['The', 'and', 'long', 'zzname'],
  ],
  [String.raw`\ce{H2SO4} and \SI{5}{zzunit}`, ['and']],
  [
    String.raw`\newcommand{\zzcmd}[1]{\textcolor{zzred}{inner zztext}}`,
    ['inner', 'zztext'],
  ],
  // options of environments, but not a title or the name of a theorem
  [String.raw`\begin{table}[htb]`, []],
  [String.raw`\caption[A zzshort]{A zzlong}`, ['A', 'zzshort', 'A', 'zzlong']],
  [String.raw`\cmidrule(lr){2-3} text`, ['text']],
  [String.raw`\end{table}`, []],
  [String.raw`\begin{wrapfigure}{r}{0.4\textwidth}`, []],
  [String.raw`\end{wrapfigure}`, []],
  [String.raw`\begin{tcolorbox}[zzback=zzred, title=A zzbox]`, ['A', 'zzbox']],
  [String.raw`\end{tcolorbox}`, []],
  [String.raw`\begin{frame}[zzfragile]{The zzframe}`, ['The', 'zzframe']],
  [String.raw`\end{frame}`, []],
  [String.raw`\begin{theorem}[A zzname]`, ['A', 'zzname']],
  [String.raw`\end{theorem}`, []],
  // prose optional arguments that contain "="
  [
    String.raw`\section[Case x=a is zzbad]{Case x=a is zzlong}`,
    ['Case', 'x', 'a', 'is', 'zzbad', 'Case', 'x', 'a', 'is', 'zzlong'],
  ],
  [
    String.raw`\title[Short x=a zztitle]{Long zztitle}`,
    ['Short', 'x', 'a', 'zztitle', 'Long', 'zztitle'],
  ],
  [String.raw`\cite[see p=q zztypo]{zzkey}`, ['see', 'p', 'q', 'zztypo']],
  [
    String.raw`\begin{table}[htb]\caption[Effect of p=q on zzgrowth]{Long zzcap}\end{table}`,
    ['Effect', 'of', 'p', 'q', 'on', 'zzgrowth', 'Long', 'zzcap'],
  ],
  [
    String.raw`\begin{theorem}[Case n=k in zzproof]`,
    ['Case', 'n', 'k', 'in', 'zzproof'],
  ],
  [String.raw`\end{theorem}`, []],
  [String.raw`\begin{description}`, []],
  [
    String.raw`\item[Case n=k zzitem] zzbody`,
    ['Case', 'n', 'k', 'zzitem', 'zzbody'],
  ],
  [String.raw`\end{description}`, []],
  // multicolumn alignment arguments and newtcbtheorem options/prefix
  [
    String.raw`\begin{tabular}{ll}\multicolumn{2}{zzcol}{zzmulti text}\end{tabular}`,
    ['zzmulti', 'text'],
  ],
  [
    String.raw`\newtcbtheorem{zzid}{Zzdisplay}{colback=zzred, title=Zzopt}{zzpref}`,
    ['Zzdisplay', 'Zzopt'],
  ],
  // formatting commands inside unbraced key=value prose options
  [
    String.raw`\tcbset{title=A \emph{zzemph} zzrest, zzkey=zzval, subtitle=zzsub}`,
    ['A', 'zzemph', 'zzrest', 'zzsub'],
  ],
  [
    String.raw`\tcbset{title=A \textcolor{zzred}{zzincolor} zzend, zzkey=zzval}`,
    ['A', 'zzincolor', 'zzend'],
  ],
  [
    String.raw`\tcbset{title=A \textbf{zzbold}, zzkey=\emph{zzskip}}`,
    ['A', 'zzbold'],
  ],
  // fixed argument counts so a following braced group is still checked
  [
    String.raw`\hspace{1cm}{zzgroup} \hspace*{1cm}{zzstar} \color{zzred}{zzcol} \selectlanguage{zzlang}{zztext}`,
    ['zzgroup', 'zzstar', 'zzcol', 'zztext'],
  ],
  [
    String.raw`\addbibresource[label=zzlbl]{zzrefs.bib} \bibentry{zzkey} \acused{zzacr} \glsunset{zzgls} \glsreset{zzgls}`,
    [],
  ],
  [
    String.raw`\cpageref{fig:zzone} \Cpageref{fig:zztwo} \crefrange{fig:zzone}{fig:zztwo} \crefrange*{fig:zzone}{fig:zztwo} \Crefrange{fig:zzone}{fig:zztwo} \cpagerefrange{fig:zzone}{fig:zztwo} \Cpagerefrange{fig:zzone}{fig:zztwo}`,
    [],
  ],
  [String.raw`\mintinline[fontsize=\small]{python}{zzcode} after`, ['after']],
  [String.raw`\begin{minipage}{0.5\textwidth}{zzgroup}`, ['zzgroup']],
  [String.raw`\end{minipage}`, []],
  [String.raw`\begin{otherlanguage}{zzlang}{zzgroup}`, ['zzgroup']],
  [String.raw`\end{otherlanguage}`, []],
]

const SEGMENTERS = [
  ['the word pattern', undefined],
  ['Intl.Segmenter', new Intl.Segmenter('en-US', { granularity: 'word' })],
] as const

const createView = (doc: string) => {
  const state = EditorState.create({
    doc,
    extensions: [new LanguageSupport(LaTeXLanguage)],
  })
  // parse all of it, as the editor does before a check
  ensureSyntaxTree(state, state.doc.length, 10_000)
  return new EditorView({ state: state.update({}).state })
}

describe('Spellchecker words in LaTeX source', function () {
  for (const [name, segmenter] of SEGMENTERS) {
    describe(`with ${name}`, function () {
      let view: EditorView

      before(function () {
        view = createView(LINES.map(([line]) => line).join('\n'))
      })

      after(function () {
        view.destroy()
      })

      LINES.forEach(([source, expected], index) => {
        it(`checks ${JSON.stringify(expected)} in ${source}`, function () {
          const line = view.state.doc.line(index + 1)
          const words = Array.from(
            getWordsFromLine(view, line, 'en_US', segmenter)
          )
          expect(words.map(word => word.text)).to.deep.equal(expected)
          for (const word of words) {
            // the offsets are where the word is, for the underline
            expect(view.state.doc.sliceString(word.from, word.to)).to.equal(
              word.text
            )
            expect(word.lineNumber).to.equal(index + 1)
            expect(word.lang).to.equal('en_US')
          }
        })
      })

      it('keeps the words between links on a long pasted line', function () {
        const parts: string[] = []
        for (let i = 0; i < 1000; i++) {
          parts.push(
            `zzword${'abcdefghij'[i % 10]}`,
            i % 2
              ? `https://zzhost${i}.example.org/records/${i}?page=2`
              : `\\url{https://zzhost${i}.example.org/${i}}`
          )
        }
        const longView = createView(parts.join(' '))
        try {
          const start = performance.now()
          const words = Array.from(
            getWordsFromLine(
              longView,
              longView.state.doc.line(1),
              'en_US',
              segmenter
            ),
            word => word.text
          )
          const elapsed = performance.now() - start
          expect(words).to.have.length(1000)
          expect(words.every(word => /^zzword[a-j]$/.test(word))).to.be.true
          // a few milliseconds on a laptop; the bound only catches a blow-up
          expect(elapsed).to.be.below(1000)
        } finally {
          longView.destroy()
        }
      })

      it('skips many lengths quickly on a long line', function () {
        const parts: string[] = []
        for (let i = 0; i < 4000; i++) {
          parts.push(`1.${i % 10}cm`, `zzword${'abcdefghij'[i % 10]}`)
        }
        const longView = createView(parts.join(' '))
        try {
          const start = performance.now()
          const words = Array.from(
            getWordsFromLine(
              longView,
              longView.state.doc.line(1),
              'en_US',
              segmenter
            ),
            word => word.text
          )
          const elapsed = performance.now() - start
          expect(words).to.have.length(4000)
          expect(elapsed).to.be.below(1000)
        } finally {
          longView.destroy()
        }
      })
    })
  }

  it('handles an unclosed BeginEnv brace without losing the environment name', function () {
    const view = createView('\\begin{table\n\\caption{zzcap}\nzztext')
    try {
      const words = Array.from({ length: view.state.doc.lines }, (_, i) =>
        Array.from(
          getWordsFromLine(view, view.state.doc.line(i + 1), 'en_US'),
          word => word.text
        )
      )
      expect(words).to.deep.equal([[], ['zzcap'], ['zztext']])
    } finally {
      view.destroy()
    }
  })

  it('checks Hindi prose and skips lengths and colours with Intl.Segmenter', function () {
    const hiSegmenter = new Intl.Segmenter('hi-IN', { granularity: 'word' })
    const doc =
      'यह एक गलतशब्द है और 1.5cm या \\textcolor{लाल}{हिंदी गलतशब्द} और \\hypersetup{pdftitle={शीर्षक गलतशब्द}, zzkey=गलत}'
    const view = createView(doc)
    try {
      const words = Array.from(
        getWordsFromLine(view, view.state.doc.line(1), 'hi_IN', hiSegmenter)
      )
      expect(words.map(word => word.text)).to.deep.equal([
        'यह',
        'एक',
        'गलतशब्द',
        'है',
        'और',
        'या',
        'हिंदी',
        'गलतशब्द',
        'और',
        'शीर्षक',
        'गलतशब्द',
      ])
      for (const word of words) {
        expect(view.state.doc.sliceString(word.from, word.to)).to.equal(
          word.text
        )
      }
    } finally {
      view.destroy()
    }
  })

  it('keeps Hindi, Arabic and Urdu words whole with the word pattern', function () {
    const doc =
      "हिंदी क्\u200dष's क\u093cानून क\ua8e0ख a \u093e ''\u093e'' كِتَابُ الطَّالِبِ بے\u200cشک کتاب\u200cخانه"
    const view = createView(doc)
    try {
      const words = Array.from(
        getWordsFromLine(view, view.state.doc.line(1), 'hi_IN')
      )
      expect(words.map(word => word.text)).to.deep.equal([
        'हिंदी',
        "क्\u200dष's",
        'क\u093cानून',
        'क\ua8e0ख',
        'a',
        'كِتَابُ',
        'الطَّالِبِ',
        'بے\u200cشک',
        'کتاب\u200cخانه',
      ])
      for (const word of words) {
        expect(view.state.doc.sliceString(word.from, word.to)).to.equal(
          word.text
        )
      }
    } finally {
      view.destroy()
    }
  })
})
