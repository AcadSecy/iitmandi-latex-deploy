import '../../../../../frontend/fonts/source-code-pro/source-code-pro.css'
import '../../stylesheets/help-page.scss'
import { writeHelpAsLatex } from '../help-latex'
import { setUpSourcePane } from '../source-pane'

const article = document.querySelector<HTMLElement>('.help-article')!
const partOfLine = new Map<HTMLElement, Element | null>()

const { lines, isOpen, find } = setUpSourcePane(open => {
  if (!open || partOfLine.size > 0) return
  for (const { text, element } of writeHelpAsLatex(article)) {
    const line = document.createElement('span')
    line.className = 'landing-source-line'
    // Commands and comments have colours of their own
    for (const part of text.split(/(^%.*|\\(?:[a-zA-Z@]+|.))/)) {
      if (/^[\\%]/.test(part)) {
        const span = document.createElement('span')
        const type = part.startsWith('%') ? 'comment' : 'command'
        span.className = `landing-source-${type}`
        span.textContent = part
        line.append(span)
      } else {
        line.append(part)
      }
    }
    partOfLine.set(line, element)
    lines.append(line)
  }
})

// While the source shows, a click on a part of the page finds its lines
article.addEventListener('click', event => {
  let part = event.target as Element | null
  // Links, and text that somebody selects, work as they always do
  if (!isOpen() || part!.closest('a, button')) return
  if (!window.getSelection()?.isCollapsed) return
  const written = new Set(partOfLine.values())
  while (part && part !== article && !written.has(part)) {
    part = part.parentElement
  }
  if (part && part !== article) find(line => partOfLine.get(line) === part)
})
