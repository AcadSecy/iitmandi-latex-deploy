// A pane on the right with the LaTeX source of the page
const OPEN_CLASS = 'landing-source-open'

export function setUpSourcePane(onToggle: (open: boolean) => void) {
  const pane = document.querySelector<HTMLElement>('#source')!
  const lines = pane.querySelector<HTMLElement>('#source-lines')!
  const toggle = document.querySelector<HTMLButtonElement>('#source-toggle')!
  const open = document.querySelector<HTMLButtonElement>('#source-open')
  const copy = document.querySelector<HTMLButtonElement>('#source-copy')!
  const close = document.querySelector<HTMLButtonElement>('#source-close')!
  let opener: HTMLElement | null = null

  const isOpen = () => document.body.classList.contains(OPEN_CLASS)

  // On a small screen the pane covers the page (_source-pane.scss), so the
  // keyboard must not reach what lies behind it
  const covers = window.matchMedia('(max-width: 999px)')
  function guardPageBehind() {
    for (const part of document.querySelectorAll<HTMLElement>(
      'body > :not(.landing-source, dialog, script)'
    )) {
      part.inert = isOpen() && covers.matches
    }
  }
  covers.addEventListener('change', guardPageBehind)

  function show(on: boolean, by: HTMLElement | null = null) {
    onToggle(on)
    document.body.classList.toggle(OPEN_CLASS, on)
    toggle.setAttribute('aria-expanded', String(on))
    toggle.textContent = on ? 'Hide the source' : 'Show the source'
    guardPageBehind()
    if (on) {
      opener = by
      close.focus({ preventScroll: true })
    } else {
      opener?.focus({ preventScroll: true })
    }
  }

  toggle.addEventListener('click', () => show(!isOpen(), toggle))
  open?.addEventListener('click', () => show(true, open))
  close.addEventListener('click', () => show(false))
  document.addEventListener('keydown', event => {
    // Escape in the enlarged template closes only that
    const inDialog = document.querySelector('dialog[open]')
    if (event.key === 'Escape' && isOpen() && !inDialog) show(false)
  })

  copy.addEventListener('click', async () => {
    const text = Array.from(lines.children, line => line.textContent).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      copy.textContent = 'Copied'
    } catch {
      copy.textContent = 'Select and copy'
    }
    setTimeout(() => {
      copy.textContent = 'Copy'
    }, 1600)
  })

  // Marks the lines that match and scrolls to the first
  function find(isMatch: (line: HTMLElement) => boolean) {
    let first: HTMLElement | null = null
    for (const line of lines.querySelectorAll<HTMLElement>(
      '.landing-source-line'
    )) {
      const match = isMatch(line)
      line.classList.toggle('landing-source-line-found', match)
      if (match) first ??= line
    }
    if (first) {
      lines.scrollTo({
        top: first.offsetTop - lines.offsetTop - 60,
        behavior: 'smooth',
      })
    }
  }

  return { lines, isOpen, find }
}
