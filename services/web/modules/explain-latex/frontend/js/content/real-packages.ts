// Names of packages in TeX Live 2026 that have a page of the same name on CTAN,
// for packages that the list with explanations does not have
export const REAL_PACKAGES = new Set(
  (
    '12many a4wide a5comb abc abnt abntex2-ufv aboensis abraces abspos ' +
    'abstract academic-paper-abnt academicons accanthis accents accsupp ' +
    'achemso acro acronym acroterm actuarialangle actuarialsymbol addfont ' +
    'addlines adforn adigraph adjmulticol adjustbox adtrees advdate advice ' +
    'ae aeguill aeskwadraat aesupp affilauthor afperpack afthesis aguplus ' +
    'aidisclose akktex akshar alchemist alertmessage alfaslabone alg algobox ' +
    'algolrevived algorithm2e algorithmicx algorithmlite algpseudocodex ' +
    'algxpar aliascnt aligned-overset allrunes almendra alnumsec alterqcm ' +
    'altfont altsubsup amsaddr amscdx amsfonts amsmath amsrefs andika ' +
    'animate animategif annee-scolaire annotate-equations anonchap ' +
    'anonymous-acm answers antanilipsum anyfontsize anysize apacite appendix ' +
    'appendixnumberbeamer apptools apxproof arabi-add arabicfront arabtex ' +
    'arabtex-granada arcs arcs2 arev argumentation arimo arraycols arraysort ' +
    'arsclassica arsenal arsenal-math arydshln asaetr asapsym ascii-emoticon ' +
    'asciilist ascmac askinclude askmaps aspen assoccnt association-matrix ' +
    'asternote asyfig atableau atenddvi atendofenv atkinson atomicreactions ' +
    'attachfile attachfile2 atveryend aurical aurl authoraftertitle ' +
    'authorarchive authorindex auto-pst-pdf auto-pst-pdf-lua autoaffil ' +
    'autoarea autobreak autofancyhdr autonum autopdf auxhook avremu ' +
    'awesomebox axessibility axodraw2 babelbib babelbidi background backnaur ' +
    'backref bahaistar bangla barcodes bardiag bashful basicarith ' +
    'baskervillef basque-date bbding bbold bboldx bchart bclogo ' +
    'beamer-reveal beamer-varbox beamerappendixnote beameraudience ' +
    'beamercolorthemeowl beamerposter beamersubframe ' +
    'beamertheme-bilkent-econ beamertheme-geode beamertheme-light ' +
    'beamertheme-niederrhein beamerthemelalic beamerthemenirma beamertools ' +
    'bearwear begingreek begriff bera betababel beton beuron bewerbung ' +
    'bez123 bguq bib2qr bibarts bibcop biblatex biblatex-abs-annote ' +
    'biblatex-anonymous biblatex-apa-zh biblatex-archaeology biblatex-asa ' +
    'biblatex-bookinarticle biblatex-chicago biblatex-cv biblatex-greifswald ' +
    'biblatex-license biblatex-ms biblatex-multiple-dm ' +
    'biblatex-opcit-booktitle biblatex-readbbl biblatex-shortfields ' +
    'biblatex-source-division biblatex-true-citepages-omit biblatex2bibitem ' +
    'bibleref bibleref-french bibleref-german bibleref-lds bibleref-mouth ' +
    'bibleref-parse bibleref-sbl bibletext biblist bibstyles-ru bibtopic ' +
    'bibtopicprefix bibunits bidi bigfoot bigints bilingualpages binarytree ' +
    'binomexp biocon bitpattern bitter bizcard blindtext blkarray ' +
    'blochsphere block bloques blowup blox bnumexpr bodegraph bodeplot bohr ' +
    'boisik boites bold-extra boldtensors bondgraph bondgraphs bonum-otf ' +
    'book-of-common-prayer booklet bookmark booktabs booktabstabular boolalg ' +
    'boolexpr bootstrapicons bophook boustrophedon boxedminipage boxhandler ' +
    'bpchem bracealign bracketkey braids braille braket brandeis-problemset ' +
    'brandstyler breakcites breakurl bredzenie breqn bropd broydensolve ' +
    'bubblesort bullcntr bussproofs bussproofs-colorful bussproofs-extra ' +
    'bxbase bxcalc bxcjkjatype bxcoloremoji bxdpx-beamer bxdvidriver bxeepic ' +
    'bxenclose bxghost bxjaholiday bxjalipsum bxjaprnind bxjatoucs bxnewfont ' +
    'bxorigcapt bxpapersize bxpdfver bxtexlogo bxwareki byo-twemojis byrne ' +
    'bytefield cabin cachepic cahierprof caladea calcage calctab calculation ' +
    'calculator calculatoritems calendar-grid callout-itembox callouts ' +
    'callouts-box calrsfs cals cancel canoniclayout cantarell capt-of ' +
    'captcont captdef caption carbohydrates cardgame carlito carom-billiards ' +
    'cartonaugh cascade cascadia-code cascadiamono-otf cases ' +
    'catchfilebetweentags catechis catoptions catppuccinpalette causalmodels ' +
    'causets ccaption ccfonts ccicons cclicenses ccool cdcmd cell cellprops ' +
    'cellspace censor centeredline centerlastline cesenaexam cfr-lm ' +
    'changebar changelayout changelog changepage changes chappg ' +
    'chapterfolder char2path chatui chbibref checkend checklistings ' +
    'chemarrow chemcompounds chemcono chemexec chemformula chemformula-ru ' +
    'chemgreek chemidentifier chemmacros chemnum chemobabel chempid ' +
    'chemplants chemschemex chemsec chemstyle cherokee chess chessboard ' +
    'chessfss chet chextras chhaya chicago chifoot chinesechess chkfloat ' +
    'chklref chngcntr chordbars chordbox chronology chronos ' +
    'chs-physics-report chscite churchslavonic chuushaku cinzel circ ' +
    'circledsteps circledtext circuitikz circularglyphs cistercian ' +
    'citation-style-language cite citeall citeref citeright cjhebrew clara ' +
    'classics classicthesis classpack clawxiv cleanthesis clefval cleveref ' +
    'cleveref-forward cleveref-icelandic cleveref-usedon clicks clipboard ' +
    'clistmap clock clojure-pamphlet clrdblpg clrscode clrscode3e clrstrip ' +
    'cmap cmathbb cmbright cmdstring cmdtrack cmgraded cmll cmpj cmsd cmsrb ' +
    'cmtiup cmupint cnltx cntformats cntperchap cochineal codeanatomy ' +
    'codebox codedescribe codehigh codemwe codepage codesection ' +
    'codicefiscaleitaliano coelacanth coffeestains collargs collcell ' +
    'collectbox collref colophon color-edits colorblind colordoc ' +
    'coloredbelts coloredtheorem colorframed colorinfo coloring colorist ' +
    'colorspace colortbl colorwav colorweb colourchange combelow ' +
    'combgames-symbols combgames-tikz combinedgraphics comfortaa comicneue ' +
    'comma commalists-tools commath commedit comment commonunicode ' +
    'commutative-diagrams compactbib competences complexity ' +
    'complexpolylongdiv concepts concmath concmath-otf concrete-vec ' +
    'constants conteq continue contour contracard contract conv-xkv ' +
    'convert-jpfonts cooking cooking-units cookingsymbols cool coolfn ' +
    'coollist coolstr coolthms cooltooltips coop-writing coordsys copyedit ' +
    'copyrightbox cora-macs corasdiagram correctmathalign coseoul ' +
    'couleurs-fr count1to counterz countriesofeurope counttexruns courierten ' +
    'covington cprotect cprotectinside cquthesis crbox create-theorem ' +
    'crefthe crimson crop crossreference crossreftools crosswrd crumbs ' +
    'cryptocode csquotes css-colors cssyntax csthm csvmerge csvsimple ctable ' +
    'ctex ctib cuisine culmus cuprum currency currfile currvita curve2e ' +
    'curves customdice customenvs cutwin cvss cyber cybercic cyklop ' +
    'dantelogo darkmode dashbox dashrule dashrulex dashundergaps dataref ' +
    'datatool datax dateiliste datemultical datenumber datetime datetime2 ' +
    'datetime2-en-fulltext datetime2-it-fulltext dblfloatfix dbshow ' +
    'ddphonism debate decimal decimalcomma decision-table decorule ' +
    'defoldfonts dejavu dejavu-otf delim delimseasy delimset delimtxt ' +
    'democodetools denisbdoc derivative dhua diadia diagbox diagmac2 ' +
    'diagnose dichokey dictsym didactic didec diffcoeff digiconfigs dijkstra ' +
    'dimnum dinbrief dingbat directory dirtreex dirtytalk ditaa dk-bib ' +
    'dnaseq dnsrecord docext doclicense docmfp docmute docshots doctools ' +
    'documentation docutils doi doibanner doipubmed domitian doodle-icons ' +
    'dot2texi dotlessi dotseqn dottex download dox dozenal dpfloat dprogress ' +
    'drac draftcopy draftfigure draftwatermark dramatist drawmatrix ' +
    'drawstack drm droid drs dsptricks dsserif dtxdescribe ducksay ' +
    'duckuments duotenzor dutchcal dvgloss dynamicnumber dynblocks ' +
    'dynkin-diagrams dyntree ean13isbn easter easy easy-todo easyfig ' +
    'easyfloats easyformat easylist ebezier ebgaramond ebgaramond-maths ' +
    'ebook ebproof ecclesiastic ecgdraw ecltree eco econlipsum econometrics ' +
    'ed edfnotes edichokey edmargin edmaths eemeir eepic efbox egameps ' +
    'egpeirce egplot ehhline eigo ekaia eledform eledmac elements ellipse ' +
    'ellipsis elmath elocalloc elzcards emarks embedall embrac emf emo emoji ' +
    'emotion emp emptypage encxvlna endfloat endheads endiagram endnotes ' +
    'endnotes-hy endnotesj endofproofwd engpron engrec engtlc enigma enotez ' +
    'ensps-colorscheme enumext enumitem enumitem-zref enumsub envbig ' +
    'envelope-letter enverb environ envlab eolang epcqrcode epigrafica ' +
    'epigraph epigraph-keys epiolmec epsdice epspdfconversion eq-pin2corr ' +
    'eqell eqexpl eqlist eqnalign eqname eqnarray eqnlines eqnnumwarn ' +
    'eqparbox erewhon errata erw-l3 esami esdiff esindex esint esk eso-pic ' +
    'esrelation essaykit esvect etaremune etextools ethiop etl etoc etoolbox ' +
    'etsvthor euclidean-lattice euclideangeometry euflag eukdate euler ' +
    'euler-math eulerpx eulervm eurion euro euromoney eurosym everyhook ' +
    'everypage everysel everyshi exam-ltr exam-randomizechoices exam-rtl ' +
    'example examplep exceltex excludeonly exercise exercisebank ' +
    'exercisepoints exercises exercisesheets exesheet exframe exp-testopt ' +
    'expdlist expex-glossonly export exsheets exsol extarrows extpfeil ' +
    'extract extsizes ezedits fadingimage fail-fast faktor familytree ' +
    'fancybox fancyhdr fancylabel fancynum fancypar fancyqr fancyref ' +
    'fancytabs fancytooltips fancyvrb fantasquesansmono-otf fariscovernew ' +
    'fascicules fast-diagram fbb fbox fcltxdoc fcolumn fddiagram fdsymbol ' +
    'fetamont fetchcls feupphdteses fewerfloatpages feyn feynmp-auto ffcode ' +
    'fge fgruler fifo-stack figbib figchild figput figsize figureversions ' +
    'filecontents filecontentsdef filedate filehook filemod fillpages ' +
    'fillwith fink finstrut firamath-otf firstindexletter fistrum fitbox ' +
    'fitch fix2col fixcmex fixdif fixfoot fixltxhyph fixmath fixme ' +
    'fixmetodonotes fixtounicode fjodor flabels flagderiv flashmovie ' +
    'flexipage flipbook flippdf float floatbytocbasic floatflt floatrow ' +
    'floatrowbytocbasic florilegium flowchart flowfram fmp fmtcount fn2end ' +
    'fnbreak fncychap fncylab fnpara fnpct fnspe fnumprint fodot foekfont ' +
    'foilhtml folarrow foliono fonetika fontawesome fontawesome5 ' +
    'fontawesome6 fontawesome7 fontawesomescaled fontaxes fontmfizz ' +
    'fonts-arundina fonts-tlwg fontscale fontsetup fontsize fontspec ' +
    'fonttable footbib footmisc footmisx footnotebackref footnotehyper ' +
    'footnotenosplit footnoterange footnpag forarray foreign forest forloop ' +
    'formal-grammar forms16be formular forum fouridx fourier fouriernc ' +
    'fox-listings fp fragoli framed frcursive freealign freemath frege ' +
    'frenchmath fretplot frimurer frontespizio froufrou frpseudocode ' +
    'ftc-notebook ftcap ftnxtra fullblck fullminipage fullwidth functan ' +
    'functional futharksymb fvextra fwlw fxpicture g-brief galois game-icons ' +
    'gamebook gamebooklib gastex gatherenum gauss gb4e gb4e-next gbt7714 ' +
    'gcard gchords gcite gckanbun gelasio gelasiomath gender ' +
    'genealogy-profiles genealogytree genmpage gensymb gentium-otf gentombow ' +
    'geometry germkorr getfiledate getitems getmap gfdl gfsartemisia ' +
    'gfsbaskerville gfsbodoni gfscomplutum gfsdidot gfsneohellenic gfsporson ' +
    'gfssolomos ghab ghsystem gillcm gillius gincltex gindex ginpenc ' +
    'gitfile-info gitinfo gitinfo2 gitlog gitstatus gitver glmatrix ' +
    'globalvals glosmathtools gloss glossaries glossaries-extra gmdoc ' +
    'gmdoc-enhance gmiflink gmp gmutils gmverb gmverse gnuplottex go gotoh ' +
    'grabbox gradbars gradient-text gradientframe grading-scheme grafcet ' +
    'graph-theory-symbol graph35 graphbox graphics graphicscache ' +
    'graphicx-psmin graphicxbox graphicxpsd graphviz grayhints greekdates ' +
    'greektex greektonoi grfext grffile grfpaste grid grid-system gridpapers ' +
    'gridset gridslides grundgesetze gtrcrd gu guitar guitarchordschemes ' +
    'gyoudori hackthefootline hacm hadith halloweenmath hamnosys handin ' +
    'handout handstroke hang hanging hangulmath har2nat hardwrap harmony ' +
    'harpoon harvard harveyballs havannah hawkdraw he-she ' +
    'helmholtz-ellis-ji-notation hep hep-acronym hep-bibliography hep-float ' +
    'hep-font hep-graphic hep-math hep-math-font hep-paper hep-reference ' +
    'hep-text hep-title hepnames hepparticles hepunits here hereapplies ' +
    'heros-otf heuristica hexboard hexdumptikz hexgame hf-tikz hfoldsty ' +
    'hhtensor hicite hideanswer hideproofs highlightlatex highlightx histogr ' +
    'hitszthesis hobete hobsub hopatch horoscop href-ul hrefhide hrlatex ' +
    'huaz hulipsum hustvisual hvarabic hvextern hvfloat hvindex hvlogos ' +
    'hvpygmentex hvqrurl hwemoji hycolor hypcap hypdestopt hypdoc hypdvips ' +
    'hyper hyperbar hypernat hyperref hyperxmp hyphenat ibarra ibrackets ' +
    'icite identkey idxcmds idxlayout ieeepes iexec ifallfalse iffont ' +
    'ifmslide ifmtarg ifnextok ifoddpage ifplatform ifsym ifthenx iitem imac ' +
    'imakeidx impnattypo import import-citation-cff incgraph inconsolata ' +
    'inconsolata-nerd-font index indextools indextra inline-images inlinebib ' +
    'inlinedef inlinegraphicx inlinelabel inputenx inputnormalization ' +
    'inputtrc inspirehep integramme inter interactiveworkbook interfaces ' +
    'interlinear interval intexgral intopdf inversepath invoice invoice2 ' +
    'ionumbers ipaex-type1 ipsum iran-bibtex isodate isomath isonums isopt ' +
    'isorot isosigns isotope isphysicalmath issuulinks istgame itnumpar ' +
    'iwona iwonamath jamtimes jetbrainsmono-otf jiffy jigsaw jkmath jlabels ' +
    'jmb jmsdelim jneurosci jobname-suffix joinbox josefin jpneduenumerate ' +
    'jpnedumathsymbols jslectureplanner jsonparse juliamono jumplines ' +
    'junicode jupynotex juraabbrev jurabib jurarsp jvlisting kalendarium ' +
    'kanban-board kanbun kantlipsum karnaugh-map karnaughmap kblocks ' +
    'kbordermatrix keisennote kerkis keycommand keyfloat keyindex keyparse ' +
    'keyreader keystroke keytheorems keyval2e keyvaltable kinematikz kix ' +
    'knitting knowledge koma-moderncvclassic kpfonts kpfonts-otf ktbox ' +
    'ktv-texdata ku-template kurier kvmap kvoptions kvsetkeys labels ' +
    'labels4easylist labelschanged labyrinth ladder lambdax langnames ' +
    'langsci-avm lapdf lastbib lastpackage lastpage latex-papersize ' +
    'latex2man latex2pydata latexbangla latexbug latexcolors latexdemo ' +
    'latexgit latino-sine-flexione lato layaureo layouts lazylist lccaps lcd ' +
    'lcg leading leadsheets leanify lectureslides ledmac leftidx leftindex ' +
    'leipzig lengthconvert lete-sans-math letltxmacro letterswitharrows ' +
    'lettrine lewis lexend lexikon lexref lgreek lgrmath lhelp libertine ' +
    'libertinegc libertinus libertinus-otf libertinus-type1 libertinust1math ' +
    'libgreek librebaskerville librecaslon librefranklin libris lie-hasse ' +
    'liederbuch liftarm lilyglyphs limap linearregression linegoal lineno ' +
    'linesys ling-macros linguex linguexx linguisticspro linguistix ' +
    'linkedthm linop lipsum lisp-on-tex listbib listing listings ' +
    'listings-ext listingsutf8 listlbls listliketab listofsymbols ' +
    'listparskip litetable liturg liturgy-cw llncsconf lmake locality logbox ' +
    'logicproof logicpuzzle logictools logix logoetalab logpap logreq ' +
    'longdivision longfbox longfigure longnamefilelist longtwocolumn loops ' +
    'lora lpic lplfitch lroundrect lsc lscapeenhanced lstbayes lstfiracode ' +
    'lt3graph lt3rawobjects ltablex ltabptch ltb2bib ltmermaid ltxdockit ' +
    'ltxkeys ltxnew ltxtools lua-tikz3dtools luacolor luatikz ' +
    'lucide-admonitions lucide-icons luwiantype lwarp lxfonts lydtype ' +
    'macrolist macroswap mafr magaz magicthegathering magicwatermark mahjong ' +
    'mahjonggame mailing mailmerge makebarcode makebase makebox makecell ' +
    'makecmds makeglos makegobbler makeplot maker makerobust makeshape ' +
    'malagasy-numberwords mandi manfnt manuscript manyind marathi marcellus ' +
    'margbib marginfit marginfix marginnote maritime markdown marvosym matc3 ' +
    'matchedsplit math-operator math-shorthandz mathador mathaidisclose ' +
    'mathalpha mathastext mathbb-one mathcommand mathcomp mathdesign ' +
    'mathexam mathfam256 mathfixs mathfont mathformule mathgreeks mathpartir ' +
    'mathpunctspace mathsemantics mathspic mathtools matlab-prettifier ' +
    'matrixdiagrams mattens mayanumber maybemath maze mcaption mceinleger ' +
    'mcexam mcite mciteplus mdframed mdputu mdsymbol mecaso media4svg media9 ' +
    'medmath membranecomputing memexsupp memoize memoize-ext memory ' +
    'memorygraphs menu menucard menukeys mercatormap merriweather ' +
    'messagepassing metacapture metalogo metalogox metaphor metastr method ' +
    'metre metrix metsymb mfb-oldstyle mfirstuc mflogo mfpic4ode mftinc ' +
    'mgltex mhchem mhequ mi-solns miama microtype midpage milestonetimeline ' +
    'miller milsymb mindflow minibox minidocument minimalist ' +
    'minipage-marginpar miniplot minitoc minorrevision minted minted-code ' +
    'mintspirit minutes mismath missaali mlist mlmodern mltex mmap mnotes ' +
    'modernclassnotes modernnewspaper modernruler moderntimeline modiagram ' +
    'modref modroman modular mohelper monaspace-otf monofill montserrat ' +
    'moodle moreenum morefloats moremath moresize moreverb morewrites ' +
    'morisawa morse-simple mousik movement-arrows movie15 mparhack ' +
    'mpformulation mpgraphics mpostinl msc msg mslapa mtgreek multi-sudoku ' +
    'multiaudience multibbl multibib multibibliography multicap multicolrule ' +
    'multicoltab multidef multido multienv multifootnote multilang ' +
    'multinotes multiobjective multiple-choice multirow multitoc musical ' +
    'musicography musikui musixguit musixtex mwe mweights mxedruli ' +
    'mystyletau na-cover na-fancyborders na-list na-tikzornament ' +
    'na-urmborder nag naive-ebnf nameauth namedtensor nameref namespc natbib ' +
    'natded nath navydocs ncclatex nchairx needspace nehgs-register nestquot ' +
    'neuralnetwork nevelok newcomputermodern newenviron newfile newfloat ' +
    'newpax newpx newspaper newtx newtxsf newtxtt newunicodechar newvbtm ' +
    'newverbs nextpage nfssext-cfr nicefilelist niceframe nicematrix ' +
    'nidanfloat nimsticks ninecolors njuvisual nl-interval nmbib nndraw ' +
    'nnext noconflict nodepthtext noindentafter noitcrul nolbreaks nomencl ' +
    'nomentbl non-decimal-units nonfloat nonumonpart nopageno normalcolor ' +
    'notebeamer notes notes2bib notespages noto notoccite notomath nowidow ' +
    'nox ntheorem nuc nucleardata numberedblock numberpt numbersets numerica ' +
    'numerica-plus numerica-tables numname numnameru numprint numspell ' +
    'nunito nycbullets ocg-p ocgx ocgx2 octave oddsmath odesandpdes ' +
    'old-arrows oldstyle onedown onlyamsmath opcit open-everyday-symbols ' +
    'opencolor openglyph openmoji opensans oplotsymbl opteng optidef optikz ' +
    'optional options orbitals orcidlink ordinalpt orientation oststud ' +
    'ot-tableau othello othelloboard otibet ou-tma oubraces outline outliner ' +
    'outlines outlining outoruby overarrows overlays overlock overpic ' +
    'pacioli packdoc padcount page-canons pagecolor pagecont pagegrid ' +
    'pagella-otf pagenote pagerange pagesel pageslts panda pangram paper ' +
    'papercdcase papermas paracol paracolrule paralist parallel paramcalc ' +
    'paratype paresse parnotes parrun parselines parskip pas-cours ' +
    'pas-crosswords pas-cv pas-tableur pascaltriangle passopt patchcmd ' +
    'pauldoc pawpict pax pb-diagram pbalance pbox pdf14 pdfannotations ' +
    'pdfcol pdfcolfoot pdfcolmk pdfcomment pdfcprot pdflscape pdfmanagement ' +
    'pdfmarginpar pdfmathaccents pdfoverlay pdfpagediff pdfpages pdfpc ' +
    'pdfpc-movie pdfprivacy pdfrender pdfreview pdfscreen pdfslide pdfsync ' +
    'pdftricks pdftricks2 pdfwin pdfx pegmatch pennstander-otf perfectcut ' +
    'perltex permute persian-calendar pfarrei pfdicons pgf pgf-go ' +
    'pgf-interference pgf-pie pgf-soroban pgf-spectra pgf-umlcd pgf-umlsd ' +
    'pgfgantt pgfkeysearch pgfkeyx pgfmath-xfp pgfmorepages pgfopts ' +
    'pgfornament pgfornament-han pgfplots pgfplots-autonode ' +
    'pgfplotsthemebeamer phaistos phfcc phffullpagefigure phfnote phfparen ' +
    'phfqit phfquotetext phfsvnwatermark phfthm philex phonenumbers phonetic ' +
    'phonrule phosphoricons photo phtitration physconst physics ' +
    'physics-patch physics2 physics3 physketch physunits piano picinpar ' +
    'pict2e pictex2 pictochrono picture pigpen pinlabel pinoutikz pixelart ' +
    'pkginfograb pkgloader pkgmeta pl46-fonts placeins plantslabels plates ' +
    'plautopatch play playcards plex-otf plimsoll pm-isomath pmboxdraw ' +
    'pmdraw pmgraph pmhanguljamo poemscol poetry poetrytex polski ' +
    'polyglossia polyhedra polynom polynomial polyomino polytable postit ' +
    'postnotes powerdot-tuliplab ppt-slides practicalreports precattl ' +
    'prelim2e prerex prettyref prettytok prftree principia printcolormanager ' +
    'printfilelist printlen prisma-flow-diagram proba problib probsoln ' +
    'prodint productbox program programmes-cpge progress progressbar ' +
    'pronunciation proof-at-the-end proofgraph proofread prooftrees ' +
    'properties propositions psbao pseudo pseudocode psfrag psfragx psgo ' +
    'pslatex pspicture pst-2dplot pst-3d pst-3dplot pst-abspos pst-am ' +
    'pst-antiprism pst-arrow pst-asr pst-bar pst-barcode pst-bezier pst-blur ' +
    'pst-bspline pst-calculate pst-calendar pst-chladni pst-cie pst-circ ' +
    'pst-coil pst-contourplot pst-dart pst-dbicons pst-diffraction ' +
    'pst-electricfield pst-electrolysis pst-ellipsoid pst-eps pst-eqhz ' +
    'pst-eucl pst-exa pst-feyn pst-fill pst-fit pst-flags pst-fourbarlinkage ' +
    'pst-fr3d pst-fractal pst-fun pst-func pst-gantt pst-gears pst-geo ' +
    'pst-geometrictools pst-gr3d pst-grad pst-hertz pst-hsb pst-hyperboloid ' +
    'pst-hypertiling pst-infixplot pst-intersect pst-jtree pst-kepler ' +
    'pst-knot pst-labo pst-layout pst-lens pst-light3d pst-lsystem ' +
    'pst-magneticfield pst-marble pst-massspring pst-math pst-mirror ' +
    'pst-moire pst-node pst-nutation pst-ob3d pst-ode pst-optexp pst-optic ' +
    'pst-osci pst-ovl pst-pad pst-pdf pst-pdgr pst-perspective pst-platon ' +
    'pst-plot pst-poker pst-poly pst-pulley pst-qtree pst-rputover ' +
    'pst-rubans pst-shell pst-sigsys pst-slpe pst-solarsystem pst-solides3d ' +
    'pst-soroban pst-spectra pst-spectrum pst-sphericaltrochoid pst-spinner ' +
    'pst-stru pst-text pst-thick pst-titration pst-tools pst-tree pst-turtle ' +
    'pst-tvz pst-uml pst-vehicle pst-venn pst-vowel pstool pstricks ' +
    'pstricks-add pstring ptolemaicastronomy puyotikz pxcjkcat pxfonts ' +
    'pxgreeks pxjodel pxpgfmark pxpgftate pxpic pxtatescale pxufont ' +
    'pygmentex pyjupyter pynotebook python pythonhighlight pythonimmediate ' +
    'pythontex qcircuit qcm qrbill qrcode qrcodetikz qsharp qstest qsymbols ' +
    'qtree quantikz quantum-chemistry-bonn quantumcubemodel quattrocento ' +
    'query-astro quickderivs quickreaction quicktype quiver quiz2socrative ' +
    'quizztex quotchap quoting quotmark quran quran-bn quran-ur qworld ' +
    'ragged2e rainbowbrackets raleway randbild randintlist randomwalk ' +
    'randtext rank-2-roots rbt-mathnotes rccol rcs rcs-multi rcsinfo ' +
    'readarray realboxes realhats realscripts realtranspose rebuttal rec-thy ' +
    'recorder-fingering rectopma recycle refcheck refcount refenums ' +
    'reflectgraphics refstyle regcount regexpatch register ' +
    'register-transfer-level regstats regulatory relatese reledmac relenc ' +
    'relsize reotex repeatindex repltext reptheorem rerunfilecheck ' +
    'rescansync resmes responsive rest-api returntogrid revbadge revquantum ' +
    'rgltxdoc ribbonproofs rigidnotation rit-fonts rmathbr rmpage robotarm ' +
    'roboto robust-externalize robustcommand robustindex rojud romanbar ' +
    'romanbarpagenumber romanneg romannum rorlink rotfloat rotpages roundbox ' +
    'rpgicons rrgtrees rsc rsfso rterface rtkinenc rulerbox runcode russ ' +
    'rutitlepage rviewport rvwrite sa-tikz sacsymb sanitize-umlaut sankey ' +
    'sansmath sansmathaccent sansmathfonts saveenv savefnmark savesym ' +
    'savetrees sblfonts sblidx scale scalebar scalerel scaletextbullet ' +
    'scanpages schedule schemabloc schola-otf scholax schooldocs schule ' +
    'scientific-thesis-cover sclang-prettifier scontents scrambledenvs ' +
    'scratch scratch3 scrdate screenplay-pkg scrhack scripture ' +
    'scrlayer-fancyhdr scrtime scrwfile scsnowman sdrt seasonalletters ' +
    'secdot secnum secretx section sectionbox sectionbreak sectsty seealso ' +
    'selectp selinput semantex semantic semantic-markup seminar semioneside ' +
    'semtex sepfootnotes sepnum seqcalc seqsplit serbian-apostrophe ' +
    'serbian-date-lat serbian-def-cyr serbian-lig sesamanuel sesameseeds ' +
    'sesstime setbuilder setdeck setspace setspaceenhanced sf298 sfg sfmath ' +
    'sgame shadethm shadow shadowtext sharedline shdoc shortmathj shorttoc ' +
    'show2e showcharinbox showdim showexpl showhanmengrid showlabels ' +
    'showtags shuffle sidecap sidenotes sidenotesplus signchart ' +
    'siicusp-abstracts silence sillypage sim-os-menus simplebnf simplecd ' +
    'simpleicons simpleinvoice simplenodes simpleoptics simpler-wick ' +
    'simples-matrices simplesystemtex simplewick simplex sistyle sitem ' +
    'siunitx skak skb skeldoc skeycommand skeyval skills skmath skull ' +
    'slantsc smalltableof smart-eqn smartdiagram smartnotes smartref ' +
    'smartunits smileghost snapshot snaptodo sneaker snotez songbook ' +
    'songproj songs soulpos soup sourcecodepro sourcesans sourceserif ' +
    'spacingtricks spalign spark-otf sparklines spath3 spbmark spectral ' +
    'spectralsequences spelatex sphack splentinex splitbib spot spotcolor ' +
    'spotxcolor spreadtab spverbatim srbook-mem srbtiks srcltx ' +
    'srdp-mathematik sseq stack stackengine standalone standardsectioning ' +
    'stanli starfont starray statementsp statex statex2 statistics statistik ' +
    'statmath statusstamp staves stdclsdv stdpage stealcaps steinmetz step ' +
    'stex stix stmaryrd stocksize storebox storecmd strands string-diagrams ' +
    'stringstrings structmech struktex stubs studenthandouts styledcmd ' +
    'styleitems suanpan-l3 subcaptionlite subdepth subdocs subeqn ' +
    'subeqnarray subfig subfigmat subfigure subfiles subfloat substances ' +
    'substnote substr subsupscripts subtext sudoku sunpath superiors ' +
    'supertabular suppose susy svg svg-animate svgcolor svn svn-multi ' +
    'svn-prov svninfo svrsymbols swfigure swimgraf switch swungdash ' +
    'syllogism symbats3 synproof syntaxdi synthslant syntrace synttree ' +
    't-angles tabfigures table-fct tablefootnote tableof tablericons ' +
    'tablists tablor tabls tablvar tabstackengine tabu tabular2 ' +
    'tabularborder tabularcalc tabularew tabularht tabularray ' +
    'tabularray-abnt tabulary tabvar tagging tagpair tagpdf talkpal ' +
    'tamu-talk tangocolors tasks tblr-extras tcbpagefootnote tcldoc ' +
    'tcolorbox tdclock tdsfrmath technics ted telprint templatetools tempora ' +
    'temporal-logic tengwarscript tensind tensor tensormatrix tensorstyles ' +
    'termcal termcal-de termes-otf terminalcode terminaltrees termlist ' +
    'termsim testhyphens testidx teubner tex-label tex-locale tex4ebook ' +
    'texchanges texilikechaps texilikecover texlogos texmate texments ' +
    'texnegar texosquery texpower texshade texsurgery textcase textcsc ' +
    'textdate textfit textglos textgreek textopo textpos textualicomma texvc ' +
    'tfrupee thaienum thaispec thalie thematicpuzzle theoremref ' +
    'thermodynamics thinsp thmbox thmtools threadcol threeparttable ' +
    'threeparttablex thuaslogos thumb thumbs thumby ticket ticollege ' +
    'tictactoe tidyres tikz-3dplot tikz-among-us tikz-bagua tikz-catan ' +
    'tikz-cd tikz-chemlab tikz-cookingsymbols tikz-decofonts tikz-dependency ' +
    'tikz-dimline tikz-feynhand tikz-feynman tikz-imagelabels tikz-inet ' +
    'tikz-lake-fig tikz-layers tikz-mirror-lens tikz-network tikz-opm ' +
    'tikz-osci tikz-page tikz-palattice tikz-qtree tikz-sections ' +
    'tikz-shields tikz-tensor-networks tikz-timing tikz-trackschematic ' +
    'tikz-triminos tikz-truchet tikz-umld tikz2d-fr tikz3d-fr ' +
    'tikzbrickfigurines tikzbricks tikzcalendarnotes tikzcodeblocks ' +
    'tikzdotncross tikzducks tikzfill tikzfins tikzfxgraph tikzinclude ' +
    'tikzlings tikzmarmots tikzorbital tikzpagenodes tikzpeople tikzpfeile ' +
    'tikzphysics tikzpingus tikzpizza tikzquads tikzquests tikzscale ' +
    'tikzsymbols tikzviolinplots tile-graphic timbreicmc timechart timeop ' +
    'timing-diagrams tinos tipauni tipfr tiscreen titlecaps titlefoot ' +
    'titlepic titleref titlesec titling tkz-base tkz-berge tkz-bernoulli ' +
    'tkz-elements tkz-euclide tkz-fct tkz-fn tkz-graph tkz-grapheur ' +
    'tkz-interval tkz-orm tkz-tab tkzexample to-be-determined tocbibind ' +
    'tocdata tocloft tocvsec2 todo todonotes tokenizer tokglobalstack ' +
    'tokgroupmark tonevalue toolbox topfloat topiclongtable toptesi ' +
    'totalcount totcount totpages tpslifonts tqft tracklang ' +
    'traffic-light-protocol trainmap trajan tram tramlines transition-metals ' +
    'translations translator transparent tree-dvips trfsigns trimspaces ' +
    'trivfloat trsym truncate tsemlines tucv turabian-formatting turnstile ' +
    'turnthepage twemojis twoup twoxtwogame txfonts txfontsb txgreeks ' +
    'txuprcal type1cm typed-checklist typeface typehtml typicons typoaid ' +
    'typog typogrid tzplot uassign ucharcat ucs udepcolor uebungsblatt ' +
    'uhrzeit uiucthesis ullrcorners ulqda uml umlaute umoline ' +
    'undar-digitacion underlin underoverlap underscore undolabl ' +
    'uni-titlepage unicode-alphabets unicode-math unicode-math-input ' +
    'unicodefonttable unifront unipersian unisc units unitsdef universalis ' +
    'unravel unswcover uowthesistitlepage updatemarks uppunctlm upquote uri ' +
    'url urwchancal usebib useclass user-persona ushort uspace utf8add ' +
    'utfsym uvaletter uvlhighlight uwa-colours uwa-letterhead vardadieniai ' +
    'variablelm varindex varsfromjobname varwidth vcell vdmlisting ' +
    'vectorlogos venndiagram verbasef verbatimbox verbatimcopy verbdef ' +
    'verbments verifiche verifycommand verse version versions versonotes ' +
    'vertbars vexillology vgrid vhistory vmargin vntex volumes vpe vruler ' +
    'vscodeicons vtable vwcol wallpaper wargame warning warpcol wasysym ' +
    'weiqi wheelchart widetable widows-and-orphans windycity wiseref ' +
    'withargs wordcloud wordle wordlike worksheet worldflags wrapfig ' +
    'wrapfig2 wrapstuff wtref xargs xassoccnt xbmks xcite xcntperchap xcolor ' +
    'xcolor-material xcolor-solarized xcomment xcookybooky xcpdftips ' +
    'xecyrmongolian xellipsis xepersian xfakebold xfor xfrac xgreek xhfill ' +
    'xifthen xindex xint-regression xistercian xjyutping xkcdcolors xkeymask ' +
    'xkeyval xlistings xltabular xmeaning xmpincl xnewcommand xoptarg xpatch ' +
    'xpeek xpeekahead xpiano xpicture xpinyin xprintlen xpunctuate xq ' +
    'xreview xsavebox xsim xsipa xskak xstacks xstix2 xtab xurl xwatermark ' +
    'xyling xymtex xytree yagusylo ydoc yfonts yfonts-otf yhmath yplan ' +
    'yquant ysabeau ytableau zebra zed-csp zennote zhlineskip zhlipsum ' +
    'zhnumber ziffer zlmtt zref zref-check zref-clever zref-vario zugferd ' +
    'zwgetfdate zwpagelayout zx-calculus zxjafbfont zxjafont zxjatype'
  ).split(' ')
)
