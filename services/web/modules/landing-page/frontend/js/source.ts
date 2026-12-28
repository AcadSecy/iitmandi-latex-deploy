// The LaTeX source of the page, in a pane on the right
const OPEN_CLASS = 'landing-source-open'

export function setUpSource() {
  const pane = document.querySelector<HTMLElement>('#source')!
  const lines = pane.querySelector<HTMLElement>('#source-lines')!
  const toggle = document.querySelector<HTMLButtonElement>('#source-toggle')!
  const open = document.querySelector<HTMLButtonElement>('#source-open')!
  const copy = document.querySelector<HTMLButtonElement>('#source-copy')!
  const close = document.querySelector<HTMLButtonElement>('#source-close')!
  let opener: HTMLElement | null = null
  // Beside the source, the parts that fill the page use their narrow pictures
  const narrow = Array.from(
    document.querySelectorAll<HTMLSourceElement>(
      '.landing-typeset source[media="(max-width: 1100px)"]'
    ),
    source => ({ source, media: source.media })
  )

  const isOpen = () => document.body.classList.contains(OPEN_CLASS)

  // On a small screen the pane covers the page (landing-page.scss), so the
  // keyboard must not reach what lies behind it
  const covers = window.matchMedia('(max-width: 999px)')
  const behind = document.querySelectorAll<HTMLElement>(
    'body > header, body > main, body > footer'
  )
  function guardPageBehind() {
    for (const part of behind) part.inert = isOpen() && covers.matches
  }
  covers.addEventListener('change', guardPageBehind)

  function show(on: boolean, by: HTMLElement | null = null) {
    document.body.classList.toggle(OPEN_CLASS, on)
    for (const { source, media } of narrow) source.media = on ? 'all' : media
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
  open.addEventListener('click', () => show(true, open))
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

  // While the source shows, a click on a part of the page finds its lines
  for (const part of document.querySelectorAll<HTMLElement>(
    '.landing-typeset'
  )) {
    part.addEventListener('click', () => {
      if (!isOpen()) return
      let first: HTMLElement | null = null
      for (const line of lines.querySelectorAll<HTMLElement>(
        '.landing-source-line'
      )) {
        const match = line.dataset.block === part.dataset.block
        line.classList.toggle('landing-source-line-found', match)
        if (match) first ??= line
      }
      if (first) {
        lines.scrollTo({
          top: first.offsetTop - lines.offsetTop - 60,
          behavior: 'smooth',
        })
      }
    })
  }
}
