import { expect } from 'chai'
import { definedTerm, openingWords, readProject } from '../../frontend/js/cards'

const PREAMBLE = [
  '\\newtheorem{definition}{Definition}[section]',
  '\\newtheorem{thm}[definition]{Theorem}',
  '\\newtheorem*{rem*}{Remark}',
].join('\n')

const cardsOf = (body: string, preamble = PREAMBLE) =>
  readProject(
    new Map([
      [
        'main.tex',
        `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}`,
      ],
    ]),
    'main.tex'
  ).cards

describe('revision cards: finding cards', function () {
  it('makes a card of a definition with a name', function () {
    const [card] = cardsOf(
      '\\section{Groups}\n\\begin{definition}[Group]\\label{d}\nA set with \\dots\n\\end{definition}'
    )
    expect(card).to.include({
      kind: 'definition',
      title: 'Group',
      heading: 'Groups',
      path: 'main.tex',
      line: 7,
      statement: '\\label{d}\nA set with \\dots',
    })
    expect(card.section.title).to.equal('Groups')
  })

  it('takes the word that a definition sets apart as its name', function () {
    expect(
      definedTerm('A map is \\textbf{not} nice but \\emph{linear}.')
    ).to.equal('linear')
    expect(definedTerm('We call {\\em open cover:} a family')).to.equal(
      'open cover'
    )
    expect(definedTerm('Nothing here')).to.equal('')
    expect(
      cardsOf('\\begin{definition}An \\emph{ideal} is\\end{definition}')[0]
        .title
    ).to.equal('Ideal')
  })

  it('asks for an unnamed theorem by its first words', function () {
    const [card] = cardsOf(
      '\\begin{thm}Let $G$ be a finite group and $H$ a subgroup of it. Then the order of $H$ divides that of $G$.\\end{thm}'
    )
    expect(card).to.include({
      kind: 'theorem',
      title: '',
      prompt: 'Let $G$ be a finite group and',
      promptIsCut: true,
    })
    // never the whole statement
    expect(openingWords('Two lines meet once.')).to.equal('')
    expect(openingWords('\\[ x \\] is nice')).to.equal('')
  })

  it('knows names of environments that the project declares', function () {
    const kinds = cardsOf(
      [
        '\\begin{satz}[A]a\\end{satz}',
        '\\begin{main}[name=B, label=b]b\\end{main}',
        '\\begin{result}{C}{c}c\\end{result}',
        '\\begin{rem*}[D]d\\end{rem*}',
        '\\begin{mydef}{E}e\\end{mydef}',
        '\\begin{lem}[F]not declared, still a lemma\\end{lem}',
      ].join('\n'),
      [
        '\\newtheorem*{rem*}{Remark}',
        '\\newtheorem{satz}{Satz}',
        '\\declaretheorem[style=plain,name={Main theorem}]{main}',
        '\\newtcbtheorem[number within=section]{result}{Key result}{colback=red}{r}',
        '\\newenvironment{mydef}[1]{\\textbf{#1}}{}',
      ].join('\n')
    ).map(({ kind, title }) => [kind, title])
    expect(kinds).to.deep.equal([
      ['Satz', 'A'],
      ['Main theorem', 'B'],
      ['Key result', 'C'],
      ['remark', 'D'],
      ['definition', 'E'],
      ['lemma', 'F'],
    ])
  })

  it('puts a proof with its statement', function () {
    const cards = cardsOf(
      [
        '\\begin{thm}[One]\\label{one}x\\end{thm}',
        'We prove it now.',
        '\\begin{proof}first\\end{proof}',
        '\\begin{thm}[Two]\\label{two}y\\end{thm}',
        '\\section{Later}',
        '\\begin{proof}[Proof of Theorem~\\ref{two}]second\\end{proof}',
        '\\begin{definition}[Three]z\\end{definition}\\begin{proof}of nothing\\end{proof}',
      ].join('\n')
    )
    expect(cards.map(({ extra }) => extra)).to.deep.equal([
      { type: 'proof', text: 'first' },
      { type: 'proof', text: 'second' },
      null,
    ])
  })

  it('makes a card of an exercise only with its solution', function () {
    const cards = cardsOf(
      [
        '\\begin{exercise}Add $1+1$.\\end{exercise}\\begin{solution}$2$\\end{solution}',
        '\\begin{exercise}Open one.\\end{exercise}',
        '\\begin{problem}Inside?\\begin{answer}Yes.\\end{answer}\\end{problem}',
      ].join('\n')
    )
    expect(
      cards.map(({ kind, prompt, statement }) => [kind, prompt, statement])
    ).to.deep.equal([
      ['Exercise', 'Add $1+1$.', '$2$'],
      ['Problem', 'Inside?', 'Yes.'],
    ])
  })

  it('reads terms of description lists and titled blocks of slides', function () {
    const cards = cardsOf(
      [
        '\\begin{frame}{Energy}',
        '\\begin{block}{First law}Energy stays.\\end{block}',
        '\\begin{block}{}no title\\end{block}',
        '\\begin{description}[noitemsep]',
        '\\item[Work:] force times way',
        '\\item[(a)] only a letter',
        '\\end{description}',
        '\\end{frame}',
      ].join('\n')
    )
    expect(
      cards.map(({ kind, title, heading, line }) => [
        kind,
        title,
        heading,
        line,
      ])
    ).to.deep.equal([
      ['block', 'First law', 'Energy', 7],
      ['term', 'Work', 'Energy', 10],
    ])
  })

  it('makes cards of numbered equations with what leads to them', function () {
    const cards = cardsOf(
      [
        '\\section{Motion}',
        'The motion follows from this. The second law of Newton is',
        '\\begin{equation}\\label{eq:newton_two}F=ma\\end{equation}',
        '\\begin{equation*}no=number\\end{equation*}',
      ].join('\n')
    )
    expect(cards).to.have.length(1)
    expect(cards[0]).to.include({
      kind: 'equation',
      title: 'Newton two',
      prompt: 'The second law of Newton is',
    })
  })

  it('takes no card from comments, listings or twice', function () {
    const definition = '\\begin{definition}[A]a\\end{definition}'
    expect(
      cardsOf(
        [
          `% ${definition}`,
          `\\begin{verbatim}\n${definition}\n\\end{verbatim}`,
          '\\begin{definition}[Empty]\\end{definition}',
          definition,
          definition,
        ].join('\n')
      )
    ).to.have.length(1)
  })

  it('names chapters as sections and the nearest heading beside', function () {
    const [card] = cardsOf(
      '\\chapter{Rings}\\section[short]{Ideals \\label{s}}\\begin{definition}[A]a\\end{definition}'
    )
    expect(card.section.title).to.equal('Rings')
    expect(card.heading).to.equal('Ideals')
  })

  it('gives a changed card a new id and others the same', function () {
    const id = (text: string) =>
      cardsOf(`\\begin{definition}[A]${text}\\end{definition}`)[0].id
    expect(id('a  b')).to.equal(id('a b'))
    expect(id('a b')).not.to.equal(id('a c'))
  })

  it('makes no cards of a copy of the notes with blanks', function () {
    const main =
      '\\documentclass{article}\\begin{document}\\begin{definition}[A]\\label{a}One.\\end{definition}\\end{document}'
    const { cards, labels } = readProject(
      new Map([
        ['main.tex', main],
        [
          'main-blanks.tex',
          main
            .replace(
              '\\begin{document}',
              '\\DeclareRobustCommand{\\blank}[2]{\\ifshowanswers#2\\else x\\fi}\n\\begin{document}'
            )
            .replace('[A]', '[\\blank{1}{A}]'),
        ],
      ]),
      'main.tex'
    )
    expect(cards.map(({ title }) => title)).to.deep.equal(['A'])
    expect(labels.get('a')).to.equal('A')
  })
})
