import { FC, PropsWithChildren, useState } from 'react'
import { expect } from 'chai'
import { act, render, screen } from '@testing-library/react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import i18n from 'i18next'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import {
  Command,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import TidyBibCommand from '../../frontend/js/components/tidy-bib-command'
import { TidyBibSummaryMessage } from '../../frontend/js/components/tidy-bib-toasts'
import { minimalChange, tidyBibInView } from '../../frontend/js/tidy-bib'

const MESSY = '@misc{b,title="B"}\n@misc{a,title="A"}\n'
const TIDY = '@misc{a,\n  title = {A}\n}\n\n@misc{b,\n  title = {B}\n}\n'

function makeView(doc: string) {
  return new EditorView({
    state: EditorState.create({ doc, extensions: [history()] }),
  })
}

describe('bib-tidy in the editor', function () {
  beforeEach(function () {
    resetMeta()
  })

  describe('minimalChange', function () {
    it('replaces only what differs', function () {
      expect(minimalChange('abcXdef', 'abcYYdef')).to.deep.equal({
        from: 3,
        to: 4,
        insert: 'YY',
      })
      expect(minimalChange('same', 'same')).to.equal(null)
    })

    it('does not split surrogate pairs', function () {
      const change = minimalChange('a😀b', 'a😁b')!
      expect(change).to.deep.equal({ from: 1, to: 3, insert: '😁' })
    })
  })

  describe('tidyBibInView', function () {
    it('applies the tidy as one transaction that a single Undo reverts', function () {
      const view = makeView(MESSY)
      const result = tidyBibInView(view)
      expect(view.state.doc.toString()).to.equal(TIDY)
      expect(result.changed).to.be.true
      expect(undo(view)).to.be.true
      expect(view.state.doc.toString()).to.equal(MESSY)
      view.destroy()
    })

    it('changes nothing when the file cannot be read', function () {
      const view = makeView('@misc{a,\n  title = {x\n')
      expect(() => tidyBibInView(view)).to.throw(/^Line 2:/)
      expect(view.state.doc.toString()).to.equal('@misc{a,\n  title = {x\n')
      expect(undo(view)).to.be.false
      view.destroy()
    })
  })

  describe('the tidy-bib-file command', function () {
    let toasts: CustomEvent[]
    const onToast = (event: Event) => toasts.push(event as CustomEvent)

    beforeEach(function () {
      toasts = []
      window.addEventListener('ide:show-toast', onToast)
    })

    afterEach(function () {
      window.removeEventListener('ide:show-toast', onToast)
    })

    function renderCommand(
      doc: string,
      openDocName: string,
      permissionsLevel: 'owner' | 'readOnly' = 'owner'
    ) {
      // read by the outline once a file is open
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...window.metaAttributesCache.get('ol-ExposedSettings'),
        validRootDocExtensions: ['tex'],
      })
      const view = makeView(doc)
      const EditorViewProvider: FC<PropsWithChildren> = ({ children }) => {
        const [current, setView] = useState<EditorView | null>(view)
        return (
          <EditorViewContext.Provider value={{ view: current, setView }}>
            {children}
          </EditorViewContext.Provider>
        )
      }
      let command: Command | undefined
      function Probe() {
        command = useCommandRegistry().registry.get('tidy-bib-file')
        return null
      }
      renderWithEditorContext(
        <>
          <TidyBibCommand />
          <Probe />
        </>,
        {
          scope: { editor: { openDocName } },
          permissionsLevel,
          providers: { EditorViewProvider },
        }
      )
      return { view, command: () => command }
    }

    it('is enabled for .bib files and tidies them', function () {
      const { view, command } = renderCommand(MESSY, 'refs.bib')
      expect(command()?.disabled).to.be.false
      act(() => command()!.handler!({ location: 'command-palette' }))
      expect(view.state.doc.toString()).to.equal(TIDY)
      expect(toasts).to.have.length(1)
      expect(toasts[0].detail).to.deep.equal({
        key: 'bib-tidy:done',
        changed: true,
        entries: 2,
        duplicatesRemoved: 0,
        duplicateKeys: [],
      })
    })

    it('is disabled for other files and for read-only users', function () {
      expect(renderCommand(MESSY, 'main.tex').command()?.disabled).to.be.true
      expect(renderCommand(MESSY, 'refs.bib', 'readOnly').command()?.disabled)
        .to.be.true
    })

    it('shows the line and changes nothing when parsing fails', function () {
      const broken = '@misc{a, x = 1}\n@misc{b,\n  title = {x\n'
      const { view, command } = renderCommand(broken, 'refs.bib')
      act(() => command()!.handler!({ location: 'command-palette' }))
      expect(view.state.doc.toString()).to.equal(broken)
      expect(toasts[0].detail.key).to.equal('bib-tidy:failed')
      expect(toasts[0].detail.line).to.equal(3)
    })
  })

  describe('the summary', function () {
    before(function () {
      // the strings of locales/en.json, for as long as they are missing there
      i18n.addResourceBundle(
        'en',
        'translation',
        {
          bib_tidy_sorted_entries: 'Sorted __count__ entry',
          bib_tidy_sorted_entries_plural: 'Sorted __count__ entries',
          bib_tidy_removed_duplicates: 'removed __count__ duplicate',
          bib_tidy_removed_duplicates_plural: 'removed __count__ duplicates',
          bib_tidy_keys_used_more_than_once:
            '__count__ key used more than once: __keys__',
          bib_tidy_keys_used_more_than_once_plural:
            '__count__ keys used more than once: __keys__',
        },
        true,
        false
      )
    })

    it('says what was done', function () {
      render(
        <TidyBibSummaryMessage
          changed
          entries={42}
          duplicatesRemoved={2}
          duplicateKeys={['smith2020']}
        />
      )
      screen.getByText(
        'Sorted 42 entries, removed 2 duplicates, 1 key used more than once: smith2020'
      )
    })
  })
})
