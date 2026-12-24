type LogHint = {
  extraInfoURL?: string | null
  formattedContent: (details?: string[]) => React.ReactNode
}

const extraHints: { [ruleId: string]: LogHint } = {
  hint_glossary_list_left_out: {
    formattedContent: () => (
      <>
        <code>makeglossaries</code> and <code>makeindex</code> are not run here,
        so the glossary list was left out of the PDF. Use{' '}
        <code>\usepackage[automake]{'{glossaries}'}</code>, or replace{' '}
        <code>\makeglossaries</code> and <code>\printglossaries</code> with{' '}
        <code>\makenoidxglossaries</code> and <code>\printnoidxglossaries</code>
        .
      </>
    ),
  },
  hint_nomenclature_list_left_out: {
    formattedContent: () => (
      <>
        <code>makeindex</code> is not run here, so the nomenclature list from{' '}
        <code>nomencl</code> was left out of the PDF. For a list of terms or
        symbols that builds here, use{' '}
        <code>\usepackage[automake]{'{glossaries}'}</code>, or{' '}
        <code>\makenoidxglossaries</code> with{' '}
        <code>\printnoidxglossaries</code>.
      </>
    ),
  },
  hint_glossary_and_nomenclature_left_out: {
    formattedContent: () => (
      <>
        <code>makeglossaries</code> and <code>makeindex</code> are not run here,
        so the glossary and nomenclature lists were left out of the PDF. For
        glossaries, use <code>\usepackage[automake]{'{glossaries}'}</code>, or
        replace <code>\makeglossaries</code> and <code>\printglossaries</code>{' '}
        with <code>\makenoidxglossaries</code> and{' '}
        <code>\printnoidxglossaries</code>.
      </>
    ),
  },
  hint_glossaries_not_printed: {
    formattedContent: () => (
      <>
        No glossary list was printed. Add <code>\printglossaries</code> where
        you want the list to appear. Because <code>makeglossaries</code> is not
        run here, also use <code>\usepackage[automake]{'{glossaries}'}</code>,
        or use <code>\makenoidxglossaries</code> with{' '}
        <code>\printnoidxglossaries</code>.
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
}

export default extraHints
