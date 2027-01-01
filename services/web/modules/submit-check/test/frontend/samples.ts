import fs from 'fs'
import path from 'path'
import { readReport } from '../../frontend/js/read-report'
import { readCompile, type CompileInput } from '../../frontend/js/compile-facts'
import { findFindings, type Limits } from '../../frontend/js/findings'

const WEB = path.join(__dirname, '../../../..')
const TEMPLATES = path.join(WEB, 'modules/iitmandi-templates/templates')
const EXAMPLES = path.join(WEB, 'app/templates/project_files')

export type Project = { files: Map<string, string>; paths: Set<string> }

export function project(files: Record<string, string>, others: string[] = []) {
  return {
    files: new Map(Object.entries(files)),
    paths: new Set([...Object.keys(files), ...others]),
  }
}

function addFolder(into: Project, folder: string, inner = '') {
  for (const entry of fs.readdirSync(path.join(folder, inner), {
    withFileTypes: true,
  })) {
    const name = inner ? `${inner}/${entry.name}` : entry.name
    if (entry.isDirectory()) addFolder(into, folder, name)
    else {
      into.paths.add(name)
      if (/\.(?:tex|bib|cls|sty)$/.test(name)) {
        into.files.set(name, fs.readFileSync(path.join(folder, name), 'utf8'))
      }
    }
  }
}

export const templateNames = fs
  .readdirSync(TEMPLATES)
  .filter(name => name !== 'shared')

export function template(name: string) {
  const result: Project = { files: new Map(), paths: new Set() }
  addFolder(result, path.join(TEMPLATES, name))
  addFolder(result, path.join(TEMPLATES, 'shared'))
  return result
}

/** The projects behind "New project", as the server fills them in */
export function newProject(
  name: 'example-project' | 'example-project-sp' | ''
) {
  const result: Project = { files: new Map(), paths: new Set() }
  addFolder(result, path.join(EXAMPLES, name))
  const main = result.files
    .get('main.tex')!
    .replace(/<% if \(logo\)[\s\S]*?<% } else { %>([\s\S]*?)<% } %>/g, '$1')
    .replace(/<%= project_name %>/, 'Slopes in winter')
    .replace(/<%= user.first_name %> <%= user.last_name %>/, 'Asha Rao')
    .replace(/<%= month %> <%= year %>/, 'January 2027')
    .replace(/<%=[^%]*%>/g, 'the editor')
  result.files.set('main.tex', main)
  return result
}

/** Puts other text into the files; every part has to be there */
export function change(
  { files, paths }: Project,
  changes: [string, string | RegExp, string][]
): Project {
  const after = new Map(files)
  for (const [name, from, to] of changes) {
    const text = after.get(name)!
    const next = text.replace(from, () => to)
    if (next === text) throw new Error(`not in ${name}: ${from}`)
    after.set(name, next)
  }
  return { files: after, paths }
}

export const noLimits: Limits = { pages: null, abstract: null }

export async function read({ files, paths }: Project, root = 'main.tex') {
  return (await readReport(files, paths, root))!
}

export const compiled = (input: Partial<CompileInput> = {}) =>
  readCompile({
    compiling: false,
    hasPdf: true,
    isPartial: false,
    uncompiled: false,
    stoppedOnFirstError: false,
    rawLog: 'This is pdfTeX\nOutput written on output.pdf (12 pages, 1 bytes).',
    logEntries: { all: [], errors: [] },
    rootPath: 'main.tex',
    exists: () => true,
    ...input,
  })

/** "reason: quote (file:line)" for everything that is found */
export async function findAll(
  from: Project,
  {
    compile = compiled(),
    limits = noLimits,
  }: { compile?: ReturnType<typeof compiled>; limits?: Limits } = {}
) {
  return findFindings(await read(from), compile, limits).findings.map(
    ({ reason, quote, place }) =>
      `${reason}: ${quote} (${place ? `${place.path}:${place.line}` : ''})`
  )
}

/** The text is newer than the PDF: only the text itself can tell */
export const old = () => compiled({ uncompiled: true })

const draw = (label: string, caption: string) =>
  `\\begin{figure}\\centering\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}\\caption{${caption}}\\label{${label}}\\end{figure}\n`

/** A finished thesis with much that could be taken for something forgotten */
export const finishedThesis = () =>
  project(
    {
      'main.tex': String.raw`%% A finished thesis. What was to do is done.
\documentclass[12pt]{iitmandi-thesis}
\usepackage{booktabs,longtable,subcaption,listings,hyperref,cleveref,tikz,siunitx}
\usepackage[backend=biber]{biblatex}
\addbibresource{references.bib}
\graphicspath{{figures/}}
\newcommand{\figref}[1]{Figure~\ref{fig:#1}}
\newcommand{\myfigure}[3]{\begin{figure}[htbp]\includegraphics[width=3cm]{#1}\caption{#2}\label{#3}\end{figure}}
\title{Slope Stability after Rain in the\\ Beas Valley}
\author{Meera Thakur}
\enrolment{D21034}
\supervisor{Dr.\ Kavita Iyer}{Associate Professor}
\submitted{March 2027}
\includeonly{chapters/one,chapters/two,chapters/data}
\begin{document}
\maketitle
\frontmatter
\begin{abstract}
Slopes in the lower Himalaya move after rain. We measured 12 slopes and
found that $p = \rho g h$ explains \SI{80}{\percent} of it~\cite{rao}.

\noindent\textbf{Keywords:} landslides, rain
\end{abstract}
\tableofcontents
\begin{frontchapter}{Abbreviations}
\begin{longtable}{ll}
DEM & Digital elevation model \\
TBD & Transient bedrock drainage \\
\end{longtable}
\end{frontchapter}
\mainmatter
\include{chapters/one}
\include{chapters/two}
\appendix
\include{chapters/data}
\backmatter
\printbibliography[heading=bibintoc,title={References}]
\begin{frontchapter}{List of Publications}
\begin{enumerate}
\item M. Thakur and K. Iyer. Rain and slopes. \emph{Journal of Slopes}, 2026.
\end{enumerate}
\end{frontchapter}
\end{document}
TODO: this is after the end \ref{nothing}
`,
      'chapters/one.tex': String.raw`\chapter{Introduction}
\label{ch:intro}
\section{Why slopes fail}\label{sec:why}
Slopes fail when water fills the soil~\cite{rao}. What to do about it?? We ask
that in Chapter~\ref{ch:results}. The title of the thesis was your name for it.
See \url{https://example.org/a%20map?y=TODO} and \href{https://example.org/50%}{the map}.
% what to do here is clear; shirts of size XXXL
\begin{verbatim}
% TODO: an example of a comment
\label{ch:intro} \ref{nothing} \includegraphics{none} Your Name
\end{verbatim}
The command \verb|\todo{x}| and \verb+\ref{nothing}+ are only shown.
\begin{lstlisting}[language=Python,caption={Reading the data},label=lst:read]
# TODO later \ref{no}
x = 1 % 2
\end{lstlisting}
Listing~\ref{lst:read} reads the data.

\myfigure{map}{The valley of the Beas}{fig:map}
\figref{map} shows the valley.
\iffalse
\section{Old}
\ref{gone} TODO
\fi
\chapter{Theory}
\section{Water}
\subsection{Pressure}
\begin{equation}\label{eq:p} p = \rho g h \end{equation}
By \eqref{eq:p} the pressure rises with depth.
\begin{table}
\caption{Soils}\label{tab:soil}
\begin{tabular}{lr} Title & Author \\ Sand & 34 \end{tabular}
\end{table}
\Cref{tab:soil} lists them, \crefrange{fig:a}{fig:d} show more.
\section{Model}
\input{chapters/model}
`,
      'chapters/model.tex':
        String.raw`The model has two layers.
\begin{figure}
\begin{subfigure}{.3\textwidth}\includegraphics{a.jpg}\caption{Left}\label{fig:left}\end{subfigure}
\begin{subfigure}{.3\textwidth}\includegraphics[width=2cm]{b}\caption{Right}\end{subfigure}
\caption{Two layers}\label{fig:a}\end{figure}
` +
        draw('fig:b', 'A line') +
        draw('fig:c', 'Another line') +
        draw('fig:d', 'A third line') +
        draw('fig:e', 'The last line') +
        'Figures~\\ref{fig:d}--\\ref{fig:e} belong together.\n',
      'chapters/two.tex': String.raw`\chapter{Results}\label{ch:results}
The slopes moved by \SI{3}{\milli\metre}. Section~\ref{sec:why} gave the
reason. We insert the probe here.
\begin{longtable}{lr}
\caption{All slopes}\label{tab:all}\\ Slope & Movement \\ 1 & 3
\end{longtable}
Table \ref{tab:all} has all of them.
`,
      'chapters/data.tex': String.raw`\chapter{Data}
\section{Rain}
Rain fell on 80 days.
\section{Snow}
Snow fell on 12 days.
`,
      'references.bib':
        '@article{rao, author={Rao, Asha}, title={Rain}, year={2020}}',
      'notes/old.tex': 'TODO: nobody reads this file \\todo{x}',
    },
    ['figures/map.jpg', 'figures/a.jpg', 'figures/b.pdf']
  )
