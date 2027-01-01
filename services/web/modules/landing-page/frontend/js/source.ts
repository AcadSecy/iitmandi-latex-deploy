import { setUpSourcePane } from './source-pane'

export function setUpSource() {
  // Beside the source, the parts that fill the page use their narrow pictures
  const narrow = Array.from(
    document.querySelectorAll<HTMLSourceElement>(
      '.landing-typeset source[media="(max-width: 1100px)"]'
    ),
    source => ({ source, media: source.media })
  )
  const { isOpen, find } = setUpSourcePane(open => {
    for (const { source, media } of narrow) source.media = open ? 'all' : media
  })

  // While the source shows, a click on a part of the page finds its lines
  for (const part of document.querySelectorAll<HTMLElement>(
    '.landing-typeset'
  )) {
    part.addEventListener('click', () => {
      if (isOpen()) find(line => line.dataset.block === part.dataset.block)
    })
  }
}
