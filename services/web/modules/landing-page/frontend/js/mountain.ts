// Figure 1: one drawing by pgfplots for every ten degrees, shown one at a time
const FIRST_FRAME = 4
const ARRIVAL_FRAMES = 9
const ARRIVAL_MS = 3200
const PIXELS_PER_FRAME = 22

export function setUpMountain() {
  const slider = document.querySelector<HTMLElement>('#mountain')!
  const image = slider.querySelector('img')!
  const frames: string[] = JSON.parse(slider.dataset.frames!)
  let position = FIRST_FRAME
  let touched = false
  let dragStart: { x: number; position: number } | null = null

  function show(newPosition: number) {
    position = newPosition
    const count = frames.length
    const index = ((Math.round(position) % count) + count) % count
    const degrees = index * 10
    if (image.getAttribute('src') !== frames[index]) {
      image.src = frames[index]
    }
    slider.setAttribute('aria-valuenow', String(degrees))
    slider.setAttribute('aria-valuetext', `${degrees} degrees`)
  }

  const loaded = new Map<string, HTMLImageElement>()
  function load(urls: string[]) {
    return Promise.all(
      urls.map(url => {
        let frame = loaded.get(url)
        if (!frame) {
          frame = new Image()
          frame.src = url
          loaded.set(url, frame)
        }
        return frame.decode()
      })
    )
  }

  // The other drawings are about 1 MB, so they wait until somebody is about to
  // turn the mountain
  function prepare() {
    load(frames).catch(() => {})
  }
  slider.addEventListener('pointerenter', prepare, { once: true })
  slider.addEventListener('focus', prepare, { once: true })

  slider.addEventListener('pointerdown', event => {
    touched = true
    dragStart = { x: event.clientX, position }
    slider.setPointerCapture(event.pointerId)
  })
  slider.addEventListener('pointermove', event => {
    if (dragStart) {
      const distance = event.clientX - dragStart.x
      show(dragStart.position - distance / PIXELS_PER_FRAME)
    }
  })
  const endDrag = () => {
    dragStart = null
  }
  slider.addEventListener('pointerup', endDrag)
  slider.addEventListener('pointercancel', endDrag)

  slider.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (step) {
      touched = true
      event.preventDefault()
      show(position + step)
    }
  })

  // One slow part of a turn on arrival shows that it moves
  async function arrive() {
    await load(frames.slice(FIRST_FRAME, FIRST_FRAME + ARRIVAL_FRAMES + 1))
    let start: number | null = null
    function step(time: number) {
      if (touched) return
      start ??= time
      const progress = Math.min(1, (time - start) / ARRIVAL_MS)
      show(FIRST_FRAME + ARRIVAL_FRAMES * (1 - Math.pow(1 - progress, 3)))
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    arrive().catch(() => {})
  }
}
