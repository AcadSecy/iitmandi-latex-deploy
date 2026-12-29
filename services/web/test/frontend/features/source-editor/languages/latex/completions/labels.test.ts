import { CompletionContext } from '@codemirror/autocomplete'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { refArgumentCompletionSource } from '../../../../../../../frontend/js/features/source-editor/languages/latex/complete'
import {
  Metadata,
  metadataState,
} from '../../../../../../../frontend/js/features/source-editor/extensions/language'

// | is the cursor; `known` are the labels that the server has sent
const labelsAt = async (text: string, known: string[] = []) => {
  const pos = text.indexOf('|')
  const doc = text.replace('|', '')
  const metadata = { labels: new Set(known) } as unknown as Metadata
  const state = EditorState.create({
    doc,
    extensions: [LaTeXLanguage, metadataState.init(() => metadata)],
  })
  ensureSyntaxTree(state, doc.length, 5000)
  const result = await refArgumentCompletionSource(
    new CompletionContext(state, pos, false)
  )
  return result?.options.map(option => option.label) ?? []
}

describe('label completions', function () {
  it('lists a label of the open file that was just written', async function () {
    expect(
      await labelsAt('\\section{One}\\label{sec:one}\nSee \\ref{s|}')
    ).to.deep.equal(['sec:one'])
  })

  it('lists each label once, with those of other files', async function () {
    expect(
      await labelsAt('\\label{sec:one}\\label{sec:two}\nSee \\ref{|}', [
        'sec:one',
        'fig:other',
      ])
    ).to.have.members(['sec:one', 'sec:two', 'fig:other'])
  })

  it('leaves out labels in comments and empty labels', async function () {
    expect(
      await labelsAt('% \\label{old}\n\\label{}\\label{new}\nSee \\ref{|}')
    ).to.deep.equal(['new'])
  })

  it('leaves out labels inside macro and environment definitions', async function () {
    expect(
      await labelsAt(
        '\\newcommand{\\mylabel}[1]{\\label{#1}}\n\\newenvironment{myenv}[1]{\\label{#1}}{}\n\\label{sec:real}\nSee \\ref{|}'
      )
    ).to.deep.equal(['sec:real'])
  })

  it('lists labels of the open file before the server sends metadata', async function () {
    const text = '\\section{Intro}\\label{sec:intro}\nSee \\ref{s|}'
    const pos = text.indexOf('|')
    const doc = text.replace('|', '')
    const state = EditorState.create({
      doc,
      extensions: [LaTeXLanguage],
    })
    ensureSyntaxTree(state, doc.length, 5000)
    const result = await refArgumentCompletionSource(
      new CompletionContext(state, pos, false)
    )
    expect(result?.options.map(option => option.label) ?? []).to.deep.equal([
      'sec:intro',
    ])
  })
})
