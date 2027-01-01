import type { TFunction } from 'i18next'

/** A small job that has no tool: the lines of LaTeX that do it */
export type HowTo = {
  id: string
  name: string
  /** Other words people search with, separated by commas */
  words: string
  /** Lines for the preamble, before \begin{document} */
  preamble?: string
  /** Lines for the text */
  body?: string
  note?: string
}

const lines = (...text: string[]) => text.join('\n')

export function getHowTos(t: TFunction): HowTo[] {
  return [
    {
      id: 'footnote',
      name: t('toolbox_how_footnote'),
      words: 'foot note, endnote, note at the bottom of the page',
      body: 'This result is new.\\footnote{First shown in 2024.}',
    },
    {
      id: 'contents',
      name: t('toolbox_how_contents'),
      words: 'toc, contents page, index of chapters, list of headings',
      body: '\\tableofcontents',
      note: t('toolbox_how_contents_note'),
    },
    {
      id: 'list-of-figures',
      name: t('toolbox_how_list_of_figures'),
      words: 'list of tables, list of pictures, table of figures',
      body: lines('\\listoffigures', '\\listoftables'),
    },
    {
      id: 'page-numbers',
      name: t('toolbox_how_page_numbers'),
      words: 'page number, number the pages, roman numbers, start page number',
      body: lines(
        '\\pagenumbering{roman} % i, ii, iii',
        '\\pagenumbering{arabic} % 1, 2, 3'
      ),
      note: t('toolbox_how_page_numbers_note'),
    },
    {
      id: 'no-page-number',
      name: t('toolbox_how_no_page_number'),
      words: 'remove page number, hide page number, without page number',
      body: '\\thispagestyle{empty}',
      note: t('toolbox_how_no_page_number_note'),
    },
    {
      id: 'page-x-of-y',
      name: t('toolbox_how_page_x_of_y'),
      words: 'page number of total pages, last page, page count in footer',
      preamble: lines(
        '\\usepackage{fancyhdr, lastpage}',
        '\\pagestyle{fancy}',
        '\\cfoot{Page \\thepage\\ of \\pageref{LastPage}}'
      ),
    },
    {
      id: 'header-footer',
      name: t('toolbox_how_header_footer'),
      words: 'header, footer, top of every page, running title, roll number',
      preamble: lines(
        '\\usepackage{fancyhdr}',
        '\\pagestyle{fancy}',
        '\\lhead{My name}',
        '\\rhead{Roll number}'
      ),
    },
    {
      id: 'landscape',
      name: t('toolbox_how_landscape'),
      words: 'orientation, rotate page, horizontal page, wide page, sideways',
      preamble: '\\usepackage{pdflscape}',
      body: lines(
        '\\begin{landscape}',
        '  A wide table or picture goes here.',
        '\\end{landscape}'
      ),
    },
    {
      id: 'columns',
      name: t('toolbox_how_columns'),
      words: 'two columns, column layout, newspaper, split page',
      preamble: '\\usepackage{multicol}',
      body: lines(
        '\\begin{multicols}{2}',
        '  This text runs in two columns.',
        '\\end{multicols}'
      ),
    },
    {
      id: 'new-page',
      name: t('toolbox_how_new_page'),
      words: 'page break, next page, ctrl enter, blank page',
      body: '\\newpage',
    },
    {
      id: 'watermark',
      name: t('toolbox_how_watermark'),
      words: 'draft, confidential, text behind the page, background text',
      preamble: lines(
        '\\usepackage{draftwatermark}',
        '\\SetWatermarkText{DRAFT}'
      ),
    },
    {
      id: 'line-numbers',
      name: t('toolbox_how_line_numbers'),
      words: 'number the lines, line numbering for review',
      preamble: lines('\\usepackage{lineno}', '\\linenumbers'),
    },
    {
      id: 'title',
      name: t('toolbox_how_title'),
      words: 'cover page, front page, author, name, roll number, date, heading',
      preamble: lines(
        '\\title{My report}',
        '\\author{My name \\\\ Roll number}',
        '\\date{\\today}'
      ),
      body: '\\maketitle',
    },
    {
      id: 'abstract',
      name: t('toolbox_how_abstract'),
      words: 'summary, synopsis',
      body: lines(
        '\\begin{abstract}',
        '  What this report is about.',
        '\\end{abstract}'
      ),
    },
    {
      id: 'headings',
      name: t('toolbox_how_headings'),
      words: 'section, subsection, heading 1, heading style, chapter title',
      body: lines('\\section{Introduction}', '\\subsection{Background}'),
    },
    {
      id: 'plain-heading',
      name: t('toolbox_how_plain_heading'),
      words: 'unnumbered section, remove section number, acknowledgements',
      body: '\\section*{Acknowledgements}',
    },
    {
      id: 'appendix',
      name: t('toolbox_how_appendix'),
      words: 'annexure, extra section at the end',
      body: lines('\\appendix', '\\section{Extra data}'),
    },
    {
      id: 'split-files',
      name: t('toolbox_how_split_files'),
      words: 'include file, chapters in files, many files, input, divide',
      body: '\\input{chapters/introduction}',
      note: t('toolbox_how_split_files_note'),
    },
    {
      id: 'bibliography',
      name: t('toolbox_how_bibliography'),
      words: 'references, works cited, sources, reference list, bibtex',
      body: lines(
        '\\bibliographystyle{plain}',
        '\\bibliography{references} % the file references.bib'
      ),
      note: t('toolbox_how_bibliography_note'),
    },
    {
      id: 'bullets',
      name: t('toolbox_how_bullets'),
      words: 'bullet, bullet points, dots, unordered list, itemize',
      body: lines(
        '\\begin{itemize}',
        '  \\item First point',
        '  \\item Second point',
        '\\end{itemize}'
      ),
    },
    {
      id: 'numbered-list',
      name: t('toolbox_how_numbered_list'),
      words: 'numbering, ordered list, steps, enumerate, 1 2 3',
      body: lines(
        '\\begin{enumerate}',
        '  \\item First step',
        '  \\item Second step',
        '\\end{enumerate}'
      ),
    },
    {
      id: 'lettered-list',
      name: t('toolbox_how_lettered_list'),
      words: 'abc list, letters, question parts, roman list, list style',
      preamble: '\\usepackage{enumitem}',
      body: lines(
        '\\begin{enumerate}[label=(\\alph*)]',
        '  \\item First part',
        '  \\item Second part',
        '\\end{enumerate}'
      ),
    },
    {
      id: 'bold',
      name: t('toolbox_how_bold'),
      words: 'bold text, italics, slanted, emphasis, underlined, ctrl b',
      body: '\\textbf{bold}, \\textit{italic}, \\underline{underlined}',
    },
    {
      id: 'text-size',
      name: t('toolbox_how_text_size'),
      words: 'text size, large text, small text, big words',
      body: '{\\large larger words} and {\\small smaller words}',
      note: t('toolbox_how_text_size_note'),
    },
    {
      id: 'text-color',
      name: t('toolbox_how_text_color'),
      words: 'font color, colour, colored words, red text',
      preamble: '\\usepackage{xcolor}',
      body: '\\textcolor{blue}{These words are blue.}',
    },
    {
      id: 'highlight',
      name: t('toolbox_how_highlight'),
      words: 'highlighter, mark text, yellow marker',
      preamble: '\\usepackage{xcolor, soul}',
      body: '\\hl{These words are marked.}',
    },
    {
      id: 'strikethrough',
      name: t('toolbox_how_strikethrough'),
      words: 'strike through, crossed out, cut text, line through',
      preamble: '\\usepackage[normalem]{ulem}',
      body: '\\sout{old words}',
    },
    {
      id: 'superscript',
      name: t('toolbox_how_superscript'),
      words: 'superscript, subscript, 1st, raised, lowered, small letters',
      body: '1\\textsuperscript{st} place, CO\\textsubscript{2}',
    },
    {
      id: 'center',
      name: t('toolbox_how_center'),
      words: 'center, align, alignment, right align, middle, justify',
      body: lines(
        '\\begin{center}',
        '  In the middle',
        '\\end{center}',
        '\\begin{flushright}',
        '  On the right',
        '\\end{flushright}'
      ),
    },
    {
      id: 'new-line',
      name: t('toolbox_how_new_line'),
      words: 'line break, enter, next line, new paragraph',
      body: lines('First line \\\\', 'Second line'),
      note: t('toolbox_how_new_line_note'),
    },
    {
      id: 'blank-space',
      name: t('toolbox_how_blank_space'),
      words: 'empty space, gap, tab, vertical space, blank line, spacing',
      body: lines('\\vspace{1cm}', 'Name: \\hspace{4cm} Date:'),
    },
    {
      id: 'paragraph-space',
      name: t('toolbox_how_paragraph_space'),
      words:
        'indent, indentation, first line indent, no indent, paragraph spacing',
      preamble: '\\usepackage{parskip}',
    },
    {
      id: 'horizontal-line',
      name: t('toolbox_how_horizontal_line'),
      words: 'rule, separator, divider, draw a line',
      body: '\\noindent\\rule{\\textwidth}{0.4pt}',
    },
    {
      id: 'signature-line',
      name: t('toolbox_how_signature_line'),
      words: 'sign, signed, place for signature, supervisor',
      body: lines(
        '\\vspace{2cm}',
        '\\noindent\\rule{5cm}{0.4pt} \\\\',
        'Signature of the supervisor'
      ),
    },
    {
      id: 'text-box',
      name: t('toolbox_how_text_box'),
      words: 'frame, border, box around text, coloured box, note box',
      preamble: '\\usepackage{tcolorbox}',
      body: lines(
        '\\begin{tcolorbox}[title=Remember]',
        '  The main idea in one line.',
        '\\end{tcolorbox}'
      ),
    },
    {
      id: 'quote-marks',
      name: t('toolbox_how_quote_marks'),
      words: 'quotes, inverted commas, double quotes, apostrophe',
      body: "``These quotation marks look right.''",
    },
    {
      id: 'quotation',
      name: t('toolbox_how_quotation'),
      words: 'quote, block quote, citation of a passage',
      body: lines(
        '\\begin{quote}',
        '  The words of somebody else.',
        '\\end{quote}'
      ),
    },
    {
      id: 'special-characters',
      name: t('toolbox_how_special_characters'),
      words: 'percent, dollar, ampersand, hash, underscore, escape, backslash',
      body: '50\\% of A \\& B, \\$5, \\#1, file\\_name',
    },
    {
      id: 'degree',
      name: t('toolbox_how_degree'),
      words: 'celsius, temperature, angle, degrees, plus minus',
      body: '$25\\,^\\circ$C, an angle of $30^\\circ$, $\\pm 2$',
    },
    {
      id: 'rupee',
      name: t('toolbox_how_rupee'),
      words: 'rupees, inr, money, currency, price',
      preamble: '\\usepackage{tfrupee}',
      body: '\\rupee\\,500',
    },
    {
      id: 'hindi',
      name: t('toolbox_how_hindi'),
      words: 'devanagari, hindi font, hindi typing, matrubhasha, language',
      preamble: lines(
        '\\usepackage{polyglossia}',
        '\\setotherlanguage{hindi}',
        '\\newfontfamily\\devanagarifont[Script=Devanagari]{Mangal}'
      ),
      body: '\\texthindi{परिचय}',
    },
    {
      id: 'link',
      name: t('toolbox_how_link'),
      words: 'hyperlink, url, web address, website, email link, clickable',
      preamble: '\\usepackage{hyperref}',
      body: '\\href{https://www.iitmandi.ac.in}{IIT Mandi}',
    },
    {
      id: 'picture-size',
      name: t('toolbox_how_picture_size'),
      words: 'resize image, rotate image, image width, photo size, scale',
      preamble: '\\usepackage{graphicx}',
      body: '\\includegraphics[width=0.5\\textwidth, angle=90]{photo.png}',
    },
    {
      id: 'picture-place',
      name: t('toolbox_how_picture_place'),
      words:
        'image moves, figure on wrong page, float, figure position, caption',
      preamble: '\\usepackage{graphicx, float}',
      body: lines(
        '\\begin{figure}[H]',
        '  \\centering',
        '  \\includegraphics[width=0.5\\textwidth]{photo.png}',
        '  \\caption{What the picture shows}',
        '\\end{figure}'
      ),
    },
    {
      id: 'picture-beside-text',
      name: t('toolbox_how_picture_beside_text'),
      words: 'wrap text, text wrapping, text around image, square wrap',
      preamble: '\\usepackage{graphicx, wrapfig}',
      body: lines(
        '\\begin{wrapfigure}{r}{0.4\\textwidth}',
        '  \\includegraphics[width=\\linewidth]{photo.png}',
        '\\end{wrapfigure}'
      ),
    },
    {
      id: 'pictures-side-by-side',
      name: t('toolbox_how_pictures_side_by_side'),
      words: 'two images, images in a row, subfigure, next to each other',
      preamble: '\\usepackage{graphicx}',
      body: lines(
        '\\includegraphics[width=0.48\\textwidth]{photo.png}\\hfill',
        '\\includegraphics[width=0.48\\textwidth]{photo.png}'
      ),
    },
    {
      id: 'merge-cells',
      name: t('toolbox_how_merge_cells'),
      words: 'merge columns, multicolumn, combine cells, table heading',
      body: lines(
        '\\begin{tabular}{|c|c|}',
        '  \\hline',
        '  \\multicolumn{2}{|c|}{Marks} \\\\ \\hline',
        '  Asha & 91 \\\\ \\hline',
        '\\end{tabular}'
      ),
    },
    {
      id: 'wide-table',
      name: t('toolbox_how_wide_table'),
      words: 'table too wide, fit table to page, table out of page, autofit',
      preamble: '\\usepackage{graphicx}',
      body: lines(
        '\\resizebox{\\textwidth}{!}{%',
        '  \\begin{tabular}{lll}',
        '    One & Two & Three',
        '  \\end{tabular}}'
      ),
    },
    {
      id: 'long-table',
      name: t('toolbox_how_long_table'),
      words: 'table over many pages, table breaks, repeat header row',
      preamble: '\\usepackage{longtable}',
      body: lines(
        '\\begin{longtable}{ll}',
        '  Name & Marks \\\\ \\hline \\endhead',
        '  Asha & 91 \\\\',
        '\\end{longtable}'
      ),
    },
    {
      id: 'excel',
      name: t('toolbox_how_excel'),
      words: 'excel, google sheets, spreadsheet, csv, copy table, xlsx',
      note: t('toolbox_how_excel_note'),
    },
    {
      id: 'paste-picture',
      name: t('toolbox_how_paste_picture'),
      words: 'screenshot, paste image, clipboard, ctrl v, snipping tool',
      note: t('toolbox_how_paste_picture_note'),
    },
    {
      id: 'fraction',
      name: t('toolbox_how_fraction'),
      words: 'divide, over, square root, power, exponent, squared, sqrt',
      body: '$\\frac{a}{b}$, $x^2$, $a_1$, $\\sqrt{x}$',
    },
    {
      id: 'integral',
      name: t('toolbox_how_integral'),
      words: 'integration, summation, sigma, limits, limit, calculus',
      preamble: '\\usepackage{amsmath}',
      body: '\\[ \\int_0^1 x \\, dx, \\quad \\sum_{i=1}^{n} i, \\quad \\lim_{x \\to 0} f(x) \\]',
    },
    {
      id: 'vector',
      name: t('toolbox_how_vector'),
      words: 'arrow over letter, hat, bar, dot, mean, unit vector',
      body: '$\\vec{v}$, $\\hat{n}$, $\\bar{x}$, $\\dot{y}$',
    },
    {
      id: 'align-equations',
      name: t('toolbox_how_align_equations'),
      words: 'line up equals signs, steps of a solution, derivation, multiline',
      preamble: '\\usepackage{amsmath}',
      body: lines(
        '\\begin{align*}',
        '  y &= 2(x + 1) \\\\',
        '    &= 2x + 2',
        '\\end{align*}'
      ),
    },
    {
      id: 'cases',
      name: t('toolbox_how_cases'),
      words: 'piecewise function, curly bracket, if otherwise, conditions',
      preamble: '\\usepackage{amsmath}',
      body: lines(
        '\\[ f(x) = \\begin{cases}',
        '  1 & \\text{if } x > 0 \\\\',
        '  0 & \\text{otherwise}',
        '\\end{cases} \\]'
      ),
    },
    {
      id: 'theorem',
      name: t('toolbox_how_theorem'),
      words: 'proof, lemma, definition, corollary, qed',
      preamble: lines('\\usepackage{amsthm}', '\\newtheorem{theorem}{Theorem}'),
      body: lines(
        '\\begin{theorem} The sum of two even numbers is even. \\end{theorem}',
        '\\begin{proof} $2a + 2b = 2(a + b)$. \\end{proof}'
      ),
    },
    {
      id: 'units',
      name: t('toolbox_how_units'),
      words: 'si units, metre per second, kg, scientific notation, quantity',
      preamble: '\\usepackage{siunitx}',
      body: '\\qty{9.8}{m/s^2}, \\num{6.02e23}',
    },
    {
      id: 'chemistry',
      name: t('toolbox_how_chemistry'),
      words: 'chemical equation, reaction, molecule, h2o, chemical formula',
      preamble: '\\usepackage[version=4]{mhchem}',
      body: '\\ce{2H2 + O2 -> 2H2O}',
    },
    {
      id: 'code',
      name: t('toolbox_how_code'),
      words: 'program, python, c program, source code, code block, listing',
      preamble: '\\usepackage{listings}',
      body: lines(
        '\\begin{lstlisting}[language=Python]',
        'for i in range(3):',
        '    print(i)',
        '\\end{lstlisting}'
      ),
    },
    {
      id: 'algorithm',
      name: t('toolbox_how_algorithm'),
      words: 'pseudocode, pseudo code, steps of a program',
      preamble: '\\usepackage{algorithm, algpseudocode}',
      body: lines(
        '\\begin{algorithm}',
        '  \\caption{Sum of $1$ to $n$}',
        '  \\begin{algorithmic}[1]',
        '    \\State $s \\gets 0$',
        '    \\For{$i = 1$ to $n$} \\State $s \\gets s + i$ \\EndFor',
        '  \\end{algorithmic}',
        '\\end{algorithm}'
      ),
    },
    {
      id: 'checkbox',
      name: t('toolbox_how_checkbox'),
      words: 'tick, tick mark, check mark, checklist, to do list, square',
      preamble: '\\usepackage{amssymb}',
      body: '$\\square$ To do, $\\checkmark$ Done',
    },
    {
      id: 'hide-text',
      name: t('toolbox_how_hide_text'),
      words: 'comment out, ignore line, note to self, hidden text, disable',
      body: '% This line is not in the PDF',
    },
    {
      id: 'todo',
      name: t('toolbox_how_todo'),
      words: 'reminder, sticky note, to do, margin note, note in the margin',
      preamble: '\\usepackage{todonotes}',
      body: '\\todo{Check this number}',
    },
    {
      id: 'pdf-pages',
      name: t('toolbox_how_pdf_pages'),
      words: 'insert pdf, merge pdf, attach pdf, scanned pages, certificate',
      preamble: '\\usepackage{pdfpages}',
      body: '\\includepdf[pages=-]{scan.pdf}',
    },
    {
      id: 'step-by-step',
      name: t('toolbox_how_step_by_step'),
      words: 'animation, powerpoint, pause, appear one by one, ppt, beamer',
      body: lines(
        '\\begin{frame}{My slide}',
        '  First this, \\pause then this.',
        '\\end{frame}'
      ),
      note: t('toolbox_how_step_by_step_note'),
    },
    {
      id: 'save',
      name: t('toolbox_how_save'),
      words: 'autosave, ctrl s, save file, lost work, backup',
      note: t('toolbox_how_save_note'),
    },
    {
      id: 'print',
      name: t('toolbox_how_print'),
      words: 'print, download pdf, save as pdf, export, submit',
      note: t('toolbox_how_print_note'),
    },
  ]
}
