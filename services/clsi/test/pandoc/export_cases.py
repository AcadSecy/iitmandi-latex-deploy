"""Checks the Word, web page and Markdown downloads against the real converter.

Run inside the compile image, which has pandoc and TeX Live (CI does, before
anything is published):

    python3 export_cases.py [name of one case]

Each case is a small LaTeX project. Its Word file is read back with pandoc, and
must have the first pattern and not the second. A few are also read back from
the web page and the Markdown file.
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor

PANDOC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../pandoc')
READER = os.path.join(PANDOC_DIR, 'export.lua')
PREAMBLE = (
    r'\usepackage{amsmath,amssymb,graphicx,booktabs,tikz,hyperref,siunitx,listings,'
    r'enumitem,multirow,xcolor,subcaption,cleveref,url}'
)
REFERENCES = r"""
@book{knuth, author={Knuth, Donald E.}, title={The {TeX}book}, publisher={Addison-Wesley}, year={1984}}
@book{lamport, author={Lamport, Leslie}, title={LaTeX}, publisher={Addison-Wesley}, year={1994}}
"""
CASES = []


def case(name, body, want, unwanted=None, pre='', cls='article', code=0, xml=None):
    CASES.append((name, body, want, unwanted, pre, cls, code, xml))


case('title, author and date', r'\title{My T}\author{A \and B}\date{1 May}\maketitle Hi', r'Hi')
case(
    'sections are numbered',
    r'\section{A}\subsection{B}\subsubsection{C}\section{D}',
    r'# 1 A[\s\S]*## 1\.1 B[\s\S]*### 1\.1\.1 C[\s\S]*# 2 D',
)
case('a section without a number', r'\section*{A}\section{B}', r'# A\n[\s\S]*# 1 B')
case('chapters of a report', r'\chapter{A}\section{S}\chapter{B}', r'# 1 A[\s\S]*## 1\.1 S[\s\S]*# 2 B', cls='report')
case(
    'appendix letters',
    r'\chapter{A}\appendix\chapter{X}\label{x}\section{Y}\label{y}See \ref{x} and \ref{y}.',
    r'# A X[\s\S]*## A\.1 Y[\s\S]*\[A\]\(#x\) and\s+\[A\.1\]',
    cls='report',
)
case(
    'appendix of an article',
    r'\section{A}\appendix\section{X}\label{x}\subsection{Z}See \ref{x}.',
    r'# A X[\s\S]*## A\.1 Z[\s\S]*\[A\]',
)
case(
    'equation with its number',
    r'\begin{equation}a=b\end{equation}\begin{equation}c\end{equation}',
    r'a = b\\quad\\quad\(1\)[\s\S]*c\\quad\\quad\(2\)',
)
case(
    'label at the end of an equation',
    r'\begin{equation} a=b \label{e}\end{equation} See \eqref{e}.',
    r'\[\(1\)\]\(#e\)',
    'label',
    xml=r'w:name="e"',
)
case('equation without a number', r'\begin{equation*}a=b\end{equation*}\[c\]', r'a = b\$\$', 'quad')
case(
    'align, one number for each row',
    r'\begin{align}a&=b\label{a}\\c&=d\label{b}\end{align}\ref{a} \ref{b}',
    r'\(1\)[\s\S]*\(2\)[\s\S]*\[1\]\(#a\)\s\[2\]\(#b\)',
)
case('align with nonumber', r'\begin{align}a&=b\nonumber\\c&=d\label{b}\end{align}\eqref{b}', r'\[\(1\)\]', 'nonumber')
case('align with negative row spacing', r'\begin{align}a&=b\\[-2pt]\end{align}', r'\(1\)', r'\(2\)')
case(
    'align with split inside equation',
    r'\begin{equation}\begin{split}a&=b\\&=c\end{split}\label{s}\end{equation}\eqref{s}',
    r'\[\(1\)\]',
    r'\(2\)',
)
case(
    'the entries of a matrix are where Word looks for them',
    r'\begin{equation}A=\begin{bmatrix}1&x\\2&y\end{bmatrix}\end{equation}',
    r'bmatrix[\s\S]*1 & x[\s\S]*2 & y',
    xml=r'<m:mcPr><m:count [^>]*/><m:mcJc [^>]*/></m:mcPr>',
)
case(
    'a matrix row starts with the letters rm',
    r'$\begin{bmatrix}a&b\\rm&d\end{bmatrix}$',
    r'bmatrix[\s\S]*a & b[\s\S]*r\s*m & d',
    xml=r'<m:mr>',
)
case(
    'old font before a subscript with an ampersand',
    r'$\rm R_{\text{R\&D}}+S$',
    r'R[\s\S]*D[\s\S]*S',
    r'\\rm\b',
    xml=r'<m:sSub>',
)
case(
    'old font before a pair of math delimiters',
    r'$\rm \left(x+1\right)+y$',
    r'x[\s\S]*\+[\s\S]*1[\s\S]*\+[\s\S]*y',
    xml=r'<m:d>',
)
case(
    'old font before a matrix with its own font change',
    r'$\rm A=\begin{bmatrix}a&\bf b\\c&d\end{bmatrix}$',
    r'bmatrix[\s\S]*a\}*\s*&[^&]*b[\s\S]*c\}*\s*&[^&]*d',
    r'\\(rm|bf)\b',
    xml=r'<m:mr>[\s\S]*<m:mr>',
)
case(
    'the old font commands in formulas',
    r'$R^2=1-\sum_i(y_i-\overline y_{\rm test})^2$ and $x_{\bf k}{\cal L}$ and $\rm{}12 a$ and $\text{\bf t}$'
    r'\begin{align}{\it a}&=\rm b\\c&=d\end{align}',
    r'test[\s\S]*mathbf\{k\}[\s\S]*L[\s\S]*12',
    r'\\(rm|bf|it|cal)\b',
    xml=r'<m:t>t</m:t>.*<m:t>e</m:t>|<m:t>test</m:t>',
)
case(
    'matrix inside align',
    r'\begin{align}A&=\begin{pmatrix}1&2\\3&4\end{pmatrix}\\b&=c\label{q}\end{align}\eqref{q}',
    r'\[\(2\)\]',
    r'\(3\)',
)
case(
    'cases',
    r'\begin{equation}f=\begin{cases}1&x>0\\0&x\le0\end{cases}\end{equation}',
    r'cases|\\left\\\{|begin\{matrix',
    r'\(2\)',
)
case(
    'gather and multline',
    r'\begin{gather}a\\b\end{gather}\begin{multline}c\\d\label{m}\end{multline}\eqref{m}',
    r'\[\(3\)\]',
)
case('a tag of my own', r'\begin{equation}a\tag{*}\label{t}\end{equation}\eqref{t}', r'\[\(\\\*\)\]')
case('subequations', r'\begin{subequations}\begin{align}a&=b\\c&=d\end{align}\end{subequations}Hi', r'Hi')
case('eqnarray', r'\begin{eqnarray}a&=&b\label{q}\end{eqnarray}\ref{q}', r'\[1\]\(#q\)')
case(
    'equations by section',
    r'\section{A}\begin{equation}a\end{equation}\section{B}\begin{equation}b\label{b}\end{equation}\eqref{b}',
    r'\[\(2\.1\)\]',
    pre=r'\numberwithin{equation}{section}',
)
case(
    'equations of a report',
    r'\chapter{A}\chapter{B}\begin{equation}b\label{b}\end{equation}\eqref{b}',
    r'\[\(2\.1\)\]',
    cls='report',
)
case(
    'inline maths with many commands',
    r'$\frac{\partial f}{\partial x}$ $\sum_{i=1}^n x_i$ $\mathbf{v}\cdot\vec{w}$ $\mathcal{L}$',
    r'\\frac\{\\partial f\}',
)
case(
    'my own maths command',
    r'$\R^n$ and $\norm{x}$',
    r'\\mathbb\{R\}',
    pre=r'\newcommand{\R}{\mathbb{R}}\newcommand{\norm}[1]{\lVert#1\rVert}',
)
case('DeclareMathOperator', r'$\argmax_x f$', r'arg', pre=r'\DeclareMathOperator*{\argmax}{arg\,max}')
case(
    'figure with a number',
    r'\begin{figure}\centering\includegraphics[width=\textwidth]{logo}\caption{Cap}\label{f}\end{figure}See Figure~\ref{f}.',
    r'!\[Figure 1: Cap\][\s\S]*\[1\]\(#f\)',
)
case('a PDF figure becomes a picture', r'\includegraphics{plot.pdf}', r'\.png', r'\.pdf')
case('width in percent of the text', r'\includegraphics[width=0.5\textwidth]{logo}', r'width="3')
case('width in cm', r'\includegraphics[width=5cm]{logo}', r'width="1\.9')
case(
    'two figures side by side',
    r'\begin{figure}\begin{subfigure}{0.4\textwidth}\includegraphics{logo}\caption{L}\label{l}\end{subfigure}\begin{subfigure}{0.4\textwidth}\includegraphics{logo}\caption{R}\end{subfigure}\caption{Both}\label{b}\end{figure}\ref{b}',
    r'Figure 1: Both[\s\S]*\[1\]',
    'Figure 2',
)
case(
    'subfigure letters',
    r'\begin{figure}\begin{subfigure}{0.4\textwidth}\includegraphics{logo}\caption{L}\label{l}\end{subfigure}\begin{subfigure}{0.4\textwidth}\includegraphics{logo}\caption{R}\end{subfigure}\caption{Both}\label{b}\end{figure}\ref{l}',
    r'\\\(a\\\) L[\s\S]*\\\(b\\\) R[\s\S]*1a',
)
case(
    'figure star over two columns',
    r'\begin{figure*}\includegraphics{logo}\caption{Wide}\end{figure*}',
    r'Figure 1: Wide',
)
case('TikZ drawing', r'\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}', r'\.png')
case(
    'TikZ with a library and a style',
    r'\begin{tikzpicture}[b/.style={draw}]\node[b] (a) {A}; \node[b,right=of a] (c) {B}; \draw[-Stealth] (a)--(c);\end{tikzpicture}',
    r'\.png',
    pre=r'\usetikzlibrary{positioning,arrows.meta}',
)
case(
    'pgfplots',
    r'\begin{tikzpicture}\begin{axis}\addplot{x^2};\end{axis}\end{tikzpicture}',
    r'\.png',
    pre=r'\usepackage{pgfplots}\pgfplotsset{compat=1.18}',
)
case(
    'circuitikz',
    r'\begin{circuitikz}\draw (0,0) to[R] (2,0);\end{circuitikz}',
    r'\.png',
    pre=r'\usepackage{circuitikz}',
)
case(
    'two drawings, one with a mistake',
    r'\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture} and \begin{tikzpicture}\nosuchcommand\draw (0,0)--(1,1);\end{tikzpicture}',
    r'\.png[\s\S]*and',
)
case(
    'TikZ code shown in a listing',
    r'\begin{verbatim}' + '\n' + r'\begin{tikzpicture}\end{tikzpicture}' + '\n' + r'\end{verbatim}',
    r'begin\{tikzpicture\}',
    r'\.png',
)
case(
    'table with rules',
    r'\begin{table}\caption{T}\label{t}\begin{tabular}{lr}\toprule a&b\\\midrule 1&2\\\bottomrule\end{tabular}\end{table}Table \ref{t}',
    r'Table 1: T[\s\S]*\[1\]',
)
case(
    'table with lines and a merged cell',
    r'\begin{tabular}{|c|c|}\hline \multicolumn{2}{|c|}{Both}\\\hline 1&2\\\hline\end{tabular}',
    r'Both',
)
case('multirow', r'\begin{tabular}{ll}\multirow{2}{*}{M}&1\\&2\end{tabular}', r'M')
case(
    'numbers in columns that are centred',
    r'\begin{tabular}{|>{\centering\arraybackslash}p{3cm}|>{\raggedleft\arraybackslash}m{3cm}|}\hline '
    r'15\textsuperscript{th} May&39\\\hline 16 June&40\\\hline\end{tabular}',
    r'15\^th\^[\s\S]*39[\s\S]*16[\s\S]*40',
    pre=r'\usepackage{array}',
)
case(
    'joined cells in columns that are centred',
    r'\begin{tabular}{>{\centering\arraybackslash}p{3cm}l}\multirow{2}{=}{Both terms}&1\\&2\\'
    r'\multicolumn{2}{>{\centering\arraybackslash}p{5cm}}{17 credits}\\\centering \multirow{2}{*}{Last}&3\\&4\end{tabular}',
    r'Both[\s\S]*17[\s\S]*Last',
    pre=r'\usepackage{array}',
)
case(
    'short lines in a table',
    r'\begin{tabular}{lcc}\toprule &\multicolumn{2}{c}{Error}\\\cmidrule(lr){2-3}&Train&Test\\\cmidrule[1pt](l){1-1}A&5&6\\\bottomrule\end{tabular}',
    r'Error[\s\S]*Train[\s\S]*Test[\s\S]*A[\s\S]*5',
    '2-3|1-1',
)
case(
    'short lines in a ruled table',
    r'\begin{tabular}{|c|c|}\hline 39&both\\ \cline{1-1} 40&\\ \cline{1-1}\cline{2-2}41&x\\ \hline\end{tabular}',
    r'39[\s\S]*40[\s\S]*41',
    '1-1|2-2',
)
case(
    'numbers after commands without an argument',
    r'\noindent 15 people. \bigskip 16 rooms. \newpage 17 beds.\pagebreak[3] 18 chairs. {\centering 19 desks\par}'
    r'\quad 20 lamps, \noindent -5 degrees, \noindent 2026.',
    r'15[\s\S]*16[\s\S]*17[\s\S]*18[\s\S]*19[\s\S]*20[\s\S]*-5[\s\S]*2026',
)
case('a number that belongs to its command', r'\parindent 15pt\vspace{16pt}\kern 17pt The end $\frac 12 \quad 34$', r'The end \$\\frac\{1\}\{2\}', '15|16|17')
case(
    'lines of a table in a PDF that is made a Word file',
    r'\begin{tabular}{|p{0.3\linewidth}|p{0.3\linewidth}|}\hline\ruledtable{lc}{}15 May&One\\\hline 16 May&Two\\\hline\end{tabular}',
    r'15 May +One[\s\S]*16 May +Two',
    'uledtable|RULED',
    xml=r'<w:tblBorders>[\s\S]*w:insideV[\s\S]*15 May[\s\S]*w:jc w:val="center"[\s\S]*One',
)
case(
    'siunitx columns',
    r'\begin{tabular}{l S[table-format=1.2] S}a&1.25&3\\b&2.50&4\end{tabular}',
    r'1\.25\s+3',
    r'table-format',
)
case('tabularx', r'\begin{tabularx}{\textwidth}{lX}a&long\\\end{tabularx}', r'long', pre=r'\usepackage{tabularx}')
case(
    'longtable',
    r'\begin{longtable}{ll}\caption{L}\\a&b\\\endhead c&d\end{longtable}',
    r'Table 1: L',
    pre=r'\usepackage{longtable}',
)
case('units and numbers', r'\SI{5}{\kilo\ohm} \qty{3}{\metre\per\second} \num{1e5}', r'5\s*(kΩ|k)')
case(
    'lists of three kinds',
    r'\begin{itemize}\item a\end{itemize}\begin{enumerate}\item b\item c\end{enumerate}\begin{description}\item[K] v\end{description}',
    r'- a[\s\S]*1\.\s+b[\s\S]*2\.\s+c[\s\S]*K',
)
case('list with letters', r'\begin{enumerate}[label=(\alph*)]\item b\item c\end{enumerate}', r'b\n\n[\s\S]*c')
case('nested list', r'\begin{itemize}\item a\begin{itemize}\item b\end{itemize}\end{itemize}', r'- a\n\n\s+- b')
case('footnote', r'Word\footnote{Note here.}', r'\[\^1\][\s\S]*Note here')
case(
    'bold, italic, code, small caps',
    r'\textbf{b} \emph{i} \texttt{c} \textsc{s} \underline{u} \textsuperscript{2}',
    r'\*\*b\*\* \*i\* `c`',
)
case('colours', r'\textcolor{red}{red} text', r'red text')
case('links', r'\href{https://iitmandi.ac.in}{site} \url{https://a.b/c_d}', r'\[site\]\(https://iitmandi\.ac\.in\)')
case('quotes, dashes and accents', r"``q'' -- --- \'e \~n \c{c} \ss{} \o{}", r'é ñ ç ß ø')
case('special signs', r'\& \% \$ \# \_ \{ \} \textbackslash{} \textdegree{}', r'& % \\\$ \\# \\_')
case(
    'Hindi',
    r'हिन्दी में \textbf{लेख}',
    r'हिन्दी में \*\*लेख\*\*',
    pre=r'\usepackage{fontspec}\newfontfamily\x{Noto Sans Devanagari}',
)
case('code listing', r'\begin{lstlisting}[language=Python]' + '\nx = 1 % 2\n' + r'\end{lstlisting}', r'x = 1 % 2')
case('verb with a per cent sign', r'\verb|a % b| after', r'`a % b` after')
case('verb star with star delimiter', r'\verb**a % b* after', r'`a.%.b` after')
case('comments are left out', "a% secret\nb\n% secret\nc", r'ab c|ab\nc', 'secret')
case('per cent sign in text', r'5\% of it % secret' + '\n', r'5% of it', 'secret')
case('a comment environment', r'\begin{comment}secret\end{comment}seen', r'seen', 'secret', pre=r'\usepackage{comment}')
case(
    'theorem and proof',
    r'\begin{theorem}\label{t}T.\end{theorem}\begin{proof}P.\end{proof}See \ref{t}.',
    r'Theorem 1[\s\S]*Proof[\s\S]*\[1\]',
    pre=r'\usepackage{amsthm}\newtheorem{theorem}{Theorem}',
)
case(
    'autoref and cref',
    r'\section{S}\label{s}\begin{figure}\includegraphics{logo}\caption{C}\label{f}\end{figure}\autoref{f}, \cref{s}, \autoref{s}',
    r'\[Figure.1\][\s\S]*\[Section.1\][\s\S]*\[Section.1\]',
)
case(
    'Cref capitalised',
    r'\section{S}\label{s}\begin{figure}\includegraphics{logo}\caption{C}\label{f}\end{figure}\Cref{f}, \Cref{s}',
    r'\[Figure.1\][\s\S]*\[Section.1\]',
)
case('a reference that does not exist', r'See \ref{nothing} end', r'See[\s\S]*end')
case(
    'references typed by hand',
    r'As in \cite{a} and \cite{b,a}.\begin{thebibliography}{9}\bibitem{a}Alpha\bibitem{b}Beta\end{thebibliography}',
    r'\\\[1\\\] and \\\[2, 1\\\][\s\S]*# References[\s\S]*1\.\s+Alpha[\s\S]*2\.\s+Beta',
    r'\*\*a',
)
case(
    'hand-typed citation with page',
    r'As in \cite[p.~5]{a}.\begin{thebibliography}{9}\bibitem{a}Alpha\end{thebibliography}',
    r'\\\[1, p\.(?:\\ |\s)5\\\]',
)
case(
    'references by number',
    r'\cite{knuth}\bibliographystyle{unsrt}\bibliography{refs}',
    r'\\\[1\\\][\s\S]*# References[\s\S]*TeXbook',
    'Lamport',
)
case(
    'references by author and year',
    r'\cite{knuth}\bibliographystyle{apalike}\bibliography{refs}',
    r'Knuth 1984',
    r'\\\[1',
)
case(
    'biblatex, order of citation',
    r'\cite{lamport}\cite{knuth}\printbibliography',
    r'\\\[1\\\]\\\[2\\\][\s\S]*\\\[1\\\] Leslie Lamport',
    pre=r'\usepackage[sorting=none]{biblatex}\addbibresource{refs.bib}',
)
case(
    'biblatex in APA style',
    r'\parencite{lamport}\printbibliography',
    r'\(Lamport 1994\)',
    pre=r'\usepackage[style=apa]{biblatex}\addbibresource{refs.bib}',
)
case(
    'title of the reference list',
    r'\cite{lamport}\printbibliography[title={Works Cited}]After',
    r'# Works Cited[\s\S]*Lamport[\s\S]*After',
    pre=r'\usepackage{biblatex}\addbibresource{refs.bib}',
)
case(
    'a missing .bib file', r'\cite{x} text\bibliographystyle{plain}\bibliography{none}', r'text[\s\S]*could not be read'
)
case(
    'IEEEtran paper',
    r'\title{T}\author{\IEEEauthorblockN{A}\IEEEauthorblockA{B}}\maketitle\begin{abstract}Abs\end{abstract}\begin{IEEEkeywords}k\end{IEEEkeywords}\section{I}\cite{knuth}\bibliographystyle{IEEEtran}\bibliography{refs}',
    r'Abs[\s\S]*# 1 I[\s\S]*\\\[1\\\]',
    cls='IEEEtran',
)
case('letter class', r'\begin{letter}{To}\opening{Dear}Body\closing{Yours}\end{letter}', r'Body', cls='letter')
case('beamer slides', r'\begin{frame}{T}\begin{itemize}\item<1-> a\end{itemize}\end{frame}', r'- a', cls='beamer')
case('KOMA report', r'\chapter{A}\section{B}', r'# 1 A', cls='scrreprt')
case('two columns, multicols', r'\begin{multicols}{2}a b\end{multicols}', r'a b', pre=r'\usepackage{multicol}')
case('minipage', r'\begin{minipage}{0.4\textwidth}In\end{minipage}', r'In')
case('box and frame', r'\fbox{In} \framebox{B} \parbox{3cm}{C}', r'In[\s\S]*B[\s\S]*C')
case('tcolorbox', r'\begin{tcolorbox}[title=T]In\end{tcolorbox}', r'In', pre=r'\usepackage{tcolorbox}')
case(
    'algorithm',
    r'\begin{algorithm}\caption{A}\begin{algorithmic}\State $x$\end{algorithmic}\end{algorithm}after',
    r'after',
    pre=r'\usepackage{algorithm,algpseudocode}',
)
case('todo notes', r'Text\todo{later}.', r'Text', pre=r'\usepackage{todonotes}')
case(
    'changes by newcommand with text',
    r'\myname{} is \role{x}',
    r'IIT is \*x\*',
    pre=r'\newcommand{\myname}{IIT}\newcommand{\role}[1]{\emph{#1}}',
)
case('an unknown command', r'Before \nosuch{arg} after', r'Before[\s\S]*after')
case('an open brace that is never closed', r'Text {\bf open', r'could not be read \(line 1, column \d+\)', code=64)
case('chemistry', r'\ce{H2O} and text', r'and text', pre=r'\usepackage{mhchem}')
case('centred text and a line', r'\begin{center}Mid\end{center}\hrule', r'Mid')
case('page breaks and spaces', r'a\newpage b\vspace{1cm}\hspace{2em}\noindent c\clearpage', r'a[\s\S]*b[\s\S]*c')
case('quote', r'\begin{quote}Q\end{quote}', r'> Q')
case('table of contents and lists', r'\tableofcontents\listoffigures\listoftables Text', r'Text')
case('conditional text', r'\iffalse hidden\fi shown', r'shown', 'hidden')
case('acronyms', r'\gls{x} text', r'text', pre=r'\usepackage{glossaries}\newacronym{x}{IIT}{Institute}')
TABLE = r'\begin{tabular}{ll}q&w\end{tabular}'
case('table in resizebox', r'\resizebox{\textwidth}{!}{' + TABLE + '}', r'q\s+w')
case('table in scalebox', r'\scalebox{0.8}{' + TABLE + '}', r'q\s+w')
case(
    'table in adjustbox',
    r'\begin{adjustbox}{width=\textwidth}' + TABLE + r'\end{adjustbox}',
    r'q\s+w',
    r'width=',
    pre=r'\usepackage{adjustbox}',
)
case('drawing in resizebox', r'\resizebox{5cm}{!}{\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}}', r'\.png')
case(
    'raisebox, makebox, mbox, centerline',
    r'\raisebox{2pt}{Ra} \makebox[2cm][c]{Mk} \mbox{Mb} \centerline{Ce}',
    r'Ra[\s\S]*Mk[\s\S]*Mb[\s\S]*Ce',
)
case('rotatebox', r'\rotatebox{90}{Ro} end', r'Ro')
case(
    'sideways table and landscape',
    r'\begin{landscape}La\end{landscape}\begin{sidewaystable}' + TABLE + r'\caption{Si}\end{sidewaystable}',
    r'La[\s\S]*Table 1: Si',
    pre=r'\usepackage{pdflscape,rotating}',
)
case(
    'wrapped figure',
    r'\begin{wrapfigure}{r}{3cm}\includegraphics{logo}\caption{W}\label{w}\end{wrapfigure}See \ref{w}',
    r'Figure 1: W',
    pre=r'\usepackage{wrapfig}',
)
case(
    'captionof',
    r'\begin{center}\includegraphics{logo}\captionof{figure}{Cof}\end{center}',
    r'Cof',
    pre=r'\usepackage{caption}',
)
case(
    'short and long caption',
    r'\begin{figure}\includegraphics{logo}\caption[Short]{Long one}\end{figure}',
    r'Figure 1: Long one',
)
case(
    'figure without a caption is not counted',
    r'\begin{figure}\includegraphics{logo}\end{figure}\begin{figure}\includegraphics{logo}\caption{C}\end{figure}',
    r'Figure 1: C',
)
case(
    'caption with maths',
    r'\begin{figure}\includegraphics{logo}\caption{Of $x^2$ and \textbf{b}}\end{figure}',
    r'Figure 1: Of',
)
case(
    'subfigure of the older package',
    r'\begin{figure}\subfigure[One]{\includegraphics{logo}}\caption{C}\end{figure}',
    r'Figure 1: C',
    pre=r'\usepackage{subfigure}',
)
case(
    'subfloat',
    r'\begin{figure}\subfloat[One]{\includegraphics{logo}}\caption{C}\end{figure}',
    r'Figure 1: C',
    pre=r'\usepackage{subfig}',
)
case(
    'table note and threeparttable',
    r'\begin{table}\begin{threeparttable}\caption{C}'
    + TABLE
    + r'\begin{tablenotes}\item Nt\end{tablenotes}\end{threeparttable}\end{table}',
    r'q\s+w',
    pre=r'\usepackage{threeparttable}',
)
case('table in a figure float', r'\begin{figure}' + TABLE + r'\caption{C}\end{figure}', r'q\s+w')
case(
    'table with colours',
    r'\begin{tabular}{ll}\rowcolor{gray}q&w\\\cellcolor{red}e&r\end{tabular}',
    r'q\s+w',
    pre=r'\usepackage{colortbl}',
)
case(
    'table with my own column',
    r'\begin{tabular}{P{2cm}p{3cm}}q&w\end{tabular}',
    r'q\s+w',
    pre=r'\usepackage{array}\newcolumntype{P}[1]{>{\centering\arraybackslash}p{#1}}',
)
case(
    'table cell with line breaks',
    r'\begin{tabular}{ll}\makecell{q\\e}&w\end{tabular}',
    r'q[\s\S]*e',
    pre=r'\usepackage{makecell}',
)
case('footnote mark and text', r'A\footnotemark{} b\footnotetext{Ftx}', r'Ftx')
case('margin note', r'Tx\marginpar{Mg} end', r'Tx[\s\S]*end')
case(
    'soul and ulem',
    r'\hl{Hl} \sout{So} \uline{Ul} \st{St}',
    r'Hl[\s\S]*So[\s\S]*Ul[\s\S]*St',
    pre=r'\usepackage{soul,ulem}',
)
case('dropcap', r'\lettrine{O}{nce} upon', r'O', pre=r'\usepackage{lettrine}')
case('date of today', r'On \today{} end', r'end')
case('foreach and def', r'\def\x{Dx}\x{} end', r'Dx end')
case('ifthenelse', r'\newif\ifdraft\draftfalse\ifdraft Dr\else Fi\fi', r'Fi', 'Dr')
case(
    'minted code',
    r'\begin{minted}{python}' + '\ny = 2 % keep\n' + r'\end{minted}',
    r'y = 2 % keep',
    pre=r'\usepackage{minted}',
)
case('inline code with lstinline', r'\lstinline!z % q! after', r'z % q[\s\S]*after')
case('inline code with options', r'\lstinline[language=Python]=z % q= after', r'z % q[\s\S]*after')
VERB_TRAP = r'\cline{1-1} \cmidrule(lr){2-3} \multicolumn{2}{c}{x} \noindent 15 \ruledtable{lc}{}'
VERB_TRAP_WANT = r'cline\{1-1\}[\s\S]*cmidrule\(lr\)\{2-3\}[\s\S]*multicolumn\{2\}\{c\}\{x\}[\s\S]*noindent 15[\s\S]*ruledtable\{lc\}\{\}'
case(
    'inline code with braces in lstinline',
    r'\lstinline{' + VERB_TRAP + r'} after',
    VERB_TRAP_WANT + r'[\s\S]*after',
    r'RULED|noindent\{\}',
)
case(
    'inline code with braces and bang in lstinline',
    r'\lstinline{! ' + VERB_TRAP + r'} after',
    r'! \\+' + VERB_TRAP_WANT + r'[\s\S]*after',
    r'RULED|noindent\{\}',
)
case(
    'inline code with options and braces in lstinline',
    r'\lstinline[language=TeX]{' + VERB_TRAP + r'} after',
    VERB_TRAP_WANT + r'[\s\S]*after',
    r'RULED|noindent\{\}',
)
case(
    'inline code with mintinline braces',
    r'\mintinline[fontsize=\small]{latex}{' + VERB_TRAP + r'} after',
    VERB_TRAP_WANT + r'[\s\S]*after',
    r'RULED|noindent\{\}',
    pre=r'\usepackage{minted}',
)
case(
    'inline code with mintinline delimiter',
    r'\mintinline{latex}|' + VERB_TRAP + r'| after',
    VERB_TRAP_WANT + r'[\s\S]*after',
    r'RULED|noindent\{\}',
    pre=r'\usepackage{minted}',
)
for _env in ('Verbatim*', 'BVerbatim', 'BVerbatim*', 'LVerbatim', 'LVerbatim*'):
    case(
        f'{_env} environment stays untouched',
        f'\\begin{{{_env}}}\n{VERB_TRAP} % keep\n\\end{{{_env}}}\nafter',
        VERB_TRAP_WANT + r' % keep[\s\S]*after',
        r'RULED|noindent\{\}',
        pre=r'\usepackage{fancyvrb}',
    )
case(
    'BVerbatim with options stays untouched',
    '\\begin{BVerbatim}[fontsize=\\small]\n' + VERB_TRAP + ' % keep\n\\end{BVerbatim}\nafter',
    VERB_TRAP_WANT + r' % keep[\s\S]*after',
    r'RULED|noindent\{\}|fontsize',
    pre=r'\usepackage{fancyvrb}',
)
case(
    'SaveVerbatim environment stays untouched',
    '\\begin{SaveVerbatim}{saved}\n' + VERB_TRAP + ' % keep\n\\end{SaveVerbatim}\n\\UseVerbatim{saved}\nafter',
    r'after',
    r'RULED|noindent\{\}',
    pre=r'\usepackage{fancyvrb}',
)
case(
    'Greek and symbols in text',
    r'\textalpha{} \texttimes{} \textmu{} \euro{} \copyright{} \dots',
    r'©[\s\S]*(…|\.\.\.)',
    pre=r'\usepackage{textgreek,eurosym}',
)
case('maths in a heading', r'\section{The $x^2$ case}', r'# 1 The \$x\^\{2\}\$ case')
case(
    'chapter star with a contents line',
    r'\chapter*{Preface}\addcontentsline{toc}{chapter}{Preface}T\chapter{A}',
    r'# Preface[\s\S]*# 1 A',
    r'toc',
    cls='report',
)
case('front matter of a book', r'\frontmatter\chapter{Pr}\mainmatter\chapter{A}', r'# 1 A', cls='book')
case('part', r'\part{P}\chapter{A}', r'P[\s\S]*A', cls='report')
case('paragraph headings', r'\paragraph{Pg} text \subparagraph{Sp} more', r'Pg[\s\S]*text')
case('bm and mathbb', r'$\bm{x}\in\mathbb{Z}$', r'\\in', pre=r'\usepackage{bm}')
case('long arrow and overbrace', r'$a\xrightarrow{f}b$ $\overbrace{x}^{n}$ $\underset{y}{z}$', r'a')
case('siunitx range and angle', r'\SIrange{1}{2}{\metre} \ang{45}', r'1')
case('two bibliographies files', r'\cite{knuth}\bibliographystyle{plain}\bibliography{refs,refs}', r'TeXbook')
case('nocite all', r'\nocite{*}\bibliographystyle{plain}\bibliography{refs}', r'Knuth[\s\S]*Lamport')
case(
    'several citations and a page',
    r'\cite[see][p.~2]{knuth} \cite{knuth,lamport}\bibliographystyle{unsrt}\bibliography{refs}',
    r'\\\[1, 2\\\]',
)
case('100 equations', ''.join(r'\begin{equation}x_{%d}\end{equation}' % i for i in range(100)), r'\(100\)')
case('empty document', '', r'')
case('no text but a comment', '% nothing\n', r'')


def convert(folder, output, extra=()):
    return subprocess.run(
        ['pandoc', 'main.tex', '--output', output, '--from', READER, '--number-sections', '--resource-path=.', *extra],
        cwd=folder,
        capture_output=True,
        text=True,
        timeout=120,
        env={**os.environ, 'TEXINPUTS': '.:'},
    )


def check(entry):
    name, body, want, unwanted, pre, cls, code, xml = entry
    with tempfile.TemporaryDirectory(dir=WORK) as folder:
        for file in ('logo.png', 'plot.pdf', 'refs.bib'):
            shutil.copy(os.path.join(WORK, file), folder)
        with open(os.path.join(folder, 'main.tex'), 'w', encoding='utf-8') as file:
            file.write('\\documentclass{%s}%s%s\\begin{document}%s\\end{document}' % (cls, PREAMBLE, pre, body))
        before = set(os.listdir(folder))
        result = convert(folder, 'out.docx')
        if result.returncode != code:
            return name, 'exit code %d: %s' % (result.returncode, result.stderr[-300:])
        left = set(os.listdir(folder)) - before - {'out.docx'}
        if left:
            return name, 'left behind: %s' % left
        text = (
            result.stderr
            if code
            else subprocess.run(
                ['pandoc', 'out.docx', '--to', 'markdown'], cwd=folder, capture_output=True, text=True
            ).stdout
        )
        if not re.search(want, text):
            return name, 'missing /%s/ in: %s' % (want, text[:600])
        if unwanted and re.search(unwanted, text):
            return name, 'unwanted /%s/ in: %s' % (unwanted, text[:600])
        if xml:
            script = os.path.join(PANDOC_DIR, 'fix-docx-math.py')
            subprocess.run([sys.executable, script, 'out.docx'], cwd=folder, check=True, timeout=30)
            with zipfile.ZipFile(os.path.join(folder, 'out.docx')) as zf:
                doc_xml = zf.read('word/document.xml').decode('utf-8')
            if not re.search(xml, doc_xml):
                return name, 'missing XML /%s/' % xml
        if not code:
            for output, extra in (
                ('out.html', ['--mathml', '--standalone']),
                ('out.md', ['--to', 'gfm', '--standalone']),
            ):
                result = convert(folder, output, extra)
                if result.returncode:
                    return name, '%s: %s' % (output, result.stderr[-300:])
    return name, None


def prepare():
    """The picture, the PDF figure and the references that the cases use."""
    with open(os.path.join(WORK, 'refs.bib'), 'w', encoding='utf-8') as file:
        file.write(REFERENCES)
    with open(os.path.join(WORK, 'plot.tex'), 'w', encoding='utf-8') as file:
        file.write(
            r'\documentclass[tikz]{standalone}\begin{document}\begin{tikzpicture}'
            r'\draw (0,0)--(3,2);\end{tikzpicture}\end{document}'
        )
    subprocess.run(['pdflatex', '-interaction=batchmode', 'plot.tex'], cwd=WORK, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(
        ['gs', '-q', '-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=png16m', '-r72', '-sOutputFile=logo.png', 'plot.pdf'],
        cwd=WORK,
        check=True,
    )


if __name__ == '__main__':
    wanted = [entry for entry in CASES if len(sys.argv) < 2 or entry[0] == sys.argv[1]]
    with tempfile.TemporaryDirectory() as WORK:
        prepare()
        with ThreadPoolExecutor(os.cpu_count()) as pool:
            results = list(pool.map(check, wanted))
    failed = [result for result in results if result[1]]
    for name, problem in failed:
        print('FAIL', name, '-', problem)
    print('%d of %d downloads are as they should be' % (len(results) - len(failed), len(results)))
    sys.exit(1 if failed or not results else 0)
