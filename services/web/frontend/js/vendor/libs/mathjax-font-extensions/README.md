# Letters for MathJax that its npm package does not hold

MathJax asks for these files when a formula has `\ce{...}` (mhchem),
`\mathbbm` (bbm), `\mathds` (dsfont) or `\mathbb` from bboldx. By default it
gets them from a public CDN. `webpack.config.js` copies them next to MathJax and
`features/mathjax/load-mathjax.ts` points MathJax to them.

They are `svg.js` of the npm packages `@mathjax/mathjax-mhchem-font-extension`,
`-bbm-`, `-dsfont-` and `-bboldx-font-extension`, version 4.1.2, unchanged, by
the MathJax Consortium, under the Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0). Take the version of `mathjax` in
`package.json` when that changes.
