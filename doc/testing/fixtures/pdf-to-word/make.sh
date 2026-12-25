#!/usr/bin/env bash
# Makes the four PDFs of this folder again from article.tex and letter.tex, and
# four more that are not kept here: figure.pdf, long.pdf, damaged.pdf, text.pdf.
# Usage: ./make.sh OUTPUT-FOLDER
# Needs TeX Live 2026 with pdfLaTeX, LuaLaTeX and the package mwe, the font Noto
# Sans Devanagari, pdftoppm (Poppler) and gs (Ghostscript). The compile image has
# all of them.
set -euo pipefail

[ $# -eq 1 ] || { echo "Usage: $0 OUTPUT-FOLDER" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
out=$(cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$here/article.tex" "$here/letter.tex" "$work"
cd "$work"

# The second run of the article fills in the number of the table
pdflatex -interaction=batchmode article > /dev/null
pdflatex -interaction=batchmode article > /dev/null
lualatex -interaction=batchmode letter > /dev/null
if grep "Missing character" letter.log; then
  echo "A letter is missing from the font, so the PDF is no use as a fixture." >&2
  exit 1
fi

# The scan: a grey picture of the letter at 150 dpi, alone on an A4 page, no text
pdftoppm -r 150 -gray -png -singlefile letter.pdf scan
cat > scanned.tex <<'TEX'
\documentclass{article}
\usepackage[margin=0pt,a4paper]{geometry}
\usepackage{graphicx}
\pagestyle{empty}
\parindent0pt
\begin{document}
\includegraphics[width=\paperwidth]{scan}
\end{document}
TEX
pdflatex -interaction=batchmode scanned > /dev/null

# The article again, with made-up passwords. "sample" opens it.
gs -q -dNOPAUSE -dBATCH -sDEVICE=pdfwrite \
  -sOwnerPassword=owner -sUserPassword=sample -dEncryptionR=3 -dKeyLength=128 \
  -sOutputFile=protected.pdf article.pdf

# A figure with its caption. There is no blank line in the source around the
# figure, so the PDF has both sentences in one line above it.
cat > figure.tex <<'TEX'
\documentclass{article}
\usepackage{graphicx}
\begin{document}
\section{A figure}
Some words before the figure.\begin{figure}[h]
\centering
\includegraphics[width=5cm]{example-image-a}
\caption{A made-up picture}
\end{figure}Some words after it.
\end{document}
TEX
pdflatex -interaction=batchmode figure > /dev/null
pdflatex -interaction=batchmode figure > /dev/null

# 51 pages, one more than the limit
cat > long.tex <<'TEX'
\documentclass{article}
\begin{document}
\makeatletter
\@tempcnta=0
\loop\ifnum\@tempcnta<51
  Page \the\@tempcnta\clearpage
  \advance\@tempcnta1
\repeat
\end{document}
TEX
pdflatex -interaction=batchmode long > /dev/null

# A PDF that was cut off, and a text file with the name of a PDF
head -c 9000 article.pdf > damaged.pdf
printf 'this is no PDF' > text.pdf

cp ./{article,letter,scanned,protected,figure,long,damaged,text}.pdf "$out"
