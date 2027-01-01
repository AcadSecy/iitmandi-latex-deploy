import { expect } from 'chai'
import { readPictures, wordsInDrawing } from '../../frontend/js/pictures'

const read = async (files: Record<string, string>) =>
  (await readPictures(new Map(Object.entries(files)), 'main.tex'))!
const inBody = (body: string, head = '\\documentclass{article}') =>
  `${head}\n\\begin{document}\n${body}\n\\end{document}\n`

describe('the pictures of a document', function () {
  it('are found in order, with caption and number', async function () {
    const { pictures, pdf } = await read({
      'main.tex': inBody(
        `\\graphicspath{{figures/}}
\\includegraphics{logo}
\\section{Setup}
\\begin{figure}
  \\includegraphics[width=3cm, alt={The rig}]{rig.png}
  \\caption[Short]{The \\emph{rig} at Kamand}\\label{fig:rig}
\\end{figure}
\\input{two}
% \\includegraphics{old}
\\begin{verbatim}
\\includegraphics{no}
\\end{verbatim}`
      ),
      'two.tex': `\\begin{figure}
  \\begin{tikzpicture}[every node/.style={draw}]
    \\node[draw] (a) {Camera};
    \\node (b) at (2,0) {\\includegraphics{inner}};
    \\draw (a) -- node[above] {signal} (b);
  \\end{tikzpicture}
  \\caption{The parts}
\\end{figure}`,
    })
    expect(pdf).to.equal('plain')
    expect(
      pictures.map(({ name, number, caption, section, path, line }) => [
        name,
        number,
        caption,
        section,
        `${path}:${line}`,
      ])
    ).to.deep.equal([
      ['logo', '', '', '', 'main.tex:4'],
      ['rig.png', '1', 'The rig at Kamand', 'Setup', 'main.tex:7'],
      ['tikzpicture', '2', 'The parts', 'Setup', 'two.tex:2'],
    ])
    expect(pictures[1].description).to.deep.equal({ alt: 'The rig' })
    expect(pictures[1].candidates).to.include.members([
      'rig.png',
      'figures/rig.png',
    ])
    expect(pictures[2].words).to.deep.equal(['Camera', 'signal'])
    expect(pictures[2].source).to.equal(
      '\\begin{tikzpicture}[every node/.style={draw}]'
    )
  })

  it('have the caption of their part and of the whole', async function () {
    const { pictures } = await read({
      'main.tex': inBody(`\\begin{figure}
\\begin{subfigure}{4cm}\\includegraphics{a}\\caption{Before}\\end{subfigure}
\\begin{subfigure}{4cm}\\includegraphics{b}\\caption{After}\\end{subfigure}
\\subfloat[Later]{\\includegraphics{c}}
\\caption{The slope}
\\end{figure}
\\includegraphics{d}
\\captionof{figure}{Alone}`),
    })
    expect(pictures.map(({ caption }) => caption)).to.deep.equal([
      'Before · The slope',
      'After · The slope',
      'Later · The slope',
      'Alone',
    ])
  })

  it('know what the PDF can hold', async function () {
    const pdf = async (head: string) =>
      (await read({ 'main.tex': inBody('x', head) })).pdf
    expect(
      await pdf('\\DocumentMetadata{tagging=on}\n\\documentclass{article}')
    ).to.equal('tagged')
    expect(await pdf('\\documentclass[t]{beamer}')).to.equal('slides')
  })

  it('keep their id when the description changes', async function () {
    const ids = async (body: string) =>
      (await read({ 'main.tex': inBody(body) })).pictures.map(({ id }) => id)
    expect(await ids('\\includegraphics{a}\\includegraphics{a}')).to.deep.equal(
      await ids('\\includegraphics[alt={x}]{a}\\includegraphics{a}')
    )
  })

  it('are all found in a large project', async function () {
    const files: Record<string, string> = {}
    let main = ''
    for (let i = 0; i < 300; i++) {
      main += `\\input{c${i}}\n`
      files[`c${i}.tex`] =
        `\\section{S}${'Words and words. '.repeat(70)}\\begin{figure}\\includegraphics{p${i}}\\caption{C}\\end{figure}`
    }
    files['main.tex'] = inBody(main)
    const start = performance.now()
    expect((await read(files)).pictures).to.have.length(300)
    expect(performance.now() - start).to.be.below(5000)
  })

  it('read the words of a diagram', function () {
    expect(
      wordsInDrawing(
        '\\begin{axis}[xlabel={Time in s}, ylabel={Heat}]\\addplot{x};\\addlegendentry{Oven}\\end{axis}\\node at (1,1) {$x$};'
      )
    ).to.deep.equal(['Time in s', 'Heat', 'Oven'])
  })

  it('stays fast when a drawing has many node keywords without braces', function () {
    const start = performance.now()
    expect(wordsInDrawing('node a '.repeat(40_000))).to.deep.equal([])
    expect(
      wordsInDrawing('node a; '.repeat(40_000) + 'node {End}')
    ).to.deep.equal(['End'])
    expect(performance.now() - start).to.be.below(1000)
  })
})
