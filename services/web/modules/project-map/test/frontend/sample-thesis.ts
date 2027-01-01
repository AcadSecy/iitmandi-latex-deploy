/** A made-up thesis of any size, for tests and for trying the map out */
export function sampleThesis({
  chapters = 8,
  sections = 5,
  figures = 60,
  papers = 150,
  spareFiles = 0,
} = {}) {
  const files = new Map<string, string>()
  const topics = [
    'Introduction',
    'Review of literature',
    'Theory of slope stability',
    'Field measurements in the Beas valley',
    'Numerical model',
    'Results',
    'Discussion',
    'Conclusions and future work',
  ]
  const filler =
    'The slope moves slowly in the dry months and faster after heavy rain because water fills the small gaps in the soil. '
  let seed = 7
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * n)
  }
  const names = ['Rao', 'Sharma', 'Iyer', 'Thakur', 'Negi', 'Bose', 'Verma']
  let bib = '@string{jgr = "Journal of Geophysical Research"}\n'
  for (let i = 1; i <= papers; i++) {
    bib += `\n@article{paper${i},\n  author = {${names[i % 7]}, Asha and ${names[(i * 3) % 7]}, Vikram${i % 3 ? ' and Kumar, Dev' : ''}},\n  title = {Moisture and {Movement} of slope number ${i}},\n  journal = jgr,\n  year = ${1985 + (i % 40)}\n}\n`
  }
  bib +=
    '\n@book{neverread, author={Other, An}, title={A book nobody cites}, year={2001}}\n'
  files.set('references.bib', bib)

  let main = `\\documentclass[12pt]{report}
\\usepackage{graphicx,amsmath,amsthm}
\\newtheorem{theorem}{Theorem}[chapter]
\\newtheorem{defn}[theorem]{Definition}
\\newcommand{\\figref}[1]{Figure~\\ref{#1}}
\\newcommand{\\be}{\\begin{equation}}
\\newcommand{\\ee}{\\end{equation}}
\\title{Landslides in the \\emph{Western} Himalaya}
\\author{A. Student}
\\begin{document}
\\maketitle
\\begin{abstract}
We study how slopes move after rain.
\\end{abstract}
\\tableofcontents
`
  let figure = 0
  let paper = 0
  for (let c = 1; c <= chapters; c++) {
    let text = `\\chapter{${topics[(c - 1) % topics.length]}}\n\\label{ch:${c}}\n${filler.repeat(3)}\n`
    for (let s = 1; s <= sections; s++) {
      text += `\n\\section{Part ${s} of chapter ${c}}\n\\label{sec:${c}-${s}}\n`
      const long = c === 6 ? 30 : c === 8 ? 1 : 4 + random(8)
      for (let p = 0; p < long; p++) {
        paper = random(3) ? paper + 1 : Math.max(1, random(papers))
        const key = Math.min(papers, Math.max(1, paper % (papers + 1)))
        text += `${filler.repeat(2)} This was shown before \\cite{paper${key}}. See also Chapter~\\ref{ch:${1 + random(chapters)}}.\n\n`
      }
      const wanted = Math.round(
        (((c - 1) * sections + s) * figures) / (chapters * sections)
      )
      while (figure < wanted) {
        figure++
        text += `\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=\\linewidth]{figures/plot${figure}}\n  \\caption{Movement of the slope in season ${figure}}\n  \\label{fig:${figure}}\n\\end{figure}\n`
        if (figure % 9) text += `\\figref{fig:${figure}} shows the movement.\n`
      }
      if (s % 2) {
        text += `\\be\n  \\tau = c + \\sigma \\tan\\phi \\label{eq:${c}-${s}}\n\\ee\nEquation~\\eqref{eq:${c}-${s}} is used later.\n`
      }
      if (s === 2) {
        text += `\\begin{table}\n\\caption{Soil in area ${c}}\\label{tab:${c}}\n\\begin{tabular}{ll}a & b\\\\ 1 & 2\\end{tabular}\n\\end{table}\nTable~\\ref{tab:${c}}.\n`
      }
      if (s === 3) {
        text += `\\begin{theorem}[Safe slope ${c}]\\label{thm:${c}} A slope is safe when \\eqref{eq:${c}-1} holds.\\end{theorem}\n`
      }
    }
    files.set(`chapters/chapter${c}.tex`, text)
    main += `\\include{chapters/chapter${c}}\n`
  }
  main += `\\bibliographystyle{plain}\n\\bibliography{references}\n\\end{document}\n`
  files.set('main.tex', main)
  for (let i = 1; i <= spareFiles; i++) {
    files.set(
      `notes/note${i}.tex`,
      `\\section{Note ${i}}\n${filler.repeat(20)}\n`
    )
  }
  return files
}
