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
}

export default extraHints
