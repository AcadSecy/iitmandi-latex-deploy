import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  findLengths,
  findProseInSettings,
  isSettingsArgument,
} from '@/features/source-editor/extensions/spelling/latex-settings'

function parse(doc: string) {
  const state = EditorState.create({
    doc,
    extensions: [LaTeXLanguage],
  })
  const tree = ensureSyntaxTree(state, doc.length, 5000)
  if (!tree) throw new Error(`Failed to parse: ${doc}`)
  return { state, tree }
}

function nodeContaining(doc: string, needle: string, preferredName?: string) {
  const target = doc.indexOf(needle)
  if (target === -1) throw new Error(`Needle not found: ${needle}`)
  const end = target + needle.length
  const { state, tree } = parse(doc)
  let found: any = null
  tree.iterate({
    enter(node) {
      if (node.from <= target && node.to >= end) {
        if (!preferredName || node.name === preferredName) {
          found = node.node
        }
      }
    },
  })
  if (!found) throw new Error(`No node for ${needle} in ${doc}`)
  return { state, node: found }
}

describe('latex-settings', function () {
  describe('isSettingsArgument', function () {
    it('classifies settings vs prose arguments for commands, starred commands, and environments', function () {
      const starred = String.raw`\hspace*{2cm}`
      const starredNode = nodeContaining(starred, '{2cm}')
      expect(isSettingsArgument(starredNode.state, starredNode.node)).to.equal(
        true
      )

      const tcb = String.raw`\newtcbtheorem[init]{mythm}{My Theorem}{colback=red}{th}`
      const parsedTcb = parse(tcb)
      const argFlags: [string, boolean][] = []
      parsedTcb.tree.iterate({
        enter(node) {
          if (node.name.endsWith('Argument')) {
            argFlags.push([
              tcb.slice(node.from, node.to),
              isSettingsArgument(parsedTcb.state, node),
            ])
          }
        },
      })
      expect(argFlags).to.deep.equal([
        ['[init]', true],
        ['{mythm}', true],
        ['{My Theorem}', false],
        ['{colback=red}', true],
        ['{th}', true],
      ])
    })

    it('keeps prose optional arguments on captions and theorem environments while treating key=value options as settings', function () {
      const caption = String.raw`\caption[A=B short title]{Full}`
      const capOpt = nodeContaining(
        caption,
        '[A=B short title]',
        'OptionalArgument'
      )
      expect(isSettingsArgument(capOpt.state, capOpt.node)).to.equal(false)

      const thm = String.raw`\begin{theorem}[Note: x=1 holds]`
      const thmOpt = nodeContaining(
        thm,
        '[Note: x=1 holds]',
        'OptionalArgument'
      )
      expect(isSettingsArgument(thmOpt.state, thmOpt.node)).to.equal(false)

      const img = String.raw`\includegraphics[width=0.5\textwidth]{fig.png}`
      const imgOpt = nodeContaining(
        img,
        '[width=0.5\\textwidth]',
        'OptionalArgument'
      )
      expect(isSettingsArgument(imgOpt.state, imgOpt.node)).to.equal(true)

      const plainOpt = String.raw`\foo[plain note]{bar}`
      const plainNode = nodeContaining(
        plainOpt,
        '[plain note]',
        'OptionalArgument'
      )
      expect(isSettingsArgument(plainNode.state, plainNode.node)).to.equal(
        false
      )
    })

    it('treats leading environment arguments as settings according to the environment map', function () {
      const wrap = String.raw`\begin{wrapfigure}{r}{0.4\textwidth} Body`
      const parsed = parse(wrap)
      const args: [string, boolean][] = []
      parsed.tree.iterate({
        enter(node) {
          if (node.name.endsWith('Argument')) {
            args.push([
              wrap.slice(node.from, node.to),
              isSettingsArgument(parsed.state, node),
            ])
          }
        },
      })
      expect(args).to.deep.equal([
        ['{r}', true],
        ['{0.4\\textwidth}', true],
      ])
    })
  })

  describe('findProseInSettings', function () {
    it('extracts braced and unbraced prose values without matching unrelated keys', function () {
      const braced = String.raw`\hypersetup{pdftitle={My Thesis}, my_title={NotProse}, pdfauthor=Alice}`
      const titleHit = nodeContaining(braced, 'My Thesis', 'Normal')
      expect(
        findProseInSettings(titleHit.state, titleHit.node).map(r =>
          braced.slice(r.from, r.to)
        )
      ).to.deep.equal(['My Thesis'])

      const customHit = nodeContaining(braced, 'NotProse', 'Normal')
      expect(
        findProseInSettings(customHit.state, customHit.node)
      ).to.deep.equal([])

      const unbraced = String.raw`\begin{tcolorbox}[title=Hello \emph{world}, colback=red]`
      const emphHit = nodeContaining(unbraced, 'world', 'Normal')
      expect(
        findProseInSettings(emphHit.state, emphHit.node).map(r =>
          unbraced.slice(r.from, r.to)
        )
      ).to.deep.equal(['world'])

      const colHit = nodeContaining(unbraced, 'red', 'Normal')
      expect(findProseInSettings(colHit.state, colHit.node)).to.deep.equal([])

      const commaAfter = String.raw`\begin{tcolorbox}[title=Hello, colback=red, subtitle=Sub]`
      const firstHit = nodeContaining(commaAfter, 'title=Hello', 'Normal')
      expect(
        findProseInSettings(firstHit.state, firstHit.node).map(r =>
          commaAfter.slice(r.from, r.to)
        )
      ).to.deep.equal(['Hello', 'Sub'])
    })
  })

  describe('findLengths', function () {
    it('matches lengths, units, and cmidrule trim specs without matching words', function () {
      const text =
        'Use 1.5cm, 12 pt, .5in, 5kHz, 20dB, and \\cmidrule[0.4pt](lr){2-3} not 10 mmx or two cm.'
      const hits = findLengths(text).map(r => text.slice(r.from, r.to))
      expect(hits).to.deep.equal([
        '1.5cm',
        '12 pt',
        '.5in',
        '5kHz',
        '20dB',
        '0.4pt',
        '\\cmidrule[0.4pt](lr){2-3}',
      ])
    })
  })
})
