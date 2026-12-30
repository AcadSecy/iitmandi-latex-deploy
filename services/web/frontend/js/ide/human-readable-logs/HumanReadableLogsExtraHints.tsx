type LogHint = {
  extraInfoURL?: string | null
  formattedContent: (details?: string[]) => React.ReactNode
}

const extraHints: { [ruleId: string]: LogHint } = {
  hint_glossary_list_left_out: {
    formattedContent: () => (
      <>
        The list is built automatically, but only from entries that the document
        uses. Use an entry with <code>\gls{'{...}'}</code>, or add{' '}
        <code>\glsaddall</code> to list all of them. If the list is still
        missing, correct the errors in the log first and recompile.
      </>
    ),
  },
  hint_nomenclature_list_left_out: {
    formattedContent: () => (
      <>
        The list is built automatically from the{' '}
        <code>\nomenclature{'{symbol}{meaning}'}</code> commands in the
        document. Check that there is at least one, and that{' '}
        <code>\makenomenclature</code> is in the preamble. If the list is still
        missing, correct the errors in the log first and recompile.
      </>
    ),
  },
  hint_glossary_and_nomenclature_left_out: {
    formattedContent: () => (
      <>
        Both lists are built automatically: the glossary from entries that the
        document uses, for example with <code>\gls{'{...}'}</code>, and the
        nomenclature from its <code>\nomenclature{'{symbol}{meaning}'}</code>{' '}
        commands. If they are still missing, correct the errors in the log first
        and recompile.
      </>
    ),
  },
  hint_glossaries_not_printed: {
    formattedContent: () => (
      <>
        No glossary list was printed. Add <code>\printglossaries</code> where
        you want the list to appear. The list is then built automatically.
      </>
    ),
  },
  hint_missing_latin_in_arabic_or_urdu: {
    formattedContent: () => (
      <>
        The font of your Arabic or Urdu text has no Latin letters, so Latin
        words inside it come out as empty boxes. Add{' '}
        <code>\babelprovide[import,onchar=ids fonts]{'{english}'}</code> to the
        preamble, after the line that loads babel. If they are still missing,
        set the Arabic or Urdu font for that language only, for example with{' '}
        <code>\babelfont[urdu]{'{rm}{...}'}</code>.
      </>
    ),
  },
  hint_emergency_stop: {
    formattedContent: () => (
      <>
        TeX stopped before finishing the document. Check the reason in the title
        or the error just before this one, or expand the raw log below to see
        what caused the stop.
      </>
    ),
  },
  hint_emergency_stop_no_legal_end: {
    formattedContent: () => (
      <>
        TeX reached the end of the file without finding a working{' '}
        <code>\end{'{document}'}</code>. Add <code>\end{'{document}'}</code> if
        it is missing, or check for an unclosed <code>{'{'}</code> or{' '}
        <code>\begin{'{...}'}</code> earlier in the file.
      </>
    ),
  },
  hint_emergency_stop_cannot_read: {
    formattedContent: () => (
      <>
        TeX stopped because it waited for input that cannot be typed here. This
        usually happens after a missing file or package error. Check the reason
        in the title or the error just before this one, verify the spelling, and
        make sure the file is uploaded.
      </>
    ),
  },
  hint_unknown_package_option: {
    formattedContent: details => {
      const option = details?.[0]
      const pkg = details?.[1]
      if (option && pkg) {
        return (
          <>
            The option <code>{option}</code> is not recognized by the{' '}
            <code>{pkg}</code> package. Check the spelling on your{' '}
            <code>
              \usepackage[...]{'{'}
              {pkg}
              {'}'}
            </code>{' '}
            line, or remove the option.
          </>
        )
      }
      return (
        <>
          This package does not recognize one of the options passed to it. Check
          the spelling on your <code>\usepackage[...]{'{...}'}</code> line, or
          remove the option.
        </>
      )
    },
  },
  hint_unknown_class_option: {
    formattedContent: details => {
      const option = details?.[0]
      const cls = details?.[1]
      if (option && cls) {
        return (
          <>
            The option <code>{option}</code> is not recognized by the{' '}
            <code>{cls}</code> document class. Check the spelling on your{' '}
            <code>
              \documentclass[...]{'{'}
              {cls}
              {'}'}
            </code>{' '}
            line, or remove the option.
          </>
        )
      }
      return (
        <>
          This document class does not recognize one of the options passed to
          it. Check the spelling on your{' '}
          <code>\documentclass[...]{'{...}'}</code> line, or remove the option.
        </>
      )
    },
  },
  hint_recursive_input: {
    formattedContent: details => {
      const cycle = details?.[0]
      if (cycle) {
        return (
          <>
            TeX hit its file nesting limit because <code>{cycle}</code> forms an{' '}
            <code>\input</code> loop. Remove or change the <code>\input</code>{' '}
            line shown here to break the loop.
          </>
        )
      }
      return (
        <>
          TeX hit its file nesting limit because a file includes itself (or
          files include each other in a loop) with <code>\input</code>. Remove
          or change the <code>\input</code> line shown here to break the loop.
        </>
      )
    },
  },
  hint_missing_brace_inserted: {
    formattedContent: () => (
      <>
        A curly brace <code>{'{'}</code> or <code>{'}'}</code> is missing or out
        of place. Check that opening and closing braces match around the command
        or expression on this line. To print a literal brace in text, write{' '}
        <code>{'\\{'}</code> or <code>{'\\}'}</code>.
      </>
    ),
  },
  hint_begin_env_on_input_line_x_ended_by_end_x: {
    formattedContent: () => (
      <>
        An environment opened with <code>\begin{'{...}'}</code> was closed with
        a different <code>\end{'{...}'}</code> (or never closed before the outer
        environment ended). Match each <code>\begin</code> with the same{' '}
        <code>\end</code>, and check that nested environments close in reverse
        order.
      </>
    ),
  },
  hint_too_many_closing_braces: {
    formattedContent: () => (
      <>
        There is an extra closing brace <code>{'}'}</code> with no matching{' '}
        <code>{'{'}</code>. Remove the extra brace, or write{' '}
        <code>{'\\}'}</code> if you want a literal brace in text.
      </>
    ),
  },
  hint_argument_of_has_an_extra: {
    formattedContent: () => (
      <>
        A command received an extra closing brace <code>{'}'}</code> inside its
        argument. Check that braces match on this line, and remove any stray{' '}
        <code>{'}'}</code>.
      </>
    ),
  },
  hint_extra_or_forgotten: {
    formattedContent: () => (
      <>
        A closing brace <code>{'}'}</code> appeared where LaTeX expected a
        matching <code>$</code> to close math mode (or there is an extra{' '}
        <code>{'}'}</code> inside math mode). Check that every <code>$</code>{' '}
        and <code>{'{...}'}</code> pair matches on this line. For a literal
        underscore in text, write <code>\_</code>.
      </>
    ),
  },
  hint_option_clash_for_package: {
    formattedContent: () => (
      <>
        This package was loaded twice with different options. Combine all
        options into a single <code>\usepackage[...]{'{...}'}</code> line, or
        pass options before loading with{' '}
        <code>\PassOptionsToPackage{'{options}{package}'}</code>.
      </>
    ),
  },
  hint_missing_number_treated_as_zero: {
    formattedContent: () => (
      <>
        LaTeX expected a number or length (such as <code>5pt</code> or{' '}
        <code>1cm</code>) here. If you wrote a line break <code>\\</code>{' '}
        followed by text in square brackets <code>[...]</code>, write{' '}
        <code>\\{'{}'}[...]</code> so LaTeX does not treat the brackets as a
        spacing length.
      </>
    ),
  },
  hint_command_already_defined: {
    formattedContent: () => (
      <>
        A command with this name already exists (from LaTeX or a package). Pick
        a different name with <code>\newcommand</code>, or use{' '}
        <code>\renewcommand</code> if you intend to replace it.
      </>
    ),
  },
  hint_caption_outside_float: {
    formattedContent: () => (
      <>
        <code>\caption</code> must be placed inside a float environment such as{' '}
        <code>figure</code> or <code>table</code> (not directly inside{' '}
        <code>tabular</code> or normal text).
      </>
    ),
  },
  hint_text_where_nothing_is_printed: {
    formattedContent: () => (
      <>
        These characters stand where LaTeX prints no text, for example in a{' '}
        <code>tikzpicture</code> outside a node, so they are left out of the
        PDF. Look for an extra or misplaced semicolon, letter or brace. If the
        picture looks right, you can ignore this.
      </>
    ),
  },
  hint_unicode_math_symbol: {
    formattedContent: () => (
      <>
        pdfLaTeX cannot print this symbol as text. Write it as math, for example{' '}
        <code>$\alpha$</code>, <code>$\leq$</code> or <code>$\rightarrow$</code>
        .
      </>
    ),
  },
  hint_rupee_sign: {
    formattedContent: () => (
      <>
        pdfLaTeX cannot print this sign as text. Add{' '}
        <code>\usepackage{'{tfrupee}'}</code> before{' '}
        <code>\begin{'{document}'}</code> and write <code>\rupee{'{}'}</code> in
        its place.
      </>
    ),
  },
  hint_command_calls_itself: {
    formattedContent: () => (
      <>
        LaTeX ran out of room. Most often a command calls itself, directly or
        through another command, and so never ends. Check the definition of the
        command shown below.
      </>
    ),
  },
  hint_out_of_main_memory: {
    formattedContent: () => (
      <>
        LaTeX ran out of memory. Most often a plot or a picture has too many
        points. Draw fewer points, or set the compiler to LuaLaTeX, which can
        use more memory.
      </>
    ),
  },
  hint_inkscape_not_installed: {
    formattedContent: () => (
      <>
        <code>\includesvg</code> needs the program Inkscape, which the compile
        server does not have. Save the drawing as a PDF, upload that and use{' '}
        <code>\includegraphics</code>.
      </>
    ),
  },
  hint_gnuplot_not_installed: {
    formattedContent: () => (
      <>
        This plot needs the program gnuplot, which the compile server does not
        have. Leave out the word <code>gnuplot</code> and let pgfplots draw the
        formula, for example <code>\addplot {'{sin(deg(x))}'};</code>
      </>
    ),
  },
  hint_picture_can_not_be_read: {
    formattedContent: () => (
      <>
        The file is damaged, or it is another kind of picture than its name
        says. Pictures from phones and websites are often WebP or HEIC files
        that are only called .jpg or .png. Open the picture on your computer,
        save it again as PNG, JPG or PDF, and upload the new file.
      </>
    ),
  },
  hint_lonely_item: {
    formattedContent: () => (
      <>
        <code>\item</code> works only inside a list. Put{' '}
        <code>\begin{'{itemize}'}</code> before the first item and{' '}
        <code>\end{'{itemize}'}</code> after the last one. For a numbered list,
        write <code>enumerate</code> in place of <code>itemize</code>.
      </>
    ),
  },
  hint_hash_in_text: {
    formattedContent: () => (
      <>
        <code>#</code> has a special meaning in LaTeX. Write <code>\#</code> to
        print it.
      </>
    ),
  },
  hint_only_in_math_mode: {
    formattedContent: () => (
      <>
        This command works only in a formula. Put it between dollar signs, for
        example <code>$\bar{'{x}'}$</code>.
      </>
    ),
  },
  hint_verb_in_argument: {
    formattedContent: () => (
      <>
        <code>\verb</code> does not work inside another command (such as a
        heading, a caption or a footnote) or in a Beamer frame without{' '}
        <code>[fragile]</code>. Use <code>\texttt{'{...}'}</code> there, with a
        backslash before signs like <code>_</code> and <code>%</code>, or add{' '}
        <code>[fragile]</code> to <code>\begin{'{frame}[fragile]'}</code>.
      </>
    ),
  },
  hint_tikz_semicolon: {
    formattedContent: () => (
      <>
        Each TikZ command ends with a semicolon. Check the end of this line and
        of the one before it. If a semicolon is there, check the brackets and
        the coordinates.
      </>
    ),
  },
  hint_tikz_unknown_shape: {
    formattedContent: () => (
      <>
        TikZ does not know this shape, so it drew a rectangle. Check the
        spelling. Shapes such as <code>diamond</code>, <code>ellipse</code> and{' '}
        <code>trapezium</code> also need{' '}
        <code>\usetikzlibrary{'{shapes.geometric}'}</code> in the preamble.
      </>
    ),
  },
  hint_command_to_change_is_undefined: {
    formattedContent: () => (
      <>
        <code>\renewcommand</code> changes a command that is there already, and
        this one is not. Check the spelling, or use <code>\newcommand</code> to
        make a new one. If a package defines it, load that package first.
      </>
    ),
  },
  hint_undefined_color: {
    formattedContent: () => (
      <>
        No colour has this name. Check the spelling. Names such as{' '}
        <code>ForestGreen</code> need{' '}
        <code>\usepackage[dvipsnames]{'{xcolor}'}</code>, and a colour of your
        own needs{' '}
        <code>
          \definecolor{'{name}'}
          {'{HTML}'}
          {'{1F4E79}'}
        </code>{' '}
        before it is used.
      </>
    ),
  },
  hint_font_not_found: {
    formattedContent: () => (
      <>
        This font is not on the compile server. Check the spelling, or upload
        the font file (.ttf or .otf) to the project and load it by its file
        name, for example <code>\setmainfont{'{MyFont.ttf}'}</code>. Close to
        Times New Roman, Arial and Calibri are <code>TeX Gyre Termes</code>,{' '}
        <code>TeX Gyre Heros</code> and <code>Carlito</code>.
      </>
    ),
  },
  hint_not_in_outer_par_mode: {
    formattedContent: () => (
      <>
        A figure or table cannot stand inside another figure or table, a
        minipage, a box or a footnote. Move it out. To print a caption without a
        figure around it, load the package <code>caption</code> and use{' '}
        <code>
          \captionof{'{figure}'}
          {'{...}'}
        </code>
        .
      </>
    ),
  },
  hint_lists_too_deeply_nested: {
    formattedContent: () => (
      <>
        Lists can go four levels deep. Close a list with{' '}
        <code>\end{'{itemize}'}</code> before the next one starts, or load the
        package <code>enumitem</code>, which allows more levels.
      </>
    ),
  },
  hint_picture_has_no_size: {
    formattedContent: () => (
      <>
        The compiler called LaTeX reads only EPS pictures. For JPG, PNG and PDF
        pictures, choose pdfLaTeX under Compiler in the settings. If the picture
        is an EPS file, save it again as a PDF and use that one.
      </>
    ),
  },
  hint_font_shape_replaced: {
    formattedContent: () => (
      <>
        The font has no such style, for example bold small capitals, so the
        closest one was used. The PDF is complete. Change the style or the font
        only if the look matters there.
      </>
    ),
  },
  hint_font_size_replaced: {
    formattedContent: () => (
      <>
        The font does not come in one of the sizes used, so the closest size was
        taken. The PDF is complete. With <code>\usepackage{'{lmodern}'}</code>{' '}
        in the preamble, every size is there.
      </>
    ),
  },
  hint_not_allowed_in_bookmark: {
    formattedContent: () => (
      <>
        A heading has math or a command in it that the bookmarks of the PDF
        cannot show. The page itself is right. To choose the text of the
        bookmark, write{' '}
        <code>
          \texorpdfstring{'{$x^2$}'}
          {'{x squared}'}
        </code>{' '}
        in the heading.
      </>
    ),
  },
  hint_bib_field_missing: {
    formattedContent: () => (
      <>
        This entry of the .bib file has no such field, and the bibliography
        style asks for it. The entry is printed without it. Add the field to the
        entry if you know it.
      </>
    ),
  },
  hint_bib_type_unknown: {
    formattedContent: () => (
      <>
        The bibliography style does not know this kind of entry, so it is
        printed as a plain one. With BibTeX styles, use <code>@misc</code> for a
        website.
      </>
    ),
  },
  hint_extra_on_this_line: {
    formattedContent: () => (
      <>
        There are too many <code>&amp;</code> alignment marks on this line.
        Environments such as <code>split</code> allow only one{' '}
        <code>&amp;</code> per row. Remove the extra <code>&amp;</code>, or use{' '}
        <code>align</code> for more than one alignment point.
      </>
    ),
  },
  hint_missing_end_frame: {
    formattedContent: () => (
      <>
        A Beamer frame has no matching <code>\end{'{frame}'}</code>. Put it on
        its own line at the end of the slide; in a <code>[fragile]</code> frame
        do not indent it or add text beside it.
      </>
    ),
  },
  hint_verbatim_runaway: {
    formattedContent: () => (
      <>
        A <code>verbatim</code> block did not find{' '}
        <code>\end{'{verbatim}'}</code>. Put it on its own line, and inside a
        Beamer slide use <code>\begin{'{frame}[fragile]'}</code>.
      </>
    ),
  },
  hint_file_ended_while_scanning: {
    formattedContent: () => (
      <>
        TeX reached the end of the file while reading an argument. Check for a
        missing <code>{'}'}</code> or <code>\end{'{...}'}</code> earlier.
      </>
    ),
  },
  hint_package_or_class_not_found: {
    formattedContent: d => {
      const [name, ext, suggestion] = d ?? []
      const kind = ext === 'cls' ? 'document classes' : 'packages'
      const fileKind = ext === 'cls' ? 'class file' : 'style file'
      const tip = suggestion ? ` Did you mean ${suggestion}?` : ''
      const file = name && ext ? `${name}.${ext}` : 'it'
      return `Standard ${ext ? kind : 'packages and classes'} are installed already, so first check the spelling.${tip} If this is your own ${ext ? fileKind : 'file'}, upload ${file} to the project.`
    },
  },
  hint_missing_include_file: {
    formattedContent: d =>
      `The file ${d?.[0] ?? '...'} could not be found, so this part was left out of the PDF. Upload it to the project or check the spelling where it is included, for example in \\include{...}.`,
  },
  ...Object.fromEntries(
    Object.entries({
      hint_illegal_character_in_array_arg:
        'A column letter is missing or unknown in \\begin{tabular}{...}. Put column letters such as l, c, r or p{3cm} in braces, for example \\begin{tabular}{ll}.',
      hint_bad_math_environment_delimiter:
        'Maths delimiters do not match or are nested, for example a \\left without \\right or a \\[ opened inside maths mode. Pair every \\left with \\right (or \\right.) and keep \\[ ... \\] and $ ... $ from overlapping.',
      hint_erroneous_nesting_of_equation_structures:
        'A display maths environment such as align cannot sit inside equation. Use aligned inside equation, or remove the outer equation environment.',
      hint_normalsize_not_defined:
        'No document class was loaded, so font sizes are not defined. Add \\documentclass{article} (or another class) before \\begin{document}, and check its spelling.',
      hint_cleveref_after_hyperref:
        'cleveref must be loaded after hyperref. Move \\usepackage{cleveref} below \\usepackage{hyperref} in your preamble.',
      hint_include_cannot_be_nested:
        'A file loaded with \\include cannot contain another \\include. Replace the inner \\include with \\input.',
      hint_too_many_math_alphabets:
        'pdfLaTeX allows only a limited number of maths alphabets (such as \\mathbf, \\mathcal and \\mathbb) in one maths version. Remove unused maths font packages or use fewer different alphabet commands.',
      hint_dimension_too_large:
        'A length or coordinate is larger than TeX allows (about 16384pt). Check for a typo in a size, unit or plot coordinate and use a smaller value.',
      hint_counter_too_large:
        'A counter went past what its format can print, such as 26 with \\alph or 9 with \\fnsymbol. Use \\arabic for larger numbers, or reduce the counter value.',
      hint_tikz_positioning_library:
        'Relative placement such as right=of a needs the positioning TikZ library. Add \\usetikzlibrary{positioning} after \\usepackage{tikz}.',
      hint_tikz_unknown_arrow_tip:
        'This arrow tip name is unknown, often because the arrows.meta library is missing. Add \\usetikzlibrary{arrows.meta} after \\usepackage{tikz} and check the spelling, or use ->.',
      hint_pgfplots_table_not_found:
        'pgfplots could not read this data file. Check the path and spelling and make sure the file is uploaded, or add row sep=crcr and end rows with \\\\ for inline data.',
      hint_pgfplots_column_not_found:
        'This column name does not match any header in the data table. Check the spelling and capitalisation against the first row of the data file.',
      hint_listings_unknown_language:
        'listings does not recognise this language name. Check the spelling of language=... (for example language=Python).',
      hint_biblatex_biber_required:
        'This biblatex style requires Biber instead of BibTeX. Change backend=bibtex to backend=biber in \\usepackage[...]{biblatex} (or remove it, as Biber is the default).',
      hint_biblatex_bibliographystyle:
        '\\bibliographystyle is not used with biblatex. Remove \\bibliographystyle{...} and pass style=... to \\usepackage[style=...]{biblatex} instead.',
      hint_fontspec_requires_xetex_or_luatex:
        'fontspec works only with XeLaTeX or LuaLaTeX, not pdfLaTeX. Choose XeLaTeX or LuaLaTeX under Compiler in the settings and compile again.',
      hint_fontspec_luatex_only_renderer:
        'The Renderer=... option is only for LuaLaTeX, so XeLaTeX ignores it. Remove Renderer=..., or choose LuaLaTeX under Compiler in the settings.',
      hint_unused_global_options:
        'The document class did not use this option from \\documentclass[...]{...} (for example article supports 10pt, 11pt and 12pt, not 14pt). Check the spelling, remove it, or switch to a class that supports it (such as extarticle for 14pt).',
      hint_inputenc_ignored:
        'XeLaTeX and LuaLaTeX read UTF-8 directly, so \\usepackage[utf8]{inputenc} is ignored. It is harmless and you can remove that line.',
      hint_font_shape_in_size_not_available_size_substituted:
        'This font does not come in the exact size used, so the closest available size was chosen instead. This is harmless and the PDF is complete; \\usepackage{lmodern} provides every size if you want exact sizing.',
      hint_bib_missing_comma:
        'A comma or closing brace } is missing in this .bib entry. Often the missing comma is at the end of the line just before the one reported.',
      hint_bib_illegal_end:
        'The .bib file ended before an entry was closed. Add the missing closing brace } at the end of the last entry.',
      hint_bib_repeated_entry:
        'Two entries in your .bib files have the same citation key. Delete one of them, or give it another key.',
      hint_bib_missing_equals:
        'A field in this .bib entry is missing its = sign. Write it as field = {value}, with a comma at the end.',
      hint_bib_style_not_found:
        'The bibliography style file (.bst) could not be found. Check the spelling in \\bibliographystyle{...}, use a standard style such as plain or plainnat, or upload the .bst file.',
    }).map(([id, text]) => [id, { formattedContent: () => text }])
  ),
}

export default extraHints
