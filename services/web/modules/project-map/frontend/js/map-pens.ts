// The map is drawn once, with a pen that writes to a canvas (the screen and
// the PNG) or to an SVG file.

export type Style = {
  fill?: string
  stroke?: string
  width?: number
  alpha?: number
  dash?: number[]
}
export type TextStyle = {
  size: number
  colour: string
  bold?: boolean
  align?: 'start' | 'middle' | 'end'
  /** a line in this colour around the letters */
  halo?: string
  alpha?: number
}
/** M, L, Q (one control point) and Z, as in SVG; circles as arcs */
export type Step =
  | ['M' | 'L', number, number]
  | ['Q', number, number, number, number]
  | ['Z']

export interface Pen {
  circle(x: number, y: number, r: number, style: Style): void
  path(steps: Step[], style: Style): void
  text(text: string, x: number, y: number, style: TextStyle): void
  measure(text: string, size: number, bold?: boolean): number
}

export class CanvasPen implements Pen {
  private widths = new Map<string, number>()

  constructor(
    private context: CanvasRenderingContext2D,
    private font: string
  ) {
    context.lineJoin = 'round'
    context.lineCap = 'round'
    context.textBaseline = 'middle'
  }

  private paint({ fill, stroke, width = 1, alpha = 1, dash }: Style) {
    const { context } = this
    context.globalAlpha = alpha
    if (fill) {
      context.fillStyle = fill
      context.fill()
    }
    if (stroke) {
      context.strokeStyle = stroke
      context.lineWidth = width
      context.setLineDash(dash ?? [])
      context.stroke()
    }
  }

  circle(x: number, y: number, r: number, style: Style) {
    this.context.beginPath()
    this.context.arc(x, y, r, 0, 2 * Math.PI)
    this.paint(style)
  }

  path(steps: Step[], style: Style) {
    const { context } = this
    context.beginPath()
    for (const step of steps) {
      if (step[0] === 'M') context.moveTo(step[1], step[2])
      else if (step[0] === 'L') context.lineTo(step[1], step[2])
      else if (step[0] === 'Q') {
        context.quadraticCurveTo(step[1], step[2], step[3], step[4])
      } else context.closePath()
    }
    this.paint(style)
  }

  private setFont(size: number, bold?: boolean) {
    this.context.font = `${bold ? 600 : 400} ${size}px ${this.font}`
  }

  text(text: string, x: number, y: number, style: TextStyle) {
    const { context } = this
    this.setFont(style.size, style.bold)
    context.globalAlpha = style.alpha ?? 1
    context.textAlign =
      style.align === 'middle' ? 'center' : (style.align ?? 'start')
    if (style.halo) {
      context.setLineDash([])
      context.strokeStyle = style.halo
      context.lineWidth = 3.5
      context.strokeText(text, x, y)
    }
    context.fillStyle = style.colour
    context.fillText(text, x, y)
  }

  measure(text: string, size: number, bold = false) {
    const key = `${size}${bold}${text}`
    let width = this.widths.get(key)
    if (width == null) {
      this.setFont(size, bold)
      width = this.context.measureText(text).width
      if (this.widths.size > 5000) this.widths.clear()
      this.widths.set(key, width)
    }
    return width
  }
}

const escapeXml = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const n = (value: number) => String(Math.round(value * 100) / 100)

export class SvgPen implements Pen {
  private parts: string[] = []

  constructor(private measureText: Pen['measure']) {}

  private paint({ fill, stroke, width = 1, alpha = 1, dash }: Style) {
    return [
      `fill="${fill ? escapeXml(fill) : 'none'}"`,
      stroke && `stroke="${escapeXml(stroke)}" stroke-width="${n(width)}"`,
      stroke && dash?.length && `stroke-dasharray="${dash.map(n).join(' ')}"`,
      alpha < 1 && `opacity="${n(alpha)}"`,
    ]
      .filter(Boolean)
      .join(' ')
  }

  circle(x: number, y: number, r: number, style: Style) {
    this.parts.push(
      `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${this.paint(style)}/>`
    )
  }

  path(steps: Step[], style: Style) {
    const d = steps
      .map(([command, ...at]) => command + at.map(n).join(' '))
      .join('')
    this.parts.push(`<path d="${d}" ${this.paint(style)}/>`)
  }

  text(text: string, x: number, y: number, style: TextStyle) {
    const halo = style.halo
      ? ` stroke="${escapeXml(style.halo)}" stroke-width="3.5" paint-order="stroke"`
      : ''
    this.parts.push(
      `<text x="${n(x)}" y="${n(y)}" dy="0.35em" font-size="${n(style.size)}"` +
        `${style.bold ? ' font-weight="600"' : ''}` +
        ` text-anchor="${style.align ?? 'start'}"` +
        ` fill="${escapeXml(style.colour)}"${halo}` +
        `${style.alpha != null && style.alpha < 1 ? ` opacity="${n(style.alpha)}"` : ''}` +
        `>${escapeXml(text)}</text>`
    )
  }

  measure(text: string, size: number, bold?: boolean) {
    return this.measureText(text, size, bold)
  }

  finish(width: number, height: number, font: string, title: string) {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"` +
      ` viewBox="0 0 ${width} ${height}" font-family="${escapeXml(font)}"` +
      ` stroke-linecap="round" stroke-linejoin="round">` +
      `<title>${escapeXml(title)}</title>\n${this.parts.join('\n')}\n</svg>\n`
    )
  }
}
