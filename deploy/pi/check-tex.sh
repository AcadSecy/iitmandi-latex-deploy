#!/bin/bash
# Run inside the compile image (the Pi base image; CI does, before anything is
# published): compiles every IIT Mandi template the way the compile service
# does, as the user compiles run as. That the sandbox keeps compiles away from
# the app's files is tested by smoke-test.py, through the running app.
#
#   check-tex.sh LIST
#
# LIST has one "id compiler main-file" line per template, with each template in
# /var/lib/overleaf/data/compiles/<id> (see the workflow).
set -uo pipefail

LIST=${1:?usage: check-tex.sh LIST}
ROOT=/var/lib/overleaf/data/compiles
status=0

biber --version 2>&1 | head -n 1

compile() { # dir compiler main
  local flag
  case "$2" in
    xelatex) flag=-xelatex ;;
    lualatex) flag=-lualatex ;;
    *) flag=-pdf ;;
  esac
  # The compile service's command (services/clsi/app/js/LatexRunner.js), with
  # the extra flag pi.env gives it (TEX_COMPILER_EXTRA_FLAGS)
  (cd "$1" && /sbin/setuser www-data latexmk -cd -jobname=output -auxdir="$1" -outdir="$1" \
    -synctex=1 -interaction=batchmode -f -shell-escape "$flag" "$1/$3" > build.log 2>&1 < /dev/null)
}

while read -r id compiler main; do
  dir="$ROOT/$id"
  compile "$dir" "$compiler" "$main"
  if [ -s "$dir/output.pdf" ] && ! grep -qE "^! |There were undefined references|(Citation|Reference) .* undefined" "$dir/output.log"; then
    echo "ok   $id $compiler $main"
  else
    echo "FAIL $id $compiler $main"
    grep -A3 -E "^! " "$dir/output.log" | head -n 20
    tail -n 20 "$dir/build.log"
    status=1
  fi
done < "$LIST"

# Microsoft's font names get the free fonts with the same metrics, and TeX
# Live's own fontspec settings still hold, so -- is an en dash (texmf/fontspec.cfg)
for engine in xelatex lualatex; do
  dir="$ROOT/microsoft-font-names-$engine"
  mkdir -p "$dir"
  printf '%s\n' '\documentclass{article}' '\usepackage{fontspec}' '\setmainfont{Calibri}' \
    '\newfontfamily\headingfont{Times New Roman}' '\newfontfamily\cambria{Cambria}' \
    '\setsansfont{Arial}' '\setmonofont{Courier New}' '\begin{document}' \
    'Body \textbf{bold} \textit{italic} \textbf{\textit{both}} pages 1--2' \
    '{\headingfont Heading \textbf{bold} \textit{italic}} {\cambria Cambria}' \
    '\textsf{Sans} \texttt{Mono}' '\end{document}' > "$dir/main.tex"
  chown -R www-data:www-data "$dir"
  compile "$dir" "$engine" main.tex
  fonts=$(pdffonts "$dir/output.pdf" 2> /dev/null)
  missing=""
  # XeLaTeX takes TeX Live's own copy of Carlito, named without "-Regular"
  for font in "Carlito(-Regular)?" Carlito-Bold Carlito-Italic Carlito-BoldItalic LiberationSerif \
    LiberationSerif-Bold LiberationSerif-Italic Caladea-Regular LiberationSans LiberationMono; do
    echo "$fonts" | grep -qE "\+$font " || missing="$missing $font"
  done
  if [ -s "$dir/output.pdf" ] && ! grep -q "^! " "$dir/output.log" && [ -z "$missing" ] &&
    pdftotext "$dir/output.pdf" - | grep -q "1–2"; then
    echo "ok   $engine: Microsoft's font names load their free equivalents, -- is an en dash"
  else
    echo "FAIL $engine: Microsoft's font names or TeX ligatures (missing:${missing:- none})"
    grep -A3 -E "^! " "$dir/output.log" | head -n 20
    echo "$fonts"
    status=1
  fi
done

# Compiles a document and checks that it has no errors, that its PDF uses the
# given fonts (PostScript names, or their start) and has the given text
check_doc() { # name engine "fonts" text description, then the document's lines
  local name=$1 engine=$2 want=$3 text=$4 what=$5 dir="$ROOT/$1-$2" main="${MAIN:-main.tex}" fonts font missing=""
  shift 5
  mkdir -p "$dir/$(dirname "$main")"
  printf '%s\n' "$@" > "$dir/$main"
  [ "$name" = eps ] && printf '%s\n' '%!PS-Adobe-3.0 EPSF-3.0' '%%BoundingBox: 0 0 100 20' \
    '/Helvetica findfont 12 scalefont setfont 2 5 moveto (FIGURE) show' 'showpage' > "$dir/figure.eps"
  chown -R www-data:www-data "$dir"
  compile "$dir" "$engine" "$main"
  fonts=$(pdffonts "$dir/output.pdf" 2> /dev/null)
  for font in $want; do
    echo "$fonts" | grep -q "+$font" || missing="$missing $font"
  done
  [ -z "$text" ] || pdftotext "$dir/output.pdf" - 2> /dev/null | grep -q "$text" || missing="$missing text:$text"
  if [ -s "$dir/output.pdf" ] && ! grep -q "^! " "$dir/output.log" && [ -z "$missing" ]; then
    echo "ok   $engine: $what"
  else
    echo "FAIL $engine: $what (missing:${missing:- none})"
    grep -A3 -E "^! " "$dir/output.log" | head -n 20
    tail -n 5 "$dir/build.log"
    echo "$fonts"
    status=1
  fi
}

for engine in xelatex lualatex; do
  check_doc more-font-names "$engine" \
    "LiberationSans-Bold Gelasio-Regular Gelasio-Bold TeXGyrePagella-Regular TeXGyrePagella-Bold
     TeXGyreSchola-Regular TeXGyreBonum-Regular TeXGyreAdventor-Regular EBGaramond" "" \
    "Helvetica, Georgia, Palatino Linotype, Book Antiqua, Century Schoolbook, Bookman Old Style, Century Gothic and Garamond load free fonts" \
    '\documentclass{article}' '\usepackage{fontspec}' '\setmainfont{Helvetica}' \
    '\newfontfamily\georgia{Georgia}' '\newfontfamily\palatino{Palatino Linotype}' \
    '\newfontfamily\antiqua{Book Antiqua}' '\newfontfamily\schoolbook{Century Schoolbook}' \
    '\newfontfamily\bookman{Bookman Old Style}' '\newfontfamily\gothic{Century Gothic}' \
    '\newfontfamily\garamond{Garamond}' '\begin{document}' '\textbf{Helvetica}' \
    '{\georgia Georgia \textbf{bold}} {\palatino Palatino \textbf{bold}} {\antiqua Antiqua}' \
    '{\schoolbook Schoolbook} {\bookman Bookman} {\gothic Gothic} {\garamond Garamond}' '\end{document}'
  # TeX Live has hundreds of OpenType fonts; XeLaTeX finds them through
  # fontconfig (09-texlive.conf), LuaLaTeX through its index
  check_doc tex-live-fonts "$engine" "TeXGyreTermes-Regular LibertinusSerif-Regular" "" \
    "TeX Live's own fonts load by name" \
    '\documentclass{article}' '\usepackage{fontspec}' '\setmainfont{TeX Gyre Termes}' \
    '\newfontfamily\libertinus{Libertinus Serif}' '\begin{document}' \
    'Termes {\libertinus Libertinus}' '\end{document}'
done

# Each compile starts afresh from the image, with an empty TeX cache. LuaLaTeX
# must take over the image's font index there (server-ce/config/latexmkrc);
# otherwise it goes through every font on every compile
texmfvar=$TEXMFVAR
export TEXMFVAR=/var/lib/overleaf/tmp/check-font-index
check_doc font-index lualatex "" "Hello" "a font is found by its name" \
  '\documentclass{article}' '\usepackage{fontspec}' '\setmainfont{Libertinus Serif}' \
  '\begin{document}' 'Hello' '\end{document}'
export TEXMFVAR=$texmfvar
if grep -q "Font names database loaded" "$ROOT/font-index-lualatex/output.log" &&
  ! grep -q "Font names database not found" "$ROOT/font-index-lualatex/output.log"; then
  echo "ok   lualatex: the compile uses the image's font index"
else
  echo "FAIL lualatex: the compile built a font index of its own"
  grep "luaotfload | db" "$ROOT/font-index-lualatex/output.log"
  status=1
fi

# Hindi, with Word's Devanagari fonts (Noto)
check_doc hindi xelatex "NotoSansDevanagari-Regular NotoSansDevanagari-Bold NotoSerifDevanagari-Regular" "" \
  "Hindi with Mangal and Kokila loads Noto Devanagari" \
  '\documentclass{article}' '\usepackage{polyglossia}' '\setdefaultlanguage{english}' \
  '\setotherlanguage{hindi}' '\newfontfamily\devanagarifont[Script=Devanagari]{Mangal}' \
  '\newfontfamily\kokila[Script=Devanagari]{Kokila}' '\begin{document}' \
  '\texthindi{नमस्ते \textbf{दुनिया}} {\kokila नमस्ते}' '\end{document}'

# Arabic, with Word's Arabic fonts (Amiri)
check_doc arabic xelatex "Amiri-Regular Amiri-Bold Amiri-Italic Amiri-BoldItalic" "" \
  "Arabic with Traditional Arabic, Simplified Arabic and Arabic Typesetting loads Amiri" \
  '\documentclass{article}' '\usepackage{polyglossia}' '\setdefaultlanguage{english}' \
  '\setotherlanguage{arabic}' '\newfontfamily\arabicfont[Script=Arabic]{Traditional Arabic}' \
  '\newfontfamily\simplified[Script=Arabic]{Simplified Arabic}' \
  '\newfontfamily\typesetting[Script=Arabic]{Arabic Typesetting}' '\begin{document}' \
  '\textarabic{مرحبا \textbf{بالعالم}} \textarabic{\simplified مرحبا \textit{بالعالم}}' \
  '\textarabic{\typesetting مرحبا \textbf{\textit{بالعالم}}}' '\end{document}'

# A Hindi heading added to the thesis and project report as the help page says
for id in thesis project-report; do
  cp -r "$ROOT/$id" "$ROOT/hindi-$id-xelatex"
  rm -f "$ROOT/hindi-$id-xelatex"/output.*
  check_doc "hindi-$id" xelatex NotoSansDevanagari-Bold "" "a Hindi heading in the $id template" \
    "$(sed -e 's/^\\documentclass.*/&\n\\usepackage{polyglossia}\n\\setotherlanguage{hindi}\n\\newfontfamily\\devanagarifont[Script=Devanagari]{Mangal}/' \
      -e 's/^\\end{document}/\\chapter{\\texthindi{परिचय}}\n&/' "$ROOT/$id/main.tex")"
done

# The thesis class loads hyperref; a document may load it too, with its own options
for id in thesis project-report; do
  cp -r "$ROOT/$id" "$ROOT/own-hyperref-$id-pdflatex"
  rm -f "$ROOT/own-hyperref-$id-pdflatex"/output.*
  check_doc "own-hyperref-$id" pdflatex "" "" "hyperref with options of its own in the $id template" \
    "$(sed -e 's/^\\begin{document}/\\usepackage[colorlinks=true]{hyperref}\n&/' "$ROOT/$id/main.tex")"
done

# .eps figures, which Ghostscript turns into PDF
for engine in pdflatex xelatex; do
  check_doc eps "$engine" "" FIGURE "an .eps figure is included" \
    '\documentclass{article}' '\usepackage{graphicx}' '\begin{document}' \
    '\includegraphics{figure.eps}' '\end{document}'
done

# Code listings with minted, which needs Pygments (TeX Live brings its own)
check_doc minted pdflatex "" hello "minted highlights code" \
  '\documentclass{article}' '\usepackage{minted}' '\begin{document}' \
  '\begin{minted}{python}' 'print("hello")' '\end{minted}' '\end{document}'

# Lists that other programs sort for LaTeX (server-ce/config/latexmkrc)
check_doc glossary pdflatex "" "the meaning" "a glossary is printed" \
  '\documentclass{article}' '\usepackage{glossaries}' '\makeglossaries' \
  '\newglossaryentry{ab}{name={term},description={the meaning}}' \
  '\begin{document}' '\gls{ab}\printglossary' '\end{document}'
check_doc acronyms xelatex "" "Indian Institute" "a list of acronyms is printed" \
  '\documentclass{article}' '\usepackage[acronym]{glossaries}' '\makeglossaries' \
  '\newacronym{iit}{IIT}{Indian Institute}' \
  '\begin{document}' '\acrshort{iit}\printglossary[type=\acronymtype]' '\end{document}'
check_doc own-glossary lualatex "" "speed of light" "a glossary with its own name is printed" \
  '\documentclass{article}' '\usepackage{glossaries}' \
  '\newglossary[nlg]{notation}{not}{ntn}{Notation}' '\makeglossaries' \
  '\newglossaryentry{c}{name={c},type=notation,description={speed of light}}' \
  '\begin{document}' '\gls{c}\printglossary[type=notation]' '\end{document}'
check_doc nomenclature pdflatex "" "speed of light" "a list of symbols (nomencl) is printed" \
  '\documentclass{article}' '\usepackage{nomencl}' '\makenomenclature' \
  '\begin{document}' 'x\nomenclature{$c$}{speed of light}\printnomenclature' '\end{document}'
check_doc asymptote pdflatex "" "ASYOK" "an asymptote drawing is printed" \
  '\documentclass{article}' '\usepackage{asymptote}' '\begin{document}' \
  '\begin{asy}' 'settings.outformat="pdf";' 'size(3cm);' 'draw((0,0)--(1,0));' \
  'label("ASYOK", (0.5,0), N);' '\end{asy}' '\end{document}'
check_doc asymptote-graph pdflatex "" "XAXOK" "an asymptote graph is printed" \
  '\documentclass{article}' '\usepackage{asymptote}' '\begin{document}' \
  '\begin{asy}' 'import graph;' 'size(4cm,0);' 'real f(real x) {return x^2;}' \
  'draw(graph(f,-1,1),red);' 'xaxis("XAXOK");' '\end{asy}' '\end{document}'
MAIN="sub/main.tex" check_doc glossary-subfolder pdflatex "" "the meaning" \
  "a glossary is printed when the main file is in a subfolder" \
  '\documentclass{article}' '\usepackage{glossaries}' '\makeglossaries' \
  '\newglossaryentry{ab}{name={term},description={the meaning}}' \
  '\begin{document}' '\gls{ab}\printglossary' '\end{document}'
MAIN="sub/main.tex" check_doc own-glossary-subfolder lualatex "" "speed of light" \
  "a glossary with its own name is printed when the main file is in a subfolder" \
  '\documentclass{article}' '\usepackage{glossaries}' \
  '\newglossary[nlg]{notation}{not}{ntn}{Notation}' '\makeglossaries' \
  '\newglossaryentry{c}{name={c},type=notation,description={speed of light}}' \
  '\begin{document}' '\gls{c}\printglossary[type=notation]' '\end{document}'
MAIN="sub/main.tex" check_doc nomenclature-subfolder pdflatex "" "speed of light" \
  "a list of symbols (nomencl) is printed when the main file is in a subfolder" \
  '\documentclass{article}' '\usepackage{nomencl}' '\makenomenclature' \
  '\begin{document}' 'x\nomenclature{$c$}{speed of light}\printnomenclature' '\end{document}'
MAIN="sub/main.tex" check_doc asymptote-subfolder pdflatex "" "ASYOK" \
  "an asymptote drawing is printed when the main file is in a subfolder" \
  '\documentclass{article}' '\usepackage{asymptote}' '\begin{document}' \
  '\begin{asy}' 'settings.outformat="pdf";' 'size(3cm);' 'draw((0,0)--(1,0));' \
  'label("ASYOK", (0.5,0), N);' '\end{asy}' '\end{document}'
MAIN="मेरा लेख/main doc.tex" check_doc glossary-unicode-path xelatex "" "the meaning" \
  "a glossary is printed with spaces and Hindi letters in the path" \
  '\documentclass{article}' '\usepackage{glossaries}' '\makeglossaries' \
  '\newglossaryentry{ab}{name={term},description={the meaning}}' \
  '\begin{document}' '\gls{ab}\printglossary' '\end{document}'

# A failing makeglossaries reports an error without hiding the PDF
dir="$ROOT/failing-makeglossaries"
fakebin=$(mktemp -d /tmp/fail-makeglossaries.XXXXXX)
chmod 755 "$fakebin"
printf '#!/bin/sh\necho "makeglossaries failed on purpose" >&2\nexit 1\n' > "$fakebin/makeglossaries"
chmod 755 "$fakebin/makeglossaries"
mkdir -p "$dir"
printf '%s\n' '\documentclass{article}' '\usepackage{glossaries}' '\makeglossaries' \
  '\newglossaryentry{ab}{name={term},description={the meaning}}' \
  '\begin{document}' 'Body \gls{ab}\printglossary' '\end{document}' > "$dir/main.tex"
chown -R www-data:www-data "$dir"
(cd "$dir" && /sbin/setuser www-data env PATH="$fakebin:$PATH" latexmk -cd -jobname=output \
  -auxdir="$dir" -outdir="$dir" -synctex=1 -interaction=batchmode -f -shell-escape -pdf \
  "$dir/main.tex" > build.log 2>&1 < /dev/null)
rm -rf "$fakebin"
if [ -s "$dir/output.pdf" ] && grep -q "makeglossaries failed on purpose" "$dir/build.log"; then
  echo "ok   pdflatex: a failing makeglossaries logs its error and keeps output.pdf"
else
  echo "FAIL pdflatex: a failing makeglossaries hid output.pdf or its error"
  tail -n 20 "$dir/build.log"
  status=1
fi

# A project's own latexmkrc is still read after the system one
dir="$ROOT/project-latexmkrc"
mkdir -p "$dir"
printf '%s\n' 'print "PROJECT_LATEXMKRC_READ\n";' > "$dir/latexmkrc"
printf '%s\n' '\documentclass{article}' '\begin{document}' 'hello' '\end{document}' > "$dir/main.tex"
chown -R www-data:www-data "$dir"
compile "$dir" pdflatex main.tex
if [ -s "$dir/output.pdf" ] && grep -q "PROJECT_LATEXMKRC_READ" "$dir/build.log"; then
  echo "ok   a project latexmkrc is still read after the system one"
else
  echo "FAIL a project latexmkrc was not read after the system one"
  tail -n 20 "$dir/build.log"
  status=1
fi

# After a failed compile, the next one runs again although no file changed:
# the compile service deletes the log and the PDF before each compile, so a
# latexmk that skips the run leaves the editor with neither (server-ce/config/latexmkrc)
dir="$ROOT/compile-again"
mkdir -p "$dir"
printf '%s\n' '\documentclass{article}' '\begin{document}' '\undefinedcommand' '\end{document}' > "$dir/main.tex"
chown -R www-data:www-data "$dir"
compile "$dir" pdflatex main.tex
rm -f "$dir/output.log" "$dir/output.pdf"
compile "$dir" pdflatex main.tex
if [ -s "$dir/output.log" ]; then
  echo "ok   a compile after a failed one runs again and writes its log"
else
  echo "FAIL a compile after a failed one did not run again"
  tail -n 20 "$dir/build.log"
  status=1
fi

# .eps figures with spaces and brackets in their names, and in the folder's name
for engine in pdflatex lualatex xelatex; do
  dir="$ROOT/eps-names-$engine"
  mkdir -p "$dir/my figures"
  for name in "figure one" "figure (2)"; do
    printf '%s\n' '%!PS-Adobe-3.0 EPSF-3.0' '%%BoundingBox: 0 0 100 20' \
      '/Helvetica findfont 12 scalefont setfont 2 5 moveto (FIGURE) show' 'showpage' > "$dir/my figures/$name.eps"
  done
  check_doc eps-names "$engine" "" FIGURE "the name of an .eps figure can have spaces and brackets" \
    '\documentclass{article}' '\usepackage{graphicx}' '\begin{document}' \
    '\includegraphics{my figures/figure one.eps}\includegraphics{my figures/figure (2)}' '\end{document}'
done

# memoize draws a changed figure on an extra page, which must not stay in the PDF
memoize_doc() { # radius of the second circle
  printf '%s\n' '\documentclass{article}' '\usepackage{tikz}' '\usepackage{memoize}' '\begin{document}' \
    'One \begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}\newpage' \
    "Two \\begin{tikzpicture}\\draw (0,0) circle ($1);\\end{tikzpicture}" '\end{document}'
}
for engine in pdflatex lualatex xelatex; do
  dir="$ROOT/memoize-$engine"
  mkdir -p "$dir"
  pages=""
  for radius in 2 3; do
    memoize_doc "$radius" > "$dir/main.tex"
    chown -R www-data:www-data "$dir"
    compile "$dir" "$engine" main.tex
    pages="$pages $(pdfinfo "$dir/output.pdf" 2> /dev/null | awk '/^Pages:/ {print $2}')"
  done
  if [ "$pages" = " 2 2" ]; then
    echo "ok   $engine: memoize leaves no extra pages, in the first compile and after a change"
  else
    echo "FAIL $engine: memoize left extra pages (pages:$pages, should be 2 2)"
    grep "memoize" "$dir/output.log" | head -n 5
    status=1
  fi
done

# A document that changes from biblatex to BibTeX keeps its references
dir="$ROOT/biblatex-to-bibtex"
mkdir -p "$dir"
printf '%s\n' '@book{k, author={Ann Author}, title={A Title}, publisher={P}, year=2020}' > "$dir/refs.bib"
printf '%s\n' '\documentclass{article}' '\usepackage[backend=biber]{biblatex}' '\addbibresource{refs.bib}' \
  '\begin{document}' '\cite{k}\printbibliography' '\end{document}' > "$dir/main.tex"
chown -R www-data:www-data "$dir"
compile "$dir" pdflatex main.tex
printf '%s\n' '\documentclass{article}' '\begin{document}' '\cite{k}\bibliographystyle{plain}\bibliography{refs}' \
  '\end{document}' > "$dir/main.tex"
compile "$dir" pdflatex main.tex
if ! grep -qE "^! |undefined" "$dir/output.log" && pdftotext "$dir/output.pdf" - | grep -q "Ann Author"; then
  echo "ok   pdflatex: the references are printed after a change from biblatex to BibTeX"
else
  echo "FAIL pdflatex: no references after a change from biblatex to BibTeX"
  grep -A3 -E "^! " "$dir/output.log" | head -n 20
  tail -n 20 "$dir/build.log"
  status=1
fi

exit $status
