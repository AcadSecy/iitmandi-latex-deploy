import { useEffect, useRef } from 'react'

const SIGNS = ['∑', '∫', 'π', '√', '∞', '∂', 'λ', '∇', 'Ω', '±']
const COLOURS = [
  '--bg-accent-01',
  '--bg-info-01',
  '--content-warning-dark',
  '--bg-danger-01',
  '--content-positive-themed',
]
const GRAVITY = 900
const SECONDS = 1.9

const wantsNoMotion = () =>
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

type Piece = {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  spin: number
  size: number
  colour: string
  sign: string | null
}

/**
 * Bits of paper and signs that fly up and fall down, once for each new number
 * in `burst`. A person who asked for less motion sees nothing.
 */
export default function Confetti({
  burst,
  big = false,
}: {
  burst: number
  big?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!burst || !canvas || wantsNoMotion()) return
    const context = canvas.getContext?.('2d')
    if (!context) return
    const { width, height } = canvas.getBoundingClientRect()
    const scale = window.devicePixelRatio || 1
    canvas.width = width * scale
    canvas.height = height * scale
    context.scale(scale, scale)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const style = getComputedStyle(canvas)
    const colours = COLOURS.map(name => style.getPropertyValue(name).trim())

    const pieces: Piece[] = Array.from({ length: big ? 130 : 46 }, (_, i) => {
      const side = i % 2 ? 1 : -1
      const speed = 380 + Math.random() * (big ? 620 : 380)
      const angle = Math.PI / 2 + side * (0.12 + Math.random() * 0.55)
      return {
        x: width / 2 - side * width * 0.28,
        y: height * 0.62,
        vx: Math.cos(angle) * -speed * 0.9,
        vy: -Math.sin(angle) * speed,
        angle: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 9,
        size: 6 + Math.random() * 6,
        colour: colours[i % colours.length],
        sign: i % 4 === 0 ? SIGNS[(i / 4) % SIGNS.length] : null,
      }
    })

    let frame = 0
    const start = performance.now()
    let last = start
    const draw = (now: number) => {
      const step = Math.min(0.04, (now - last) / 1000)
      const age = (now - start) / 1000
      last = now
      context.clearRect(0, 0, width, height)
      if (age > SECONDS) return
      context.globalAlpha = Math.min(1, (SECONDS - age) * 2)
      for (const piece of pieces) {
        piece.vy += GRAVITY * step
        piece.vx *= 1 - 0.9 * step
        piece.x += piece.vx * step
        piece.y += piece.vy * step
        piece.angle += piece.spin * step
        context.save()
        context.translate(piece.x, piece.y)
        context.rotate(piece.angle)
        context.fillStyle = piece.colour
        if (piece.sign) {
          context.font = `${piece.size * 2.4}px serif`
          context.fillText(piece.sign, 0, 0)
        } else {
          // paper that turns over looks narrower from time to time
          const width = piece.size * Math.abs(Math.cos(piece.angle * 1.7))
          context.fillRect(-width / 2, -piece.size / 3, width, piece.size / 1.5)
        }
        context.restore()
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [burst, big])

  return (
    <canvas ref={ref} aria-hidden="true" className="latex-practice-confetti" />
  )
}
