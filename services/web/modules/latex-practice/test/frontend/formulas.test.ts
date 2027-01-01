import { expect } from 'chai'
import { compareDrawings, Drawing, drawingOf } from '../../frontend/js/compare'
import { COMMANDS, CommandName } from '../../frontend/js/content/commands'
import { CHAPTERS, FORMULAS, LEVELS } from '../../frontend/js/content/formulas'
import { MAX_LENGTH, refusedCommand } from '../../frontend/js/tex-input'
import { startMathJax } from './helpers/mathjax'

const repeated = (values: string[]) =>
  values.filter((value, i) => values.indexOf(value) !== i)

describe('latex-practice formulas', function () {
  this.timeout(60000)
  let running: ReturnType<typeof startMathJax>
  const drawings = new Map<string, Drawing>()
  const math = (tex: string) => running.MathJax.tex2svgPromise(tex)

  const problemIn = (svg: Element) =>
    svg.querySelector('[data-mjx-error]')?.getAttribute('data-mjx-error') ??
    svg.querySelector('[fill="red"]')?.getAttribute('data-latex')

  before(async function () {
    running = startMathJax()
    for (const { id, tex } of FORMULAS) {
      drawings.set(id, drawingOf(await math(tex)))
    }
  })
  after(function () {
    return running.stop()
  })

  it('has at least 150 formulas in short levels', function () {
    expect(FORMULAS.length).to.be.at.least(150)
    for (const { id, formulas } of LEVELS) {
      expect(formulas.length, id).to.be.within(4, 8)
    }
  })

  it('names everything once', function () {
    expect(repeated(FORMULAS.map(({ id }) => id))).to.deep.equal([])
    expect(repeated(FORMULAS.map(({ name }) => name))).to.deep.equal([])
    expect(repeated(LEVELS.map(({ id }) => id))).to.deep.equal([])
    expect(repeated(CHAPTERS.map(({ id }) => id))).to.deep.equal([])
  })

  it('only has formulas that the game takes', function () {
    for (const { id, tex } of FORMULAS) {
      expect(refusedCommand(tex), id).to.be.null
      expect(tex.length, id).to.be.below(MAX_LENGTH / 2)
    }
  })

  it('typesets every formula without an error', async function () {
    for (const { id, tex } of FORMULAS) {
      expect(problemIn(await math(tex)), id).to.be.undefined
      expect(drawings.get(id)!.length, id).to.be.greaterThan(1)
    }
  })

  it('takes every formula as equal to itself, also with other spaces', async function () {
    for (const { id, tex } of FORMULAS) {
      const goal = drawings.get(id)!
      expect(
        compareDrawings(goal, drawingOf(await math(tex))).match,
        id
      ).to.equal('same')
      const loose = tex.replaceAll('\\, ', '')
      expect(
        compareDrawings(goal, drawingOf(await math(loose))).match,
        loose
      ).to.equal('same')
    }
  })

  it('has no two formulas that look the same', function () {
    for (const [i, first] of FORMULAS.entries()) {
      for (const second of FORMULAS.slice(i + 1)) {
        expect(
          compareDrawings(drawings.get(first.id)!, drawings.get(second.id)!)
            .match,
          `${first.id} and ${second.id}`
        ).not.to.equal('same')
      }
    }
  })

  it('does not take a formula with a part left out', async function () {
    for (const { id, tex } of FORMULAS) {
      const shorter = tex.replace(/[A-Za-z0-9](?=[^A-Za-z]*$)/, '')
      if (shorter === tex) continue
      const svg = await math(shorter)
      expect(
        compareDrawings(drawings.get(id)!, drawingOf(svg)).match,
        shorter
      ).not.to.equal('same')
    }
  })

  it('has hints for the commands of each formula', async function () {
    const used = new Set<CommandName>()
    for (const { id, commands } of FORMULAS) {
      expect(commands.length, id).to.be.within(1, 4)
      expect(repeated(commands), id).to.deep.equal([])
      for (const name of commands) {
        expect(COMMANDS[name], `${id}: ${name}`).to.exist
        used.add(name)
      }
    }
    expect(Object.keys(COMMANDS).filter(name => !used.has(name as CommandName)))
      .to.be.empty
    const goals = [...drawings.values()]
    for (const [name, { example, note }] of Object.entries(COMMANDS)) {
      const svg = await math(example)
      expect(problemIn(svg), name).to.be.undefined
      expect(note, name).to.match(/^\S.*\.$/)
      const drawing = drawingOf(svg)
      expect(drawing.length, name).to.be.greaterThan(0)
      for (const goal of goals) {
        expect(compareDrawings(goal, drawing).match, name).not.to.equal('same')
      }
    }
  })
})
