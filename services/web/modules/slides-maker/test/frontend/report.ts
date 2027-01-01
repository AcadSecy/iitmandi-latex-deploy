export const MAIN = `\\documentclass[12pt]{report}
\\usepackage[margin=1in]{geometry}
\\usepackage{amsmath,booktabs,siunitx,tikz,enumitem}
\\usepackage[table]{xcolor}
\\usepackage{natbib}
\\usetikzlibrary{arrows.meta}
\\graphicspath{{figures/}}
\\newcommand{\\R}{\\mathbb{R}}
\\newcommand{\\vect}[1]{\\mathbf{#1}}
\\newcommand{\\unused}{x}
\\newcommand{\\alert}[1]{\\textbf{\\textcolor{brand}{#1}}}
\\definecolor{brand}{HTML}{AA3311}
\\definecolor{other}{HTML}{000000}
\\title{Slopes \\& Rain\\thanks{A grant.}}
\\author{Asha Verma \\and Rohan Thakur}
\\date{May 2026}
\\begin{document}
\\maketitle
\\chapter*{Acknowledgements}
We thank everybody who helped us in the field.
\\begin{abstract}
We built a network of cheap sensors. It warns the road office early.
\\end{abstract}
\\include{chapters/one}
\\include{chapters/two}
\\bibliography{refs}
\\end{document}
`

export const ONE = `\\chapter{Introduction}\\label{ch:one}
Landslides close the roads
% a note to ourselves
every monsoon\\footnote{Often.}. They cost 50\\% of the budget~\\citep{rao}.

\\citet{rao} show that rain is the \\alert{main cause}. In \\cite{nobody} it is not.

This chapter is organised as follows. The code \\verb|x| is short.

Figure~\\ref{fig:node} shows the sensor node on the slope.
\\section{Goals}
The goals of this work are:
\\begin{itemize}
  \\item A sensor for less than \\SI{900}{INR} (see Table~\\ref{tab:cost}).
  \\item A warning for $\\vect{x} \\in \\R$.
\\end{itemize}
\\begin{figure}
  \\centering
  \\includegraphics[width=5cm,trim=1 2 3 4,clip]{node}
  \\caption[Node]{The node on slope 7.}\\label{fig:node}
\\end{figure}
\\begin{figure}\\includegraphics{lost}\\caption{Lost.}\\end{figure}
`

export const TWO = `\\chapter{Results}
The safety of a slope is
\\begin{equation}\\label{eq:f}
  F = \\frac{c}{\\gamma z},
\\end{equation}
where $c$ is the cohesion of the soil. It fell by 40\\% after the rain.
\\[ x = 1 \\]
\\begin{table}
  \\caption{What it costs \\citep{rao}.}\\label{tab:cost}
  \\begin{tabular}{lr}
    \\toprule
    Part & Price \\\\
    \\midrule
    \\rowcolor{brand!10} Box & \\num{100} \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}
\\begin{table}\\caption{Too long}\\begin{tabular}{ll}${'a & b \\\\ '.repeat(30)}\\end{tabular}\\end{table}
\\begin{figure}
\\begin{tikzpicture}
  \\node (a) {A};

  \\draw[-Stealth] (a) -- (1,0);
\\end{tikzpicture}
\\caption{The flow.}
\\end{figure}
\\appendix
\\chapter{Parts}
All the parts come from Mandi.
`

export const BIB = `@article{rao, author={Rao, K. and Sen, A.}, title={Rain \\& Roads}, year={2021}}`

export const files = () =>
  new Map([
    ['main.tex', MAIN],
    ['chapters/one.tex', ONE],
    ['chapters/two.tex', TWO],
    ['refs.bib', BIB],
  ])
export const PATHS = [...files().keys(), 'figures/node.png']
