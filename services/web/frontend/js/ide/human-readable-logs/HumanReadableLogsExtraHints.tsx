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
}

export default extraHints
