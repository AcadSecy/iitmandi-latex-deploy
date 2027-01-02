export type PackageInfo = {
  name: string
  what: string
  /**
   * What a project uses of it: \commands and {environments}. A project that
   * has none of these seems not to need the package. Left out for packages
   * that work by themselves.
   */
  uses?: string
  tip?: string
}

const p = (
  name: string,
  what: string,
  uses?: string,
  tip?: string
): PackageInfo => ({ name, what, uses, tip })

export const PACKAGES: PackageInfo[] = [
  // ---- letters and languages ----
  p(
    'inputenc',
    'Says how the letters of the file are stored.',
    undefined,
    'Since 2018 LaTeX expects utf8 by itself, so this line does no harm and is not needed.'
  ),
  p(
    'fontenc',
    'Chooses how the letters of the fonts are numbered. With T1, words with accents can be broken and copied from the PDF.',
    undefined,
    'With XeLaTeX or LuaLaTeX it is not needed.'
  ),
  p(
    'babel',
    'Sets the language: words such as Figure and Contents, and where words are broken.'
  ),
  p('polyglossia', 'Sets the language for XeLaTeX and LuaLaTeX.'),
  p(
    'csquotes',
    'Prints quotation marks that fit the language.',
    '\\enquote \\textquote \\blockquote \\foreignquote \\MakeOuterQuote \\blockcquote \\textcquote {displayquote}',
    'biblatex likes to have it too.'
  ),
  p(
    'fontspec',
    'Lets XeLaTeX and LuaLaTeX use any font.',
    undefined,
    'It does not work with pdfLaTeX.'
  ),
  p(
    'lmodern',
    'Uses the Latin Modern letters, which look like the usual ones and are smooth on the screen.'
  ),
  p('mathptmx', 'Uses Times letters for text and formulas.'),
  p(
    'times',
    'Uses Times letters for the text, but not for formulas.',
    undefined,
    'mathptmx or newtxtext with newtxmath change the formulas too.'
  ),
  p('newtxtext', 'Uses Times letters for the text.'),
  p('newtxmath', 'Uses letters for formulas that fit Times.'),
  p('helvet', 'Uses Helvetica letters for text without small feet.'),
  p('courier', 'Uses Courier letters for typewriter text.'),
  p('palatino', 'Uses Palatino letters for the text.'),
  p('mathpazo', 'Uses Palatino letters for text and formulas.'),
  p(
    'microtype',
    'Makes tiny changes to letters and spaces, so that lines look more even and fewer words are broken.'
  ),
  p(
    'textcomp',
    'Adds signs such as the degree sign.',
    undefined,
    'These signs are in LaTeX itself since 2020.'
  ),
  p(
    'ulem',
    'Draws lines under or through words, also over several lines.',
    '\\uline \\uuline \\uwave \\sout \\xout \\dashuline \\dotuline',
    'It turns \\emph into underlined text. \\usepackage[normalem]{ulem} keeps the italics.'
  ),
  p(
    'soul',
    'Marks text like with a pen, strikes it out or spaces the letters.',
    '\\hl \\st \\ul \\so \\caps \\sethlcolor \\setstcolor'
  ),
  p('xspace', 'Adds the missing space after your own commands.', '\\xspace'),
  p(
    'fontawesome5',
    'Prints small pictures, such as an envelope or a telephone.',
    '\\fa[A-Z][a-zA-Z]* \\faIcon'
  ),
  p(
    'fontawesome',
    'Prints small pictures, such as an envelope or a telephone.',
    '\\fa[A-Z][a-zA-Z]* \\faicon'
  ),
  p(
    'pifont',
    'Prints signs such as ticks and hands.',
    '\\ding \\dingfill \\dingline {dinglist} {dingautolist}'
  ),
  p('marvosym', 'Prints many small signs.'),

  // ---- the page ----
  p('geometry', 'Sets the margins and the size of the page.'),
  p(
    'fancyhdr',
    'Sets what stands at the top and the foot of each page.',
    '\\fancyhead \\fancyfoot \\fancyhf \\lhead \\chead \\rhead \\lfoot \\cfoot \\rfoot \\fancypagestyle \\pagestyle\\{fancy\\} \\thispagestyle\\{fancy\\}',
    'Nothing changes until \\pagestyle{fancy}.'
  ),
  p(
    'setspace',
    'Changes the space between lines.',
    '\\onehalfspacing \\doublespacing \\singlespacing \\setstretch {spacing} {singlespace} {onehalfspace} {doublespace}'
  ),
  p('parskip', 'Puts space between paragraphs and starts them at the margin.'),
  p('indentfirst', 'Moves the first line of a section to the right too.'),
  p(
    'titlesec',
    'Changes how headings look.',
    '\\titleformat \\titlespacing \\titlelabel \\titleclass \\newpagestyle'
  ),
  p(
    'titletoc',
    'Changes how the table of contents looks.',
    '\\titlecontents \\dottedcontents \\startcontents'
  ),
  p(
    'tocloft',
    'Changes how the table of contents and the lists of figures look.',
    '\\cft[a-zA-Z]+ \\newlistof \\tocloftpagestyle'
  ),
  p('tocbibind', 'Puts the references and the lists in the table of contents.'),
  p('multicol', 'Sets text in several columns.', '{multicols} {multicols\\*}'),
  p(
    'lscape',
    'Turns single pages to the side.',
    '{landscape}',
    'pdflscape also turns the page on the screen.'
  ),
  p(
    'pdflscape',
    'Turns single pages to the side, also on the screen.',
    '{landscape}'
  ),
  p(
    'rotating',
    'Turns figures, tables and text.',
    '{sidewaysfigure} {sidewaystable} {sideways} {turn} {rotate} {sidewaysfigure\\*} {sidewaystable\\*}'
  ),
  p(
    'pdfpages',
    'Puts pages of another PDF in the document.',
    '\\includepdf \\includepdfmerge'
  ),
  p(
    'lastpage',
    'Knows the number of the last page, for "Page 2 of 9".',
    '\\pageref\\*?\\{LastPage\\} \\lastpage'
  ),
  p(
    'appendix',
    'Gives more control over appendices.',
    '{appendices} {subappendices} \\appendixpage \\addappheadtotoc'
  ),
  p('draftwatermark', 'Prints a large grey word behind each page.'),
  p(
    'eso-pic',
    'Puts pictures or text behind pages.',
    '\\AddToShipoutPicture \\AddToShipoutPictureBG \\AddToShipoutPictureFG \\ClearShipoutPicture'
  ),
  p('background', 'Puts a picture or text behind each page.'),
  p(
    'lineno',
    'Numbers the lines of the text.',
    '\\linenumbers \\modulolinenumbers \\pagewiselinenumbers \\runninglinenumbers {linenumbers}'
  ),
  p(
    'fullpage',
    'Makes the margins narrow.',
    undefined,
    'geometry does the same and lets you choose the size.'
  ),
  p(
    'a4wide',
    'Makes the text wider on A4 paper.',
    undefined,
    'It is old. geometry does this better.'
  ),

  // ---- figures and tables ----
  p(
    'graphicx',
    'Shows pictures, and turns or resizes things.',
    '\\includegraphics \\resizebox \\scalebox \\rotatebox \\reflectbox \\graphicspath'
  ),
  p(
    'graphics',
    'Shows pictures.',
    '\\includegraphics \\resizebox \\scalebox \\rotatebox \\reflectbox \\graphicspath',
    'graphicx does the same with easier options.'
  ),
  p(
    'epsfig',
    'An old way to show pictures.',
    '\\epsfig \\psfig \\includegraphics',
    'Use graphicx instead.'
  ),
  p(
    'epstopdf',
    'Turns EPS pictures into PDF, so that pdfLaTeX can show them.',
    undefined,
    'graphicx does this by itself today.'
  ),
  p(
    'float',
    'Adds [H], which keeps a figure exactly here, and new kinds of figures.',
    '[[][a-z!]*H[a-z!]*(?=]) \\newfloat \\floatstyle \\restylefloat \\floatplacement'
  ),
  p(
    'placeins',
    'Keeps figures from moving into the next section.',
    '\\FloatBarrier',
    'With the option section it works by itself.'
  ),
  p(
    'caption',
    'Changes how captions look.',
    '\\captionsetup \\captionof \\DeclareCaption[A-Za-z]+ \\ContinuedFloat \\caption\\*'
  ),
  p(
    'subcaption',
    'Puts several pictures in one figure, each with its letter.',
    '{subfigure} {subtable} {subcaptionblock} {subcaptiongroup} \\subcaptionbox \\subcaption \\subfloat \\subref \\phantomsubcaption'
  ),
  p(
    'subfig',
    'Puts several pictures in one figure, each with its letter.',
    '\\subfloat \\subref \\captionsetup',
    'subcaption is the newer choice.'
  ),
  p(
    'subfigure',
    'An old way to put several pictures in one figure.',
    '\\subfigure \\subtable',
    'Use subcaption instead.'
  ),
  p(
    'wrapfig',
    'Lets text run around a figure.',
    '{wrapfigure} {wraptable} {wrapfloat}'
  ),
  p(
    'wrapfig2',
    'Lets text run around a figure.',
    '{wrapfigure} {wraptable} {wraptext}'
  ),
  p('sidecap', 'Puts captions beside figures.', '{SCfigure} {SCtable}'),
  p(
    'booktabs',
    'Draws fine lines for tables.',
    '\\toprule \\midrule \\bottomrule \\cmidrule \\addlinespace \\specialrule'
  ),
  p(
    'multirow',
    'Makes cells of a table that are several rows high.',
    '\\multirow'
  ),
  p(
    'array',
    'Adds more kinds of columns for tables.',
    '\\newcolumntype \\arraybackslash \\extrarowheight \\firsthline \\lasthline [>]\\{ [<]\\{ m\\{',
    'tabularx and other packages load it by themselves.'
  ),
  p('tabularx', 'Makes tables with a chosen width.', '{tabularx} {xltabular}'),
  p(
    'tabulary',
    'Makes tables with a chosen width and fitting columns.',
    '{tabulary}'
  ),
  p(
    'tabularray',
    'Makes tables in a new and flexible way.',
    '{tblr} {longtblr} {talltblr} {booktabs} \\SetTbl[A-Za-z]+'
  ),
  p('longtable', 'Makes tables that go on over several pages.', '{longtable}'),
  p(
    'threeparttable',
    'Puts notes under a table.',
    '{threeparttable} {tablenotes} \\tnote'
  ),
  p(
    'makecell',
    'Breaks lines inside a cell of a table.',
    '\\makecell \\thead \\Xhline \\Xcline \\diaghead \\rothead'
  ),
  p(
    'colortbl',
    'Colours the cells of tables.',
    '\\rowcolor \\cellcolor \\columncolor \\arrayrulecolor'
  ),
  p('diagbox', 'Draws a line across the corner of a table.', '\\diagbox'),
  p(
    'siunitx',
    'Prints numbers with units, and lines numbers up in tables.',
    '\\SI \\si \\qty \\unit \\num \\ang \\SIrange \\qtyrange \\numrange \\SIlist \\qtylist \\numlist \\sisetup \\DeclareSIUnit \\tablenum \\begin\\{(?:tabular|tabularx|longtable)[^\\n]*S'
  ),
  p(
    'adjustbox',
    'Resizes, crops and places boxes.',
    '\\adjustbox \\adjincludegraphics {adjustbox} \\maxsizebox \\minsizebox valign= max'
  ),
  p(
    'xcolor',
    'Adds colours.',
    '\\textcolor \\color \\colorbox \\fcolorbox \\definecolor \\colorlet \\pagecolor \\rowcolors? \\cellcolor \\columncolor \\definecolorset colback colframe color= ![0-9]'
  ),
  p(
    'color',
    'Adds colours.',
    '\\textcolor \\color \\colorbox \\fcolorbox \\definecolor \\pagecolor',
    'xcolor does the same and more.'
  ),

  // ---- mathematics ----
  p(
    'amsmath',
    'Adds the best tools for formulas, such as align, cases and matrices.',
    '\\[dt]?frac \\d?binom \\text \\eqref \\operatorname \\DeclareMathOperator \\boldsymbol \\iint \\iiint \\tag \\notag \\intertext \\overset \\underset \\numberwithin \\substack \\xrightarrow \\xleftarrow \\implies \\dots[a-z] \\lvert \\lVert \\pmod {align\\*?} {aligned} {alignat\\*?} {gather\\*?} {gathered} {multline\\*?} {split} {cases} {[pbvBV]?matrix} {smallmatrix} {subequations} {equation\\*} {flalign\\*?}'
  ),
  p(
    'amssymb',
    'Adds many signs for formulas, and letters such as \\mathbb{R}.',
    undefined,
    'It loads amsfonts by itself.'
  ),
  p(
    'amsfonts',
    'Adds letters such as \\mathbb{R} for formulas.',
    undefined,
    'amssymb loads it by itself.'
  ),
  p(
    'amsthm',
    'Makes theorems and proofs.',
    '\\newtheorem \\theoremstyle {proof} \\qedhere \\swapnumbers \\newtheoremstyle \\qed'
  ),
  p(
    'ntheorem',
    'Makes theorems with many settings.',
    '\\newtheorem \\theoremstyle {proof} \\newshadedtheorem \\newframedtheorem'
  ),
  p(
    'thmtools',
    'Makes theorems with easy settings.',
    '\\declaretheorem \\declaretheoremstyle \\listoftheorems \\newtheorem {restatable}'
  ),
  p(
    'mathtools',
    'Repairs and extends amsmath, which it loads by itself.',
    undefined
  ),
  p('mathrsfs', 'Adds curly capital letters with \\mathscr.', '\\mathscr'),
  p(
    'dsfont',
    'Adds letters with a double line, also the number 1.',
    '\\mathds'
  ),
  p(
    'bbm',
    'Adds letters with a double line, also the number 1.',
    '\\mathbbm \\mathbbmss \\mathbbmtt'
  ),
  p('bm', 'Prints symbols in bold, also Greek letters.', '\\bm \\bmdefine'),
  p(
    'physics',
    'Adds short commands for derivatives, brackets and quantum mechanics.',
    '\\dv \\pdv \\dd \\qty \\abs \\norm \\eval \\bra \\ket \\braket \\ketbra \\expval \\mel \\vb \\va \\vu \\grad \\div \\curl \\laplacian \\comm \\order \\tr \\Tr \\rank \\var \\fdv \\pb \\acomm \\mqty \\[pbvm]mqty \\ip \\op \\cross \\vdot \\Re \\Im \\qq[a-z]* \\sin \\cos \\tan \\exp \\log',
    'It changes \\div and clashes with siunitx, because both have \\qty.'
  ),
  p(
    'braket',
    'Prints the brackets of quantum mechanics.',
    '\\bra \\ket \\braket \\Bra \\Ket \\Braket \\set \\Set'
  ),
  p(
    'cancel',
    'Strikes out parts of a formula.',
    '\\b?cancel \\xcancel \\cancelto'
  ),
  p(
    'esint',
    'Adds more integral signs.',
    '\\o+i+nt \\i+nt \\fint \\sqint \\varo[a-z]+ \\landdown[a-z]+'
  ),
  p('nicefrac', 'Prints small slanted fractions.', '\\nicefrac'),
  p(
    'units',
    'Prints units.',
    '\\unit \\unitfrac \\nicefrac',
    'siunitx is the newer choice.'
  ),
  p(
    'nccmath',
    'Adds sizes between the text and the display size for formulas.',
    '\\mfrac \\medmath \\mbinom \\medint \\medintcorr \\useshortskip {fleqn} {ceqn}'
  ),
  p(
    'unicode-math',
    'Chooses the font of formulas for XeLaTeX and LuaLaTeX.',
    undefined,
    'It does not work with pdfLaTeX.'
  ),
  p(
    'tensor',
    'Places the upper and lower letters of tensors.',
    '\\indices \\tensor \\nuclide'
  ),
  p('mhchem', 'Prints chemical formulas and reactions.', '\\ce \\cee \\cf'),
  p(
    'chemfig',
    'Draws molecules.',
    '\\chemfig \\schemestart \\charge \\Lewis \\chemmove \\setchemfig \\chemname'
  ),

  // ---- lists, boxes and code ----
  p(
    'enumitem',
    'Changes how lists look.',
    '\\setlist \\newlist \\SetLabelAlign \\begin\\{(?:itemize|enumerate|description)\\}\\['
  ),
  p(
    'enumerate',
    'Lets you choose the numbers of a list, such as a) or (i).',
    '\\begin\\{enumerate\\}\\[',
    'enumitem does the same and more.'
  ),
  p(
    'paralist',
    'Makes lists inside a paragraph.',
    '{inparaenum} {compactitem} {compactenum} {asparaenum} {asparaitem} {inparaitem} {compactdesc}'
  ),
  p(
    'framed',
    'Draws frames and coloured backgrounds over several pages.',
    '{framed} {shaded\\*?} {leftbar} {snugshade\\*?} {oframed}'
  ),
  p(
    'mdframed',
    'Draws frames over several pages.',
    '{mdframed} \\mdfsetup \\newmdenv \\mdfdefinestyle \\newmdtheoremenv \\surroundwithmdframed'
  ),
  p(
    'tcolorbox',
    'Makes coloured boxes.',
    '{tcolorbox} \\newtcolorbox \\newtcbox \\tcbox \\newtcbtheorem \\tcbset \\tcbuselibrary {tcblisting} \\newtcblisting \\tcolorboxenvironment \\DeclareTColorBox \\NewTColorBox {tcbraster}'
  ),
  p(
    'listings',
    'Prints program code with colours and line numbers.',
    '{lstlisting} \\lstset \\lstinputlisting \\lstinline \\lstdefine[a-z]+ \\lstnewenvironment'
  ),
  p(
    'minted',
    'Prints program code with colours.',
    '{minted} \\mint \\mintinline \\inputminted \\setminted \\usemintedstyle \\newminted'
  ),
  p(
    'verbatim',
    'Repairs the verbatim environment and adds notes over several lines.',
    '{comment} \\verbatiminput {verbatim}'
  ),
  p(
    'fancyvrb',
    'Prints text as it is typed, with many settings.',
    '{[BL]?Verbatim} \\VerbatimInput \\SaveVerb \\UseVerb \\DefineVerbatimEnvironment \\fvset \\DefineShortVerb'
  ),
  p(
    'comment',
    'Leaves out whole pieces of the text.',
    '{comment} \\includecomment \\excludecomment'
  ),
  p(
    'algorithm',
    'Holds algorithms with a caption, like figures.',
    '{algorithm} \\listofalgorithms'
  ),
  p(
    'algorithmic',
    'Prints the steps of an algorithm with commands such as \\STATE.',
    '{algorithmic}'
  ),
  p(
    'algorithmicx',
    'The base for algpseudocode, which prints the steps of an algorithm.',
    '{algorithmic} \\algnewcommand \\algblock \\algdef'
  ),
  p(
    'algpseudocode',
    'Prints the steps of an algorithm with commands such as \\State.',
    '{algorithmic} \\algnewcommand \\algrenewcommand'
  ),
  p(
    'algorithm2e',
    'Prints algorithms in its own way.',
    '{algorithm\\*?} {procedure} {function} \\SetKw[A-Za-z]* \\SetAlgo[A-Za-z]* \\DontPrintSemicolon'
  ),
  p(
    'todonotes',
    'Puts coloured notes for yourself in the document.',
    '\\todo \\missingfigure \\listoftodos'
  ),
  p('lipsum', 'Prints text without a meaning, to try out a page.', '\\lipsum'),
  p(
    'blindtext',
    'Prints text without a meaning, to try out a page.',
    '\\blindtext \\Blindtext \\blinddocument \\blindlist'
  ),

  // ---- drawings ----
  p(
    'tikz',
    'Makes drawings with commands.',
    '{tikzpicture} \\tikz \\usetikzlibrary \\tikzset {circuitikz} {tikzcd} {axis} \\tikzstyle \\pgf[a-z]+'
  ),
  p(
    'pgfplots',
    'Draws plots of functions and data.',
    '{axis} {semilogxaxis} {semilogyaxis} {loglogaxis} {groupplot} {polaraxis} \\addplot \\addplot3 \\pgfplots[a-z]+',
    'Write \\pgfplotsset{compat=1.18} after it, or older settings are used.'
  ),
  p(
    'circuitikz',
    'Draws electric circuits.',
    '{circuitikz} \\ctikzset \\ctikzsubcircuitdef to\\['
  ),
  p('tikz-cd', 'Draws commutative diagrams.', '{tikzcd}'),
  p('pgfgantt', 'Draws Gantt charts.', '{ganttchart} \\gantt[a-z]+'),
  p('qrcode', 'Prints QR codes.', '\\qrcode \\qrset'),
  p(
    'smartdiagram',
    'Draws ready-made diagrams.',
    '\\smartdiagram \\smartdiagramset \\smartdiagramanimated'
  ),
  p(
    'pstricks',
    'Makes drawings in an old way.',
    '{pspicture\\*?} \\ps[a-z]+',
    'It does not work with pdfLaTeX without help.'
  ),

  // ---- links and references ----
  p(
    'hyperref',
    'Makes links in the PDF: the contents, references and web addresses.',
    undefined,
    'Load it near the end of the packages.'
  ),
  p(
    'url',
    'Prints web addresses that can be broken at the end of a line.',
    '\\url \\path \\urlstyle \\urldef \\Url[A-Z][a-z]+',
    'hyperref loads it by itself.'
  ),
  p(
    'cleveref',
    'Adds the right word to references, such as Figure 2.',
    '\\[cC]ref(?:range)? \\[cC]pageref \\[cC]refname \\crefformat \\label[cC]ref \\namecref \\nameCref \\crefalias \\labelcref \\crefdefaultlabelformat',
    'Load it after hyperref.'
  ),
  p(
    'nameref',
    'Prints the text of a heading instead of its number.',
    '\\[nN]ameref',
    'hyperref loads it by itself.'
  ),
  p(
    'varioref',
    'Adds the page to references where it helps.',
    '\\[vV]ref \\vpageref \\vrefrange \\fullref'
  ),
  p(
    'bookmark',
    'Makes the list of contents beside the PDF better.',
    undefined,
    'Load it after hyperref.'
  ),
  p(
    'natbib',
    'Refers to sources by author and year or by number.',
    '\\[cC]ite[a-zA-Z]* \\setcitestyle \\bibpunct \\bibliography \\bibsep {thebibliography}'
  ),
  p(
    'biblatex',
    'Makes the list of references in a modern way, with the program Biber.',
    undefined,
    'It needs \\addbibresource and \\printbibliography.'
  ),
  p(
    'cite',
    'Sorts and shortens numbers of sources, such as [1-3].',
    '\\cite[a-z]* \\bibliography {thebibliography}'
  ),
  p(
    'glossaries',
    'Makes lists of words and short forms.',
    '\\[gG][lL][sS](?:pl|xtr[a-z]*|first|text|name)? \\newglossaryentry \\newacronym \\printgloss[a-z]+ \\makeglossaries \\printacronyms \\ac[a-z]* \\makenoidxglossaries'
  ),
  p(
    'acronym',
    'Explains short forms at their first use.',
    '\\ac[a-z]* \\Ac[a-z]* {acronym} \\acro[a-z]*'
  ),
  p(
    'nomencl',
    'Makes a list of symbols.',
    '\\nomenclature \\printnomenclature \\makenomenclature'
  ),
  p('makeidx', 'Makes an index.', '\\index \\printindex \\makeindex'),
  p(
    'imakeidx',
    'Makes an index in one run.',
    '\\index \\printindex \\makeindex \\indexsetup'
  ),
  p('footmisc', 'Changes how footnotes look.'),
  p('xr', 'Refers to labels in another document.', '\\externaldocument'),

  // ---- tools ----
  p(
    'ifthen',
    'Lets commands decide between two cases.',
    '\\ifthenelse \\whiledo \\newboolean \\setboolean \\equal \\boolean'
  ),
  p(
    'etoolbox',
    'Adds tools for people who write their own commands.',
    '\\ifdef[a-z]* \\ifundef \\ifbool \\iftoggle \\newtoggle \\toggletrue \\togglefalse \\patchcmd \\[ap]p?to[a-z]* \\pretocmd \\apptocmd \\AtBeginEnvironment \\AtEndEnvironment \\BeforeBeginEnvironment \\AfterEndEnvironment \\newbool \\setbool \\booltrue \\boolfalse \\robustify \\ifstr[a-z]+ \\ifblank \\notblank \\forcsvlist \\docsvlist \\ifnum[a-z]+ \\csdef \\csuse'
  ),
  p(
    'xparse',
    'Makes commands with more kinds of arguments.',
    undefined,
    'LaTeX has this by itself since 2020.'
  ),
  p('calc', 'Lets you calculate with lengths.', undefined),
  p(
    'datetime2',
    'Prints dates and times in many forms.',
    '\\DTM[a-zA-Z]+ \\today'
  ),
  p(
    'import',
    'Reads files from other folders, with their own pictures.',
    '\\(?:sub)?import\\*? \\(?:sub)?includefrom \\(?:sub)?inputfrom'
  ),
  p(
    'subfiles',
    'Lets you compile chapters alone.',
    '\\subfile \\subfileinclude \\subfix'
  ),
  p(
    'standalone',
    'Reads drawings that are files of their own.',
    '\\includestandalone \\input \\include'
  ),
  p(
    'silence',
    'Hides warnings.',
    '\\WarningFilter \\WarningsOff \\ErrorFilter \\ErrorsOff'
  ),
]
