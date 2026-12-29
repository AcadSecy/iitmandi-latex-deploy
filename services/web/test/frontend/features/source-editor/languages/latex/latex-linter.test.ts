import { assert } from 'chai'
import LintWorker from '../../../../../../frontend/js/features/source-editor/languages/latex/linter/latex-linter.worker'
import { errorsToDiagnostics } from '../../../../../../frontend/js/features/source-editor/languages/latex/linter/errors-to-diagnostics'
import { Diagnostic } from '@codemirror/lint'
import { mergeCompatibleOverlappingDiagnostics } from '../../../../../../frontend/js/features/source-editor/languages/latex/linter/merge-overlapping-diagnostics'

const { Parse } = new LintWorker()

describe('LatexLinter', function () {
  it('should accept a simple environment match without errors', function () {
    const { errors } = Parse('\\begin{foo}\n' + '\\end{foo}\n')
    assert.equal(errors.length, 0)
  })

  it('should accept an invalid \\it* command', function () {
    const { errors } = Parse('\\it*hello\n' + '\\bye\n')
    assert.equal(errors.length, 0)
  })

  it('should accept definitions with \\NewDocumentCommand', function () {
    for (const definition of [
      '\\NewDocumentCommand{\\avg}{m}{\\left\\langle #1 \\right\\rangle}',
      '\\NewDocumentCommand\\avg{s o m}{\\left\\langle #3 \\right\\rangle}',
      '\\RenewDocumentCommand \\avg { m } { \\left\\langle #1 \\right\\rangle }',
      '\\DeclareExpandableDocumentCommand{\\beq}{}{\\begin{equation}}',
      '\\providecommand{\\beq}{\\begin{equation}}',
    ]) {
      const { errors } = Parse(`${definition}\n\\section{Next}\n`)
      assert.deepEqual(errors, [], definition)
    }
  })

  it('should still check the text after \\NewDocumentCommand', function () {
    const { errors } = Parse(
      '\\NewDocumentCommand{\\a}{m}{x}\n\\begin{center}\na_b\n\\end{itemize}\n'
    )
    assert.isAtLeast(errors.length, 1)
  })

  it('should accept underscores in names of fonts and in package options', function () {
    for (const line of [
      '\\setmainfont{Source_Serif}[UprightFont=*_regular]',
      '\\setmainfont[\n  Path=my_fonts/, % where they are\n  BoldFont={*_bold}\n]{Lohit_x}',
      '\\newfontfamily\\hindifont[Path=my_fonts/]{Lohit_x}[Scale=1.1]',
      '{\\fontspec{Kruti_Dev} text}',
      '\\usepackage[\n  pt_precision=1, % fullpage\n]{x_y}',
    ]) {
      const { errors } = Parse(`${line}\n\\section{Next}\n`)
      assert.deepEqual(errors, [], line)
    }
    const { errors } = Parse('\\setmainfont{Lohit} a_b\n')
    assert.equal(errors.length, 1)
  })

  it('should accept options of \\documentclass on the next line', function () {
    for (const line of [
      '\\documentclass%\n\t[12pt, a4paper]{report}',
      '\\documentclass\n  [\n    12pt,\n  ]\n  {report}',
    ]) {
      const { errors } = Parse(`${line}\n`)
      assert.deepEqual(errors, [], line)
    }
  })

  it('should accept newcomlumntype', function () {
    const { errors } = Parse(
      'hello\n' +
        '\\newcolumntype{M}[1]{>{\\begin{varwidth}[t]{#1}}l<{\\end{varwidth}}}\n' +
        'bye'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept half an environment in the parts of a title', function () {
    const { errors } = Parse(
      '\\pretitle{\\begin{center}\\bfseries}\n' +
        '\\posttitle{\\par\\end{center}}\n' +
        '\\preauthor{}\\postauthor{}\\predate{}\\postdate{}\n' +
        '\\title{Report}\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept half an environment in the code around another one', function () {
    const { errors } = Parse(
      '\\BeforeBeginEnvironment{tabular}{\\begin{center}}\n' +
        '\\AfterEndEnvironment{tabular}{\\end{center}}\n' +
        '\\begin{tabular}{l}a\\end{tabular}\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should still find a wrong end after the parts of a title', function () {
    const { errors } = Parse(
      '\\pretitle{\\begin{center}}\n\\begin{foo}\n\\end{bar}\n'
    )
    assert.notEqual(errors.length, 0)
  })

  it('should accept newenvironment', function () {
    const { errors } = Parse(
      '\\newenvironment{Algorithm}[2][tbh]%\n' +
        '{\\begin{myalgo}[#1]\n' +
        '\\centering\n' +
        '\\part{title}\\begin{minipage}{#2}\n' +
        '\\begin{algorithm}[H]}%\n' +
        '{\\end{algorithm}\n' +
        '\\end{minipage}\n' +
        '\\end{myalgo}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept newenvironment II', function () {
    const { errors } = Parse(
      '\\newenvironment{claimproof}[1][\\myproofname]{\\begin{proof}[#1]\\renewcommand*{\\qedsymbol}{\\(\\diamondsuit\\)}}{\\end{proof}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept superscript inside math mode', function () {
    const { errors } = Parse('this is $a^b$ test')
    assert.equal(errors.length, 0)
  })

  it('should accept subscript inside math mode', function () {
    const { errors } = Parse('this is $a_b$ test')
    assert.equal(errors.length, 0)
  })

  it('should return an error for superscript outside math mode', function () {
    const { errors } = Parse('this is a^b test')
    assert.equal(errors.length, 1)
    assert.equal(errors[0].text, '^ must be inside math mode')
    assert.equal(errors[0].type, 'error')
  })

  it('should return an error subscript outside math mode', function () {
    const { errors } = Parse('this is a_b test')
    assert.equal(errors.length, 1)
    assert.equal(errors[0].text, '_ must be inside math mode')
    assert.equal(errors[0].type, 'error')
  })

  it('should accept math mode inside \\hbox outside math mode', function () {
    const { errors } = Parse('this is \\hbox{for every $bar$}')
    assert.equal(errors.length, 0)
  })

  it('should accept math mode inside \\hbox inside math mode', function () {
    const { errors } = Parse('this is $foo = \\hbox{for every $bar$}$ test')
    assert.equal(errors.length, 0)
  })

  it('should accept math mode inside \\text inside math mode', function () {
    const { errors } = Parse('this is $foo = \\text{for every $bar$}$ test')
    assert.equal(errors.length, 0)
  })

  it('should accept verbatim', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{verbatim}\n' +
        'this is verbatim\n' +
        '\\end{verbatim}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept verbatim with environment inside', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{verbatim}\n' +
        'this is verbatim\n' +
        '\\begin{foo}\n' +
        'this is verbatim too\n' +
        '\\end{foo}\n' +
        '\\end{verbatim}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept verbatim with \\begin{verbatim} inside', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{verbatim}\n' +
        'this is verbatim\n' +
        '\\begin{verbatim}\n' +
        'this is verbatim too\n' +
        '\\end{verbatim}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept equation', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{equation}\n' +
        '\\alpha^2 + b^2 = c^2\n' +
        '\\end{equation}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept $$', function () {
    const { errors } = Parse(
      'this is text\n' +
        '$$\n' +
        '\\alpha^2 + b^2 = c^2\n' +
        '$$\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept $', function () {
    const { errors } = Parse(
      'this is text $\\alpha^2 + b^2 = c^2$' + ' this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\[', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\[\n' +
        '\\alpha^2 + b^2 = c^2\n' +
        '\\]\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\(', function () {
    const { errors } = Parse(
      'this is text \\(\\alpha^2 + b^2 = c^2\\)' + ' this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\begin{foo}', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{foo}\n' +
        'this is foo\n' +
        '\\end{foo}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\begin{foo_bar}', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{foo_bar}\n' +
        'this is foo bar\n' +
        '\\end{foo_bar}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\begin{foo} \\begin{bar}', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{foo}\n' +
        '\\begin{bar}\n' +
        '\\begin{baz}\n' +
        'this is foo bar baz\n' +
        '\\end{baz}\n' +
        '\\end{bar}\n' +
        '\\end{foo}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\verb|...|', function () {
    const { errors } = Parse('this is text \\verb|hello| and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept \\verb|...| with special chars', function () {
    const { errors } = Parse('this is text \\verb|{}()^_@$xhello| and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept \\url|...|', function () {
    const { errors } = Parse(
      'this is text \\url|http://www.overleaf.com/| and more\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\url{...}', function () {
    const { errors } = Parse(
      'this is text \\url{http://www.overleaf.com/} and more\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\url{...} with % chars', function () {
    const { errors } = Parse(
      'this is text \\url{http://www.overleaf.com/hello%20world} and more\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\href{...}{...}', function () {
    const { errors } = Parse(
      'this is text \\href{http://www.overleaf.com/}{test} and more\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept \\href{...}{...} with dollarsign in url', function () {
    const { errors } = Parse(
      'this is text \\href{http://www.overleaf.com/foo=$bar}{test} and more\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should not accept \\href|...|{...}', function () {
    const { errors } = Parse(
      'this is text \\href|http://www.overleaf.com|{test} and more\n'
    )
    assert.equal(errors.length, 1)
    assert.equal(errors[0].text, 'invalid href command')
    assert.equal(errors[0].type, 'error')
  })

  it('should catch error in text argument of \\href{...}{...}', function () {
    const { errors } = Parse(
      'this is text \\href{http://www.overleaf.com/foo=$bar}{i have made an $error} and more\n'
    )
    assert.equal(errors.length, 2)
    assert.equal(errors[0].text, 'unclosed $ found at close group }')
    assert.equal(errors[0].type, 'error')
    assert.equal(errors[1].text, 'unexpected close group } after $')
    assert.equal(errors[1].type, 'error')
  })

  it('should accept \\left( and \\right)', function () {
    const { errors } = Parse('math $\\left( x + y \\right) = y + x$ and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept \\left( and \\right.', function () {
    const { errors } = Parse('math $\\left( x + y \\right. = y + x$ and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept \\left. and \\right)', function () {
    const { errors } = Parse('math $\\left. x + y \\right) = y + x$ and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept complex math nesting', function () {
    const { errors } = Parse(
      'math $\\left( {x + {y + z} + x} \\right\\} = \\left[y + x\\right.$ and more\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept math toggling $a$$b$', function () {
    const { errors } = Parse('math $a$$b$ and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math toggling $$display$$$inline$', function () {
    const { errors } = Parse('math $$display$$$inline$ and more\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math definition commands', function () {
    const { errors } = Parse(
      '\\let\\originalleft\\left\n' +
        '\\let\\originalright\\right\n' +
        '\\renewcommand{\\left}{\\mathopen{}\\mathclose\\bgroup\\originalleft}\n' +
        '\\renewcommand{\\right}{\\aftergroup\\egroup\\originalright}\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept math reflectbox commands', function () {
    const { errors } = Parse('$\\reflectbox{$alpha$}$\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math scalebox commands', function () {
    const { errors } = Parse('$\\scalebox{2}{$alpha$}$\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math rotatebox commands', function () {
    const { errors } = Parse('$\\rotatebox{60}{$alpha$}$\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math resizebox commands', function () {
    const { errors } = Parse('$\\resizebox{2}{3}{$alpha$}$\n')
    assert.equal(errors.length, 0)
  })

  it('should accept all math box commands', function () {
    const { errors } = Parse(
      '\\[ \\left(\n' +
        '\\shiftright{2ex}{\\raisebox{-2ex}{\\scalebox{2}{$\\ast$}}}\n' +
        '\\reflectbox{$ddots$}\n' +
        '\\right). \\]\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept math tag commands', function () {
    const { errors } = Parse('$\\tag{$alpha$}$\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math tag* commands', function () {
    const { errors } = Parse(
      '\\begin{align}\n\\pi=3 \\tag*{\\(\\dagger\\)}\n\\end{align}\n'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept math tag* commands with $ math mode', function () {
    const { errors } = Parse('$\\tag*{$abc$}$\n')
    assert.equal(errors.length, 0)
  })

  it('should accept math \\def commands', function () {
    const { errors } = Parse(
      '\\def\\peb[#1]{{\\left\\lfloor #1\\right\\rfloor}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept math \\def commands II', function () {
    const { errors } = Parse('\\def\\foo#1{\\gamma^#1}')
    assert.equal(errors.length, 0)
  })

  it('should accept DeclareMathOperator', function () {
    const { errors } = Parse('\\DeclareMathOperator{\\var}{\\Delta^2\\!}')
    assert.equal(errors.length, 0)
  })

  it('should accept DeclarePairedDelimiter', function () {
    const { errors } = Parse(
      '\\DeclarePairedDelimiter{\\spro}{\\left(}{\\right)^{\\ast}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept nested user-defined math commands', function () {
    const { errors } = Parse(
      '$\\foo{$\\alpha \\bar{x^y}{\\cite{hello}}$}{\\gamma}{$\\beta\\baz{\\alpha}$}{\\cite{foo}}$'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept nested user-defined math commands II', function () {
    const { errors } = Parse(
      '\\foo{$\\alpha \\bar{x^y}{\\cite{hello}}$}{\\gamma}{$\\beta\\baz{\\alpha}$}{\\cite{foo}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept newenvironment with multiple parameters', function () {
    const { errors } = Parse(
      '\\newenvironment{case}[1][\\textsc{Case}]\n' +
        '{\\begin{trivlist}\\item[\\hskip \\labelsep {\\textsc{#1}}]}{\\end{trivlist}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept newenvironment with no parameters', function () {
    const { errors } = Parse(
      '\\newenvironment{case}{\\begin{trivlist}\\item[\\hskip \\labelsep {\\textsc{#1}}]}{\\end{trivlist}}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept tikzfeynman', function () {
    const { errors } = Parse(
      '\\begin{equation*}\n' +
        '\\feynmandiagram[layered layout, medium, horizontal=a to b] {\n' +
        ' a [particle=\\(H\\)] -- [scalar] b [dot] -- [photon] f1 [particle=\\(W^{\\pm}\\)],\n' +
        ' b -- [boson, edge label=\\(W^{\\mp}\\)] c [dot],\n' +
        ' c -- [fermion] f2 [particle=\\(f\\)],\n' +
        " c -- [anti fermion] f3 [particle=\\(\\bar{f}'\\)],\n" +
        ' };this is a change\n' +
        '\\end{equation*}'
    )
    assert.equal(errors.length, 0)
  })

  it('should return errors from malformed \\end', function () {
    const { errors } = Parse(
      'this is text\n' +
        '\\begin{foo}\n' +
        '\\begin{bar}\n' +
        'this is foo bar baz\n' +
        '\\end{bar\n' +
        '\\end{foo}\n' +
        'this is more text\n'
    )
    assert.equal(errors.length, 4)
    assert.equal(errors[0].text, 'unclosed \\begin{bar} found at \\end{foo}')
    assert.equal(errors[1].text, 'invalid environment command \\end{bar')
    assert.equal(errors[2].text, 'unclosed open group { found at \\end{foo}')
    assert.equal(errors[3].text, 'unexpected \\end{foo} after \\begin{bar}')
  })

  it('should accept \\newcommand*', function () {
    const { errors } = Parse('\\newcommand*{\\foo}{\\bar}')
    assert.equal(errors.length, 0)
  })

  it('should accept incomplete \\newcommand*', function () {
    const { errors } = Parse('\\newcommand*{\\beq' + '}')
    assert.equal(errors.length, 0)
  })

  it('should accept a plain hyperref command', function () {
    const { errors } = Parse('\\hyperref{http://www.overleaf.com/}')
    assert.equal(errors.length, 0)
  })

  it('should accept a hyperref command with underscores in the url ', function () {
    const { errors } = Parse('\\hyperref{http://www.overleaf.com/my_page.html}')
    assert.equal(errors.length, 0)
  })

  it('should accept a hyperref command with category, name and text arguments ', function () {
    const { errors } = Parse(
      '\\hyperref{http://www.overleaf.com/}{category}{name}{text}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept an underscore in a hyperref label', function () {
    const { errors } = Parse('\\hyperref[foo_bar]{foo bar}')
    assert.equal(errors.length, 0)
  })

  it('should reject a $ in a hyperref label', function () {
    const { errors } = Parse('\\hyperref[foo$bar]{foo bar}')
    assert.equal(errors.length, 1)
  })

  it('should reject an unclosed hyperref label', function () {
    const { errors } = Parse('\\hyperref[foo_bar{foo bar}')
    assert.equal(errors.length, 1)
    assert.equal(errors[0].text, 'invalid hyperref label')
  })

  it('should accept a hyperref command without an optional argument', function () {
    const { errors } = Parse('{\\hyperref{hello}}')
    assert.equal(errors.length, 0)
  })

  it('should accept a hyperref command without an optional argument and multiple other arguments', function () {
    const { errors } = Parse('{\\hyperref{}{}{fig411}}')
    assert.equal(errors.length, 0)
  })

  it('should accept a hyperref command without an optional argument in an unclosed group', function () {
    const { errors } = Parse('{\\hyperref{}{}{fig411}')
    assert.equal(errors.length, 1)
    assert.equal(errors[0].text, 'unclosed group {')
  })

  it('should accept documentclass with no options', function () {
    const { errors } = Parse('\\documentclass{article}')
    assert.equal(errors.length, 0)
  })

  it('should accept documentclass with options', function () {
    const { errors } = Parse('\\documentclass[a4paper]{article}')
    assert.equal(errors.length, 0)
  })

  it('should accept documentclass with underscore in options', function () {
    const { errors } = Parse(
      '\\documentclass[my_custom_document_class_option]{my-custom-class}'
    )
    assert.equal(errors.length, 0)
  })

  it('should accept a documentclass with braces in options', function () {
    const { errors } = Parse(
      '\\documentclass[a4paper,margin={1in,0.5in}]{article}'
    )
    assert.equal(errors.length, 0)
  })

  it('should reject documentclass with unbalanced braces in options', function () {
    const { errors } = Parse('\\documentclass[foo={bar]{article}')
    assert.equal(errors.length, 2)
    assert.equal(errors[0].text, 'invalid documentclass option')
    assert.equal(errors[1].text, 'unexpected close group }')
  })

  it('should reject documentclass with out of order braces in options', function () {
    const { errors } = Parse('\\documentclass[foo=}bar{]{article}')
    assert.equal(errors.length, 1)
    assert.equal(errors[0].text, 'invalid documentclass option')
  })

  // %novalidate
  // %begin novalidate
  // %end novalidate
  // \begin{foo}
  // \begin{new_theorem}
  // \begin{foo   invalid environment command
  // \newcommand{\foo}{\bar}
  // \newcommand[1]{\foo}{\bar #1}
  // \renewcommand...
  // \def
  // \DeclareRobustCommand
  // \newcolumntype
  // \newenvironment
  // \renewenvironment
  // \verb|....|
  // \url|...|
  // \url{...}
  // \left(   \right)
  // \left.   \right.
  // $...$
  // $$....$$
  // $...$$...$
  // $a^b$ vs a^b
  // $$a^b$$ vs a^b
  // Matrix for envs for {} left/right \[ \] \( \) $ $$ begin end
  // begin equation
  // align(*)
  // equation(*)
  // ]
  // array(*)
  // eqnarray(*)
  // split
  // aligned
  // cases
  // pmatrix
  // gathered
  // matrix
  // alignedat
  // smallmatrix
  // subarray
  // vmatrix
  // shortintertext

  it('should return math mode contexts', function () {
    const { contexts } = Parse(
      '\\begin{document}\n' +
        '$$\n' +
        '\\begin{array}\n' +
        '\\left( \\foo{bar} \\right] & 2\n' +
        '\\end{array}\n' +
        '$$\n' +
        '\\end{document}'
    )
    assert.equal(contexts.length, 1)
    assert.equal(contexts[0].type, 'math')
    assert.equal(contexts[0].range.start.row, 1)
    assert.equal(contexts[0].range.start.column, 0)
    assert.equal(contexts[0].range.end?.row, 5)
    assert.equal(contexts[0].range.end?.column, 2)
  })

  it('should remove error when cursor is inside incomplete command', function () {
    const { errors } = Parse('\\begin{}')
    const diagnostics = errorsToDiagnostics(errors, 7, 9)
    assert.equal(errors.length, 1)
    assert.equal(diagnostics.length, 0)
  })

  it('should show an error when cursor is outside incomplete command', function () {
    const { errors } = Parse('\\begin{}')
    const diagnostics = errorsToDiagnostics(errors, 6, 9)
    assert.equal(errors.length, 1)
    assert.equal(diagnostics.length, 1)
    assert.equal(diagnostics[0].from, 0)
    assert.equal(diagnostics[0].to, 6)
  })

  it('should adjust an error range when the cursor is inside that range', function () {
    const { errors } = Parse('\\begin{}')
    const diagnostics = errorsToDiagnostics(errors, 4, 7)
    assert.equal(errors.length, 1)
    assert.equal(errors[0].startPos, 0)
    assert.equal(errors[0].endPos, 7)
    assert.equal(diagnostics.length, 1)
    assert.equal(diagnostics[0].from, 0)
    assert.equal(diagnostics[0].to, 4)
  })

  it('should reject an error when part of the error range is outside of the document boundaries', function () {
    const { errors } = Parse('\\begin{}')
    const diagnostics = errorsToDiagnostics(errors, 8, 6)
    assert.equal(errors.length, 1)
    assert.equal(diagnostics.length, 0)
  })

  it('should merge two overlapping identical diagnostics', function () {
    const diagnostics: Diagnostic[] = [
      {
        from: 0,
        to: 2,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 1,
        to: 3,
        message: 'Message 1',
        severity: 'error',
      },
    ]
    const mergedDiagnostics = mergeCompatibleOverlappingDiagnostics(diagnostics)
    assert.deepEqual(mergedDiagnostics, [
      {
        from: 0,
        to: 3,
        message: 'Message 1',
        severity: 'error',
      },
    ])
  })

  it('should merge two touching identical diagnostics', function () {
    const diagnostics: Diagnostic[] = [
      {
        from: 0,
        to: 2,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 2,
        to: 3,
        message: 'Message 1',
        severity: 'error',
      },
    ]
    const mergedDiagnostics = mergeCompatibleOverlappingDiagnostics(diagnostics)
    assert.deepEqual(mergedDiagnostics, [
      {
        from: 0,
        to: 3,
        message: 'Message 1',
        severity: 'error',
      },
    ])
  })

  it('should not merge two overlapping diagnostics with different messages', function () {
    const diagnostics: Diagnostic[] = [
      {
        from: 0,
        to: 2,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 1,
        to: 3,
        message: 'Message 2',
        severity: 'error',
      },
    ]
    const mergedDiagnostics = mergeCompatibleOverlappingDiagnostics(diagnostics)
    assert.deepEqual(diagnostics, mergedDiagnostics)
  })

  it('should not merge two overlapping diagnostics with different severities', function () {
    const diagnostics: Diagnostic[] = [
      {
        from: 0,
        to: 2,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 1,
        to: 3,
        message: 'Message 1',
        severity: 'warning',
      },
    ]
    const mergedDiagnostics = mergeCompatibleOverlappingDiagnostics(diagnostics)
    assert.deepEqual(diagnostics, mergedDiagnostics)
  })

  it('should merge three overlapping identical diagnostics', function () {
    const diagnostics: Diagnostic[] = [
      {
        from: 0,
        to: 2,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 1,
        to: 4,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 3,
        to: 5,
        message: 'Message 1',
        severity: 'error',
      },
    ]
    const mergedDiagnostics = mergeCompatibleOverlappingDiagnostics(diagnostics)
    assert.deepEqual(mergedDiagnostics, [
      {
        from: 0,
        to: 5,
        message: 'Message 1',
        severity: 'error',
      },
    ])
  })

  it('should merge two separate sets of overlapping identical diagnostics', function () {
    const diagnostics: Diagnostic[] = [
      {
        from: 0,
        to: 2,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 2,
        to: 3,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 2,
        to: 5,
        message: 'Message 2',
        severity: 'error',
      },
      {
        from: 4,
        to: 6,
        message: 'Message 3',
        severity: 'error',
      },
      {
        from: 5,
        to: 7,
        message: 'Message 3',
        severity: 'error',
      },
    ]
    const mergedDiagnostics = mergeCompatibleOverlappingDiagnostics(diagnostics)
    assert.deepEqual(mergedDiagnostics, [
      {
        from: 0,
        to: 3,
        message: 'Message 1',
        severity: 'error',
      },
      {
        from: 2,
        to: 5,
        message: 'Message 2',
        severity: 'error',
      },
      {
        from: 4,
        to: 7,
        message: 'Message 3',
        severity: 'error',
      },
    ])
  })

  it('should merge thousands of same-message diagnostics quickly', function () {
    const diagnostics: Diagnostic[] = []
    for (let i = 4999; i >= 0; i--) {
      diagnostics.push({
        from: i * 10,
        to: i * 10 + 5,
        message: 'Unclosed brace',
        severity: 'warning',
        source: 'linter',
      })
    }
    diagnostics.push({
      from: 5,
      to: 8,
      message: 'Unclosed brace',
      severity: 'warning',
      source: 'linter',
    })
    const start = performance.now()
    const merged = mergeCompatibleOverlappingDiagnostics(diagnostics)
    const elapsed = performance.now() - start

    assert.equal(merged.length, 5000)
    assert.equal(merged[0].from, 0)
    assert.equal(merged[0].to, 8)
    assert.equal(merged[1].from, 10)
    assert.equal(merged[1].to, 15)
    assert.isBelow(elapsed, 100)
  })

  describe('text that LaTeX does not read', function () {
    const valid: Record<string, string> = {
      'a comment environment':
        '\\begin{comment}\n$ { \\begin{x}\n\\end{comment}\na',
      'code in an environment of its own':
        '\\lstnewenvironment{py}{}{}\n\\begin{py}\nd = {"a_b": 1  # $\n\\end{py}',
      '\\newenvironment around \\verbatim':
        '\\newenvironment{out}{\\verbatim}{\\endverbatim}\n\\begin{out}\n$ {\n\\end{out}',
      'a file written with filecontents':
        '\\begin{filecontents*}{a.csv}\nx_1,$\n\\end{filecontents*}',
      '\\lstinline and \\verb': '\\lstinline|a_b{| and \\verb|50% {$|',
      '\\iffalse up to its own \\fi':
        '\\iffalse $ \\ifx a b { \\fi \\begin{x} \\fi\n\\section{A}',
      'notes after the end of the document':
        '\\begin{document}\na\n\\end{document}\n$ { \\begin{x}',
      'LaTeX3 names':
        '\\ExplSyntaxOn\n\\tl_new:N \\l_my_tl\n\\ExplSyntaxOff\na',
      '_ with the underscore package': '\\usepackage[strings]{underscore}\na_b',
      'a column in maths': '\\begin{tabular}{>{$}c<{$}}x_1\\end{tabular}',
      '\\NewDocumentEnvironment':
        '\\NewDocumentEnvironment{q}{O{} m}\n{\\begin{quote}#2}\n{\\end{quote}}',
    }
    for (const [name, text] of Object.entries(valid)) {
      it(`should accept ${name}`, function () {
        assert.deepEqual(Parse(text).errors, [])
      })
    }

    it('should still find mistakes after it, in the right place', function () {
      const text = '\\begin{comment}\n$ {\n\\end{comment}\n\\verb|%| a_b'
      const { errors } = Parse(text)
      assert.equal(errors.length, 1)
      assert.equal(errors[0].startPos, text.indexOf('_'))
      assert.equal(errors[0].row, 3)
    })

    it('should report an environment that is not closed', function () {
      const { errors } = Parse('\\begin{lstlisting}\na = {}')
      assert.equal(errors.length, 1)
    })

    it('should accept \\newenvironment and \\NewDocumentEnvironment wrapping \\begin{verbatim}', function () {
      assert.deepEqual(
        Parse(
          '\\newenvironment{out}{\\begin{verbatim}}{\\end{verbatim}}\n\\begin{out}\n$ {\n\\end{out}'
        ).errors,
        []
      )
      assert.deepEqual(
        Parse(
          '\\NewDocumentEnvironment{out}{}{\\begin{verbatim}}{\\end{verbatim}}\n\\begin{out}\n$ {\n\\end{out}'
        ).errors,
        []
      )
    })

    it('should not treat \\end{document} inside a definition as the end of the document', function () {
      const text =
        '\\newcommand{\\stopnow}{\\end{document}}\n\\begin{document}\na_b\n\\end{document}'
      const { errors } = Parse(text)
      assert.equal(errors.length, 1)
      assert.equal(errors[0].startPos, text.indexOf('_'))
    })

    it('should ignore a commented-out \\ExplSyntaxOff', function () {
      const text =
        '\\ExplSyntaxOn\n% \\ExplSyntaxOff\n\\tl_new:N \\l_my_tl\n\\ExplSyntaxOff\na'
      assert.deepEqual(Parse(text).errors, [])
    })

    it('should still check text after \\lstinline or \\mintinline delimited by %', function () {
      for (const snippet of [
        '\\lstinline%a_b% c_d',
        '\\mintinline{python}%a_b% c_d',
      ]) {
        const { errors } = Parse(snippet)
        assert.equal(errors.length, 1, snippet)
        assert.equal(errors[0].startPos, snippet.lastIndexOf('_'), snippet)
      }
    })

    it('should ignore a commented-out underscore package or verbatim definition', function () {
      assert.equal(Parse('% \\usepackage{underscore}\na_b').errors.length, 1)
      assert.equal(
        Parse(
          '% \\lstnewenvironment{center}{}{}\n\\begin{center}a_b\\end{center}'
        ).errors.length,
        1
      )
    })
  })
})
