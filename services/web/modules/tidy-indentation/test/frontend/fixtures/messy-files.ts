// LaTeX files as they arrive from many places, and how they read once tidy
// (with four spaces per level)

export const NESTED = String.raw`\documentclass{article}
\begin{document}
\begin{figure}[h]
\centering
  \begin{minipage}{0.45\textwidth}
\begin{itemize}
      \item First
\item Second
  \begin{itemize}
\item Nested
         \end{itemize}
\end{itemize}
    \end{minipage}
\caption{A figure}
      \end{figure}
\end{document}
`

export const NESTED_TIDY = String.raw`\documentclass{article}
\begin{document}
\begin{figure}[h]
    \centering
    \begin{minipage}{0.45\textwidth}
        \begin{itemize}
            \item First
            \item Second
            \begin{itemize}
                \item Nested
            \end{itemize}
        \end{itemize}
    \end{minipage}
    \caption{A figure}
\end{figure}
\end{document}
`

// the verbatim block has spaces, a tab and trailing spaces of its own
export const VERBATIM = [
  '\\begin{itemize}',
  '\\item Code:',
  '  \\begin{verbatim}',
  '  def f(x):',
  '      return x   ',
  '\ttab line',
  '',
  '   \\end{verbatim}',
  '\\item After',
  '\\end{itemize}',
  '',
].join('\n')

export const VERBATIM_TIDY = [
  '\\begin{itemize}',
  '    \\item Code:',
  '    \\begin{verbatim}',
  '  def f(x):',
  '      return x   ',
  '\ttab line',
  '',
  '   \\end{verbatim}',
  '    \\item After',
  '\\end{itemize}',
  '',
].join('\n')

export const TABULAR = String.raw`\begin{table}
\centering
\begin{tabular}{|l|r|}
\hline
Name & Value \\
  \hline
     A & 1 \\
B & 2 \\
\hline
\end{tabular}
\caption{Values}
\end{table}
`

export const TABULAR_TIDY = String.raw`\begin{table}
    \centering
    \begin{tabular}{|l|r|}
        \hline
        Name & Value \\
        \hline
        A & 1 \\
        B & 2 \\
        \hline
    \end{tabular}
    \caption{Values}
\end{table}
`

export const COMMENTS = String.raw`\begin{itemize}
% a comment line stays where it is
      %   and so does this one
\item One % a comment after text
\item Two \% not a comment
\end{itemize}
`

export const COMMENTS_TIDY = String.raw`\begin{itemize}
% a comment line stays where it is
      %   and so does this one
    \item One % a comment after text
    \item Two \% not a comment
\end{itemize}
`

// lines in math keep their own alignment and move with the line where the
// math starts
export const MATH = String.raw`\begin{itemize}
\item Display:
\[
  a + b
    = c
\]
\begin{align}
x &= 1 \\
  &= 2
\end{align}
\item Inline $a +
  b$ math
\end{itemize}
\begin{equation}
  E = mc^2
\end{equation}
`

export const MATH_TIDY = String.raw`\begin{itemize}
    \item Display:
    \[
      a + b
        = c
    \]
    \begin{align}
    x &= 1 \\
      &= 2
    \end{align}
    \item Inline $a +
      b$ math
\end{itemize}
\begin{equation}
  E = mc^2
\end{equation}
`

export const GROUPS = String.raw`\newcommand{\note}[1]{%
\textbf{Note:} #1%
}
\title{A long title
that continues}
\includegraphics[
width=\linewidth,
]{figure}
`

export const GROUPS_TIDY = String.raw`\newcommand{\note}[1]{%
    \textbf{Note:} #1%
}
\title{A long title
    that continues}
\includegraphics[
    width=\linewidth,
]{figure}
`

export const CODE = String.raw`\lstnewenvironment{python}{}{}
\begin{document}
\begin{itemize}
\item Code
\begin{python}
  def f():
      pass
\end{python}
\begin{lstlisting}
   keep me
\end{lstlisting}
\begin{minted}{c}
  int x;
\end{minted}
\begin{filecontents*}{data.txt}
  1 2
\end{filecontents*}
\item \url{https://example.org/a
   b}
\end{itemize}
\end{document}
`

export const CODE_TIDY = String.raw`\lstnewenvironment{python}{}{}
\begin{document}
\begin{itemize}
    \item Code
    \begin{python}
  def f():
      pass
\end{python}
    \begin{lstlisting}
   keep me
\end{lstlisting}
    \begin{minted}{c}
  int x;
\end{minted}
    \begin{filecontents*}{data.txt}
  1 2
\end{filecontents*}
    \item \url{https://example.org/a
   b}
\end{itemize}
\end{document}
`
