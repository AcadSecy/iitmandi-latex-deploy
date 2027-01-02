export const MAIN = String.raw`\documentclass{report}
\usepackage{natbib}
\newcommand{\see}[2]{see #1 in \cite{#2}}
\begin{document}
\chapter{Introduction}
Landslides are common in Kullu. They cost lives, as Rao et al. \cite{rao2020} show
for the Beas valley. % \cite{incomment}
Others agree \citep[p.~5]{iyer2019, missing2021}.

\begin{verbatim}
\cite{inverbatim}
\end{verbatim}
Our method follows \see{chapter 2}{negi2018}. Rain is measured daily~\cite{Rao2020}!
\input{chapters/two}
\nocite{extra}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`

export const TWO = String.raw`\section{Results} The DNA was clear \citet{rao2020}. It rained.`

export const REFS = String.raw`% my sources
@string{jgr = "Journal of Geophysical Research"}
@article{rao2020,
  author = {Rao, A. and Iyer, B.},
  title = {Rainfall and {DNA} in the slopes of Kullu},
  journal = jgr,
  year = 2020,
  volume = 3,
  pages = {130--123},
  doi = {10.1000/ABC.1}
}
@inproceedings{iyer2019,
  author = {Asha Iyer, Ravi Kumar},
  title = {LANDSLIDES IN THE HIMALAYA USING GPS DATA},
  year = {2019}
}
@book{negi2018, author="Negi, C.", title={Soil}, publisher={X}, year={2081}}
@artcle{extra, title={Extra}, year={2001}, author={Z}}
@article{again,
  author = {A. Rao},
  title = {Rainfall and DNA in the Slopes of Kullu},
  journal = {JGR}, year = {2020}, volume = 3, pages = {pp. 12--15},
  doi = {https://doi.org/10.1000/abc.1}
}
@article{rao2020, title={Other}}
`

export const files = () =>
  new Map([
    ['main.tex', MAIN],
    ['chapters/two.tex', TWO],
    ['refs.bib', REFS],
    ['old.bib', '@misc{missing2021, title={Found here}, url={x}}'],
  ])
