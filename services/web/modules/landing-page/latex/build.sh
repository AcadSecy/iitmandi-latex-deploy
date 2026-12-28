#!/usr/bin/env bash
# Makes the pictures of the landing page from the LaTeX files beside this
# script and puts them in public/img/landing-page. Run it after a change to a
# .tex file and commit the result. It needs TeX Live, dvisvgm, Poppler
# (pdftocairo), Noto Sans Devanagari, and Python with Pillow and NumPy.
#
#   latex/build.sh              everything; the mountain takes a few minutes
#   latex/build.sh words        only the words, the table and Figures 2 and 3
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "$here/../../../public/img/landing-page" && pwd)
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
cd "$build"

tex="-interaction=nonstopmode -halt-on-error"
svg="--no-fonts --precision=2 --verbosity=3"

# The names of the blocks in landing.tex, in order, are the names of the files
mapfile -t blocks < <(sed -n 's/^\\block{\([a-z-]*\)}.*/\1/p' "$here/landing.tex")

for size in wide phone; do
  phone=$([ $size = phone ] && echo 1 || echo 0)
  latex $tex -jobname=$size "\def\phone{$phone}\input{$here/landing.tex}" > $size.txt
  dvisvgm $svg --page=1- --bbox=preview --output="$size-%1p.svg" $size.dvi
  for i in "${!blocks[@]}"; do
    mv "$size-$((i + 1)).svg" "$out/${blocks[$i]}-$size.svg"
  done
  xelatex $tex -no-pdf -jobname=hindi-$size "\def\phone{$phone}\input{$here/hindi.tex}" > hindi-$size.txt
  dvisvgm $svg --bbox=preview --output="$out/hindi-$size.svg" hindi-$size.xdv
done

[ "${1:-all}" = all ] || exit 0

# Figure 1, once for every ten degrees, four at a time
export here
seq -w 0 35 | xargs -P 4 -I{} bash -c '
  pdflatex -interaction=batchmode -halt-on-error -jobname=mountain-{} \
    "\def\az{$((10#{} * 10))}\input{$here/mountain.tex}" > /dev/null
  pdftocairo -png -r 300 -singlefile mountain-{}.pdf mountain-{}'
python3 "$here/pictures.py" "$build" "$out"
