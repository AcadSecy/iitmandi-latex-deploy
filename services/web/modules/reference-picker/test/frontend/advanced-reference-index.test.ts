// @ts-expect-error @babel/core has no type declarations
import { transformFileSync } from '@babel/core'
import { expect } from 'chai'
import { createElement, Fragment } from 'react'
import { render } from '@testing-library/react'
import Bib2Json from '@/features/ide-react/references/bib2json'
import AdvancedReferenceIndex, {
  type ReferenceHit,
} from '../../frontend/reference-index/advanced-reference-index'
import { highlight } from '../../frontend/components/reference-picker-modal'

function keys(result: { hits: { _source: { EntryKey: string } }[] }) {
  return result.hits.map(hit => hit._source.EntryKey)
}

function titles(result: {
  hits: { _source: { Fields: { title: string } } }[]
}) {
  return result.hits.map(hit => hit._source.Fields.title)
}

describe('AdvancedReferenceIndex', function () {
  beforeEach(function () {
    this.index = new AdvancedReferenceIndex()
    this.index.updateIndex({
      updates: [
        {
          path: 'refs.bib',
          content: `
@article{mueller2020,
  author = {M{\\"u}ller, Hans and Smith, Jane},
  title = {Deep {Learning} for {LaTeX}},
  journal = {Journal of Tests},
  year = {2020}
}
@online{kumar2024,
  author = {Kumar, Priya},
  title = {Compiling Theses Faster},
  date = {2024-03-15}
}
@book{knuth1984,
  author = {Knuth, Donald E.},
  title = {The {\\TeX}book},
  publisher = {Addison-Wesley},
  year = {1984}
}
@inproceedings{rao2019,
  author = {Rao, Anil},
  title = {Caching Figures},
  booktitle = {Proceedings of the Typesetting Conference},
  year = {2019}
}`,
        },
        {
          path: 'linked/other.bib',
          content: `@misc{linked2021, author = {Lin, Kai}, title = {Linked File Entry}, year = {2021}}`,
        },
      ],
      deletes: [],
    })
  })

  it('finds by author, title and year together', async function () {
    expect(keys(await this.index.search('muller learning 2020'))).to.deep.equal(
      ['mueller2020']
    )
  })

  it('finds a name written with a TeX accent by its accented form', async function () {
    expect(keys(await this.index.search('müller'))).to.deep.equal([
      'mueller2020',
    ])
  })

  it('finds a formula in a title by its plain text', async function () {
    const titles = {
      dollars: 'Splitting H$_2$O with light',
      braces: 'Splitting {H$_{2}$O} with light',
      roman: 'Splitting $\\mathrm{H}_2\\mathrm{O}$ with light',
      command: 'Splitting H\\textsubscript{2}O with light',
      unicode: 'Splitting H₂O with light',
      greek: 'The $\\alpha$-helix',
      price: 'From \\$5 to \\$6',
    }
    this.index.updateIndex({
      updates: [
        {
          path: 'formulas.bib',
          content: Object.entries(titles)
            .map(([key, title]) => `@article{${key}_a, title = {${title}}}`)
            .concat('@article{two_a, title = {Cost \\$7}, author = {\\$Smith}}')
            .join('\n'),
        },
      ],
      deletes: [],
    })
    expect(keys(await this.index.search('h2o'))).to.deep.equal([
      'dollars_a',
      'braces_a',
      'roman_a',
      'command_a',
      'unicode_a',
    ])
    // The parser drops the braces, so both spellings read the same
    expect(keys(await this.index.search('H$_2$O'))).to.deep.equal([
      'dollars_a',
      'braces_a',
    ])
    expect(keys(await this.index.search('alpha-helix'))).to.deep.equal([
      'greek_a',
    ])
    expect(keys(await this.index.search('$5 $6'))).to.deep.equal(['price_a'])
    expect(keys(await this.index.search('price_a'))).to.deep.equal(['price_a'])
    // Dollar signs in two fields are not a formula
    expect(keys(await this.index.search('7Smith'))).to.deep.equal([])
  })

  it('finds a title that has braces in it', async function () {
    expect(keys(await this.index.search('deep learning'))).to.deep.equal([
      'mueller2020',
    ])
    expect(keys(await this.index.search('texbook'))).to.deep.equal([
      'knuth1984',
    ])
  })

  it('finds a biblatex entry by the year in its date field', async function () {
    expect(keys(await this.index.search('kumar 2024'))).to.deep.equal([
      'kumar2024',
    ])
  })

  it('finds by book title, publisher and the second author', async function () {
    expect(
      keys(await this.index.search('typesetting conference'))
    ).to.deep.equal(['rao2019'])
    expect(keys(await this.index.search('addison'))).to.deep.equal([
      'knuth1984',
    ])
    expect(keys(await this.index.search('smith'))).to.deep.equal([
      'mueller2020',
    ])
  })

  it('searches every .bib file and forgets a deleted one', async function () {
    expect(keys(await this.index.search('linked'))).to.deep.equal([
      'linked2021',
    ])
    this.index.updateIndex({ updates: [], deletes: ['linked/other.bib'] })
    expect(keys(await this.index.search('linked'))).to.deep.equal([])
  })

  for (const [name, content] of [
    ['empty', ''],
    ['whitespace-only', ' \n\t\r '],
  ]) {
    it(`forgets old entries when a file becomes ${name}`, async function () {
      expect(() =>
        this.index.updateIndex({
          updates: [{ path: 'refs.bib', content }],
          deletes: [],
        })
      ).not.to.throw()
      expect([...this.index.getKeys()]).to.deep.equal(['linked2021'])
      expect(keys(await this.index.search(''))).to.deep.equal(['linked2021'])
      expect(keys(await this.index.search('muller'))).to.deep.equal([])
    })
  }

  for (const [name, content, expected] of [
    ['an unclosed brace', '@misc{broken, title = {Unclosed', ['before']],
    ['garbage between entries', 'this is not BibTeX', ['before', 'after']],
    ['an entry with no key', '@misc{, title = {No key}}', ['before', 'after']],
  ] as const) {
    it(`keeps good entries and forgets old ones with ${name}`, async function () {
      const contentWithGoodEntries = `@misc{before, title = {Before}}
${content}
@misc{after, title = {After}}`
      expect(() =>
        this.index.updateIndex({
          updates: [{ path: 'refs.bib', content: contentWithGoodEntries }],
          deletes: [],
        })
      ).not.to.throw()
      // The parser cannot recover entries after an unclosed field. A keyless
      // entry may produce a synthetic key; check the valid entries separately.
      const stored = [...this.index.getKeys()]
      expect(stored).to.include.members([...expected, 'linked2021'])
      if (name !== 'an entry with no key') {
        expect(stored).to.deep.equal([...expected, 'linked2021'])
      }
      for (const key of ['mueller2020', 'kumar2024', 'knuth1984', 'rao2019']) {
        expect(stored).not.to.include(key)
        expect(keys(await this.index.search(key))).to.deep.equal([])
      }
      for (const key of expected) {
        const { hits } = await this.index.search(key)
        expect(keys({ hits })).to.deep.equal([key])
        expect(hits[0]._source.Fields.title).to.equal(
          key === 'before' ? 'Before' : 'After'
        )
      }
      expect(keys(await this.index.search('muller'))).to.deep.equal([])
      expect(keys(await this.index.search('linked'))).to.deep.equal([
        'linked2021',
      ])
    })
  }

  it('keeps the first definition of a key that two .bib files share', async function () {
    const index = new AdvancedReferenceIndex()
    const fileA = { path: 'a.bib', content: '@misc{shared, title = {From A}}' }
    const fileB = { path: 'b.bib', content: '@misc{shared, title = {From B}}' }
    index.updateIndex({ updates: [fileA, fileB], deletes: [] })
    // the copy from the file indexed first is the one shown
    expect(titles(await index.search('shared'))).to.deep.equal(['From A'])

    // editing the second file does not make its copy win
    index.updateIndex({ updates: [fileB], deletes: [] })
    expect(titles(await index.search('shared'))).to.deep.equal(['From A'])

    // deleting the first file falls back to the second copy
    index.updateIndex({ updates: [], deletes: ['a.bib'] })
    expect(titles(await index.search('shared'))).to.deep.equal(['From B'])
    expect([...index.getKeys()]).to.deep.equal(['shared'])
  })

  it('names every file that defines a shared key', async function () {
    const index = new AdvancedReferenceIndex()
    const fileA = { path: 'a.bib', content: '@misc{shared, title = {From A}}' }
    const fileB = { path: 'b.bib', content: '@misc{shared, title = {From B}}' }
    const fileC = { path: 'c.bib', content: '@misc{alone, title = {Only C}}' }
    index.updateIndex({ updates: [fileA, fileB, fileC], deletes: [] })
    const hits = async (query: string) =>
      (await index.search(query)).hits as ReferenceHit[]

    expect((await hits('shared'))[0].files).to.deep.equal(['a.bib', 'b.bib'])
    expect((await hits('alone'))[0]).not.to.have.property('files')
    // the empty query lists the same warning
    const listed = (await hits('')).find(h => h._source.EntryKey === 'shared')
    expect(listed?.files).to.deep.equal(['a.bib', 'b.bib'])

    // delete one copy: the warning goes
    index.updateIndex({ updates: [], deletes: ['a.bib'] })
    expect((await hits('shared'))[0]).not.to.have.property('files')
    expect(titles(await index.search('shared'))).to.deep.equal(['From B'])

    // add it back: indexed after b.bib now, so b.bib's copy is shown first
    index.updateIndex({ updates: [fileA], deletes: [] })
    expect((await hits('shared'))[0].files).to.deep.equal(['b.bib', 'a.bib'])
    expect(titles(await index.search('shared'))).to.deep.equal(['From B'])

    // moving the key between files keeps one entry and the right files
    index.updateIndex({
      updates: [
        { path: 'b.bib', content: '@misc{other, title = {Other}}' },
        { path: 'c.bib', content: '@misc{shared, title = {From C}}' },
      ],
      deletes: [],
    })
    expect(keys(await index.search('shared'))).to.deep.equal(['shared'])
    expect((await hits('shared'))[0].files).to.deep.equal(['c.bib', 'a.bib'])
    expect([...index.getKeys()].sort()).to.deep.equal(['other', 'shared'])
  })

  it('updates the displayed copy and removes the warning when the other file is deleted', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        { path: 'a.bib', content: '@misc{shared, title = {From A}}' },
        { path: 'b.bib', content: '@misc{shared, title = {From B}}' },
      ],
      deletes: [],
    })
    index.updateIndex({
      updates: [
        { path: 'a.bib', content: '@misc{shared, title = {Edited A}}' },
      ],
      deletes: [],
    })
    const { hits } = await index.search('edited')
    expect(hits).to.have.lengthOf(1)
    expect(hits[0]._source.EntryKey).to.equal('shared')
    expect(hits[0]._source.Fields.title).to.equal('Edited A')
    expect((hits[0] as ReferenceHit).files).to.deep.equal(['a.bib', 'b.bib'])

    index.updateIndex({ updates: [], deletes: ['b.bib'] })
    const remaining = (await index.search('shared')).hits
    expect(remaining).to.have.lengthOf(1)
    expect(remaining[0]._source.Fields.title).to.equal('Edited A')
    expect(remaining[0]).not.to.have.property('files')
  })

  it('gives each file its own copy of a shared key', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        { path: 'extra.bib', content: '@misc{shared, title = {From extra}}' },
        { path: 'refs.bib', content: '@misc{shared, title = {From refs}}' },
      ],
      deletes: [],
    })
    const [hit] = (await index.search('shared')).hits as ReferenceHit[]
    expect(hit.files).to.deep.equal(['extra.bib', 'refs.bib'])
    expect(hit.copies?.map(copy => copy.Fields.title)).to.deep.equal([
      'From extra',
      'From refs',
    ])

    index.updateIndex({ updates: [], deletes: ['extra.bib'] })
    const [alone] = (await index.search('shared')).hits as ReferenceHit[]
    expect(alone).not.to.have.property('copies')
  })

  it('finds a shared key by the fields of any copy', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        { path: 'extra.bib', content: '@misc{shared, title = {From extra}}' },
        { path: 'refs.bib', content: '@misc{shared, title = {From refs}}' },
      ],
      deletes: [],
    })
    const [hit] = (await index.search('from refs')).hits as ReferenceHit[]
    expect(hit._source.Fields.title).to.equal('From extra')
    expect(hit.files).to.deep.equal(['extra.bib', 'refs.bib'])

    index.updateIndex({ updates: [], deletes: ['refs.bib'] })
    expect((await index.search('from refs')).hits).to.have.lengthOf(0)
  })

  it('lists a key repeated inside one file once, with every copy', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'a.bib',
          content: '@misc{twice, title = {One}}\n@misc{twice, title = {Two}}',
        },
      ],
      deletes: [],
    })
    for (const query of ['twice', 'two']) {
      const hits = (await index.search(query)).hits as ReferenceHit[]
      expect(hits).to.have.lengthOf(1)
      expect(hits[0].files).to.deep.equal(['a.bib', 'a.bib'])
      expect(hits[0].copies?.map(copy => copy.Fields.title)).to.deep.equal([
        'One',
        'Two',
      ])
    }
  })

  it('does not take @string macros for repeated entries', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'a.bib',
          content:
            '@string{a = {A}}\n@string{b = {B}}\n@misc{one, title = {One}}',
        },
      ],
      deletes: [],
    })
    const { hits } = await index.search('')
    expect(keys({ hits })).to.deep.equal(['one'])
    expect(hits[0]).not.to.have.property('files')
  })

  it('finds a name however its accent is written', async function () {
    const index = new AdvancedReferenceIndex()
    const forms = [
      'M{\\"u}ller',
      'M\\"uller',
      'M\\"{u}ller',
      'Müller',
      '{M\\"{u}ller}',
    ]
    index.updateIndex({
      updates: [
        {
          path: 'a.bib',
          content: forms
            .map((name, i) => `@misc{form${i}, author = {${name}, Ann}}`)
            .join('\n'),
        },
        {
          path: 'b.bib',
          content: `@misc{emile, author = {\\'{E}mile Zola}}
@misc{cech, author = {\\v{C}ech, Eduard}}
@misc{erdos, author = {Erd\\H{o}s, Paul}}
@misc{garcia, author = {Garc\\'{\\i}a, Lu\\'is}}`,
        },
      ],
      deletes: [],
    })
    const all = forms.map((_, i) => `form${i}`)
    expect(keys(await index.search('muller'))).to.deep.equal(all)
    expect(keys(await index.search('müller'))).to.deep.equal(all)
    expect(keys(await index.search('emile'))).to.deep.equal(['emile'])
    expect(keys(await index.search('cech'))).to.deep.equal(['cech'])
    expect(keys(await index.search('erdos'))).to.deep.equal(['erdos'])
    expect(keys(await index.search('garcia luis'))).to.deep.equal(['garcia'])
    const { hits } = await index.search('garcia luis')
    expect(hits[0]._source.Fields.author).to.equal('García, Luís')
  })

  it('finds protected and macro-heavy names without corrupting displayed fields', async function () {
    const index = new AdvancedReferenceIndex()
    const names = [
      [String.raw`{{M\"uller}}`, 'Müller', 'muller'],
      [String.raw`{\relax Ch}ristoph`, 'Christoph', 'christoph'],
      [String.raw`{\"{U}}ber`, 'Über', 'uber'],
      [String.raw`\textsc{Smith}`, 'Smith', 'smith'],
      [String.raw`{\'E}cole`, 'École', 'ecole'],
      ['Müller', 'Müller', 'muller'],
      ['Søren', 'Søren', 'soren'],
    ]
    index.updateIndex({
      updates: [
        {
          path: 'names.bib',
          content: names
            .map(
              ([name], i) => `@misc{name${i},
  author = {${name}}, title = {${name}}, journal = {${name}}
}`
            )
            .join('\n'),
        },
      ],
      deletes: [],
    })
    for (const [i, [, displayed, query]] of names.entries()) {
      const { hits } = await index.search(query)
      const hit = hits.find(hit => hit._source.EntryKey === `name${i}`)
      expect(hit, query).not.to.equal(undefined)
      for (const field of ['author', 'title', 'journal']) {
        expect(hit!._source.Fields[field], field).to.equal(displayed)
      }
    }
  })

  it('converts bare dot and macron accents without changing escaped punctuation', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'punctuation.bib',
          content: String.raw`@misc{accents,
  title = {\.Zolc and \=Anand}
}
@misc{punctuation,
  title = {Quoted \" words \" and \' punctuation \' with \. and \= plus \& 50\%}
}`,
        },
      ],
      deletes: [],
    })
    expect(keys(await index.search('zolc anand'))).to.deep.equal(['accents'])
    expect(titles(await index.search('zolc anand'))).to.deep.equal([
      'Żolc and Ānand',
    ])
    expect(keys(await index.search('words punctuation & 50%'))).to.deep.equal([
      'punctuation',
    ])
    expect(titles(await index.search('words punctuation'))).to.deep.equal([
      `Quoted " words " and ' punctuation ' with . and = plus & 50%`,
    ])
  })

  it('leaves a line break before the words relax and textsc alone', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'breaks.bib',
          content: String.raw`@misc{relax, title = {Stay\\relax}}
@misc{textsc, title = {Line\\textsc{Two}}}
@misc{after, title = {After}}`,
        },
      ],
      deletes: [],
    })
    expect([...index.getKeys()]).to.deep.equal(['relax', 'textsc', 'after'])
    expect(titles(await index.search('after'))).to.deep.equal(['After'])
  })

  it('leaves a line break before a quote and letter alone', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'quote.bib',
          content: String.raw`@misc{quote, title = {Line\\"u and {\"o}}}`,
        },
      ],
      deletes: [],
    })
    expect(titles(await index.search('quote'))).to.deep.equal([
      String.raw`Line\"u and ö`,
    ])
  })

  it('keeps keys with punctuation exactly as written', async function () {
    const index = new AdvancedReferenceIndex()
    const written = [
      'smith:2020a',
      'doe-2019_v2',
      'van.der.berg/2018',
      'Lee+Kim2021',
      "o'brien2017",
    ]
    index.updateIndex({
      updates: [
        {
          path: 'p.bib',
          content: written
            .map(key => `@misc{${key}, author = {M\\"uller, X}, title = {T}}`)
            .join('\n'),
        },
      ],
      deletes: [],
    })
    expect([...index.getKeys()]).to.deep.equal(written)
    expect(keys(await index.search('muller'))).to.deep.equal(written)
    expect(keys(await index.search('smith:2020a'))).to.deep.equal([
      'smith:2020a',
    ])
    expect(keys(await index.search('van.der'))).to.deep.equal([
      'van.der.berg/2018',
    ])
  })

  it('finds by keyword', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'k.bib',
          content:
            '@article{das2022, author = {Das, Ravi}, title = {A Study}, keywords = {graph neural networks, chemistry}, year = {2022}}',
        },
      ],
      deletes: [],
    })
    expect(keys(await index.search('neural chemistry'))).to.deep.equal([
      'das2022',
    ])
  })

  it('finds letters that have no separate accent mark', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'u.bib',
          content: `@book{kierkegaard1843, author = {Kierkegaard, Søren}, title = {Either Or}, year = {1843}}
@article{lukasiewicz1920, author = {Łukasiewicz, Jan}, title = {On Three-Valued Logic}, year = {1920}}`,
        },
      ],
      deletes: [],
    })
    expect(keys(await index.search('soren'))).to.deep.equal(['kierkegaard1843'])
    expect(keys(await index.search('lukasiewicz'))).to.deep.equal([
      'lukasiewicz1920',
    ])
  })

  it('highlights the accented letters that an unaccented query matched', function () {
    const { container } = render(
      createElement(
        Fragment,
        null,
        highlight('Müller, Søren', ['muller', 'soren'])
      )
    )
    const marked = [...container.querySelectorAll('.found-token')].map(
      el => el.textContent
    )
    expect(marked).to.deep.equal(['Müller', 'Søren'])
    expect(container.textContent).to.equal('Müller, Søren')

    // an accent stored as its own character stays with the marked letter
    const decomposed = render(
      createElement(Fragment, null, highlight('Müller', ['muller']))
    )
    expect(
      decomposed.container.querySelector('.found-token')?.textContent
    ).to.equal('Müller')
  })

  it('searches 500 entries quickly', async function () {
    const content = Array.from(
      { length: 500 },
      (_, i) =>
        `@article{key${i}, author = {Author ${i}, Some}, title = {Title number ${i}}, journal = {Journal ${i % 7}}, year = {${1990 + (i % 30)}}}`
    ).join('\n')
    const index = new AdvancedReferenceIndex()
    index.updateIndex({ updates: [{ path: 'big.bib', content }], deletes: [] })
    const start = performance.now()
    const result = await index.search('title 2019 journal')
    const elapsed = performance.now() - start
    expect(keys(result)).to.have.lengthOf(16)
    expect(elapsed).to.be.below(50)
  })

  it('reads special letters in braces, as Mendeley exports them', async function () {
    const index = new AdvancedReferenceIndex()
    const content = String.raw`@article{Skard2020,
annote = {A note with \{ an escaped brace},
author = {Sk{\aa}rd, Bj{\o}rn and {\AA}berg, Micha\l{} and Stra{\ss}e, Ma{\'{\i}}ra and Kay{\i}, {\AE}gir},
file = {:C$\backslash$:/Users/x/Sk{\aa}rd - 2020.pdf:pdf},
mendeley-groups = {Test},
title = {{A study of \emph{Aedes} in {\O}resund{\ldots}}},
year = {2020}
}`
    index.updateIndex({ updates: [{ path: 'm.bib', content }], deletes: [] })
    const [hit] = (await index.search('Skård')).hits
    expect(hit._source.Fields.author).to.equal(
      'Skård, Bjørn and Åberg, Michał and Straße, Maíra and Kayı, Ægir'
    )
    expect(hit._source.Fields.title).to.equal('A study of Aedes in Øresund…')
  })

  it('keeps the fields after a brace that Mendeley escaped', function () {
    const entries = new AdvancedReferenceIndex().parseEntries(
      String.raw`@article{Set2020,
abstract = {We use {\{}A{\}}, then {\{}B{\}} and stop at {\{}C{\}}},
author = {Rao, Anil},
title = {{Sets {\{}x{\}} in use}},
year = {2020}
}
@article{Next2021,
title = {After},
year = {2021}
}`
    )
    expect(entries.map(entry => entry.Fields.title)).to.deep.equal([
      'Sets {x} in use',
      'After',
    ])
    expect(entries[0].Fields.author).to.equal('Rao, Anil')
    expect(entries[0].Fields.year).to.equal('2020')
  })

  it('still reads a malformed {\\} at the end of a field', function () {
    const entries = new AdvancedReferenceIndex().parseEntries(
      String.raw`@article{a, author = {Rao {\}}, title = {First {\}}}
@article{b, title = {Second}}`
    )
    expect(entries.map(entry => entry.EntryKey)).to.deep.equal(['a', 'b'])
    expect(entries[0].Fields.title).to.equal('First }')
  })

  it('keeps what follows a malformed {\\} before a comment or odd field name', function () {
    const entries = new AdvancedReferenceIndex().parseEntries(
      String.raw`@article{a, title = {First {\}}, % checked
year = {2020}}
@article{b, title = {Second {\}}, bdsk:url-1 = {x}, year = {2021}}
@article{c, year = {2022}, title = {Third {\}}}
% the next one is new
@article{d, title = {Fourth}, year = {2023}}`
    )
    expect(
      entries.map(entry => [entry.EntryKey, entry.Fields.year])
    ).to.deep.equal([
      ['a', '2020'],
      ['b', '2021'],
      ['c', '2022'],
      ['d', '2023'],
    ])
  })

  it('builds the parser without polyfill imports, which would drop its CommonJS export', function () {
    const built = transformFileSync(
      'frontend/js/features/ide-react/references/bib2json.js',
      {
        caller: {
          name: 'babel-loader',
          supportsStaticESM: true,
          supportsDynamicImport: true,
        },
      }
    )
    expect(built?.code).to.include('module.exports = BibtexParser')
    expect(built?.code).not.to.match(/^import /m)
  })

  it('reads accents in every form that reference managers write', async function () {
    const names: Record<string, string> = {
      "Mart{\\'\\i}nez, Jos\\'e": 'Martínez, José',
      "Garc\\'{\\i}a, A.": 'García, A.',
      'Ha{\\v s}ek, J.': 'Hašek, J.',
      'Gon{\\c c}alves, M.': 'Gonçalves, M.',
      'K{\\d{r}}{\\d{s}}{\\d{n}}a, {\\=A}. {\\d S}.': 'Kṛṣṇa, Ā. Ṣ.',
      'Erd{\\H{o}}s, P. and S{\\k{e}}k, W.': 'Erdős, P. and Sęk, W.',
      '{\\.I}nan, {\\u G}. and {\\r A}s, B.': 'İnan, Ğ. and Ås, B.',
    }
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'names.bib',
          content: Object.keys(names)
            .map((name, i) => `@misc{n${i}, author = {${name}}}`)
            .join('\n'),
        },
      ],
      deletes: [],
    })
    expect(
      (await index.search('')).hits.map(hit => hit._source.Fields.author)
    ).to.deep.equal(Object.values(names))
    for (const [query, key] of [
      ['martinez', 'n0'],
      ['garcia', 'n1'],
      ['hasek', 'n2'],
      ['goncalves', 'n3'],
      ['krsna', 'n4'],
    ]) {
      expect(keys(await index.search(query))).to.deep.equal([key])
    }
  })

  it('shows no commands for old font switches, dashes and addresses', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'titles.bib',
          content: String.raw`@misc{a, title = {{\em Mus musculus} and {\it E. coli}}}
@misc{b, title = {Up{\textendash}down {\textquotedblleft}now{\textquotedblright}}}
@misc{c, title = {Data at \url{https://example.org/a}}}`,
        },
      ],
      deletes: [],
    })
    expect(titles(await index.search(''))).to.deep.equal([
      'Mus musculus and E. coli',
      'Up–down “now”',
      'Data at https://example.org/a',
    ])
  })

  it('reads the journal of a biblatex entry and the editor of a book', async function () {
    const index = new AdvancedReferenceIndex()
    index.updateIndex({
      updates: [
        {
          path: 'biblatex.bib',
          content: `@article{a, author = {Rao, Anil}, title = {One}, journaltitle = {Annals of Testing}, date = {2021-03}}
@book{b, editor = {Kumar, Priya}, title = {Collected Papers}, year = {2019}}
@book{c, author = {Sen, A.}, editor = {Das, B.}, title = {Both}, year = {2018}}`,
        },
      ],
      deletes: [],
    })
    expect(keys(await index.search('annals of testing'))).to.deep.equal(['a'])
    expect(keys(await index.search('kumar'))).to.deep.equal(['b'])
    const fields = (await index.search('')).hits.map(hit => hit._source.Fields)
    expect(fields.map(f => f.author)).to.deep.equal([
      'Rao, Anil',
      'Kumar, Priya',
      'Sen, A.',
    ])
    expect(fields[0].journal).to.equal('Annals of Testing')
  })

  it('tries the LaTeX conversions only on fields with a backslash', function () {
    const conversions = (
      Bib2Json.prototype as unknown as { CHARCONV_: [RegExp, string][] }
    ).CHARCONV_
    let tried = 0
    conversions.unshift([
      {
        [Symbol.replace](text: string) {
          tried++
          return text
        },
      } as unknown as RegExp,
      '',
    ])
    try {
      const index = new AdvancedReferenceIndex()
      const entry = index.parseEntries(
        "@article{a, author = {Rao, Anil}, title = {Caf\\'{e} \\& life}, journal = {Plain}, year = {2020}}"
      )[0]
      expect(entry.Fields.title).to.equal('Café & life')
      expect(tried).to.equal(1)
    } finally {
      conversions.shift()
    }
  })

  it('skips EndNote entries with an empty citation key instead of using the first field name as a key', function () {
    const index = new AdvancedReferenceIndex()
    const entries = index.parseEntries(
      [
        '@article{,',
        '  author = {Smith, John},',
        '  title = {No Key Entry},',
        '  year = {2020}',
        '}',
        '@article{after2021,',
        '  author = {Lee, Kai},',
        '  title = {Valid Entry},',
        '  year = {2021}',
        '}',
      ].join('\n')
    )
    expect(entries.map(entry => entry.EntryKey)).to.deep.equal(['after2021'])
    expect(entries[0].Fields.author).to.equal('Lee, Kai')
    expect(entries[0].Fields.title).to.equal('Valid Entry')
  })

  it('reads the entry after a bare @comment line', function () {
    const index = new AdvancedReferenceIndex()
    const entries = index.parseEntries(
      [
        '@comment exported by reference manager',
        '@article{real2022, title = {Real Entry}}',
        '@comment bare with CR\r@article{afterCr2023, title = {After CR}}',
        '@Comment{jabref-meta: databaseType:bibtex;}',
        '@commentary{last2024, title = {Unusual type}}',
      ].join('\n')
    )
    expect(
      entries.map(entry => [entry.EntryKey, entry.Fields.title])
    ).to.deep.equal([
      ['real2022', 'Real Entry'],
      ['afterCr2023', 'After CR'],
      ['last2024', 'Unusual type'],
    ])
  })

  for (const block of [
    '@comment{ draft note',
    '@comment( draft note',
    '@comment { draft note',
    '@comment{ literal \\{ }',
    '@preamble{ "\\newcommand{\\lp}{\\{}" }',
    '@preamble{"{"}',
  ]) {
    it(`keeps the entries after ${block}`, function () {
      const index = new AdvancedReferenceIndex()
      const entries = index.parseEntries(
        `${block}\n@article{smith2020, title={Real}, year={2020}}`
      )
      expect(entries.map(entry => entry.EntryKey)).to.deep.equal(['smith2020'])
    })
  }

  it('ends a quoted value at a quote that is not escaped', function () {
    const index = new AdvancedReferenceIndex()
    const titles = (title: string) =>
      index
        .parseEntries(
          `@article{a, title = "${title}", journal = "Physics"}\n@book{b, title = {B}}`
        )
        .map(entry => [entry.Fields.title, entry.Fields.journal ?? ''])
    for (const title of ['Line\\\\', 'Schr\\\\\\"odinger', 'Schr\\"odinger']) {
      const [first, second] = titles(title)
      expect(first[1], title).to.equal('Physics')
      expect(second[0], title).to.equal('B')
    }
  })

  it('closes a quoted field value ending in an escaped backslash without dropping later entries', function () {
    const index = new AdvancedReferenceIndex()
    const entries = index.parseEntries(
      [
        '@article{first2020,',
        '  author = {Ada, Lovelace},',
        '  title = "Line\\\\",',
        '  year = {2020}',
        '}',
        '@article{second2021,',
        '  author = {Grace, Hopper},',
        '  title = {Still Found},',
        '  year = {2021}',
        '}',
      ].join('\n')
    )
    expect(entries.map(entry => entry.EntryKey)).to.deep.equal([
      'first2020',
      'second2021',
    ])
    expect(entries[0].Fields.year).to.equal('2020')
    expect(entries[1].Fields.title).to.equal('Still Found')
  })
})
