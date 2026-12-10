// What the run measured: timings per step, counts, errors, and a timeline in
// 10-second buckets for graphs.

export const BUCKET_MS = 10_000

export function percentile(sorted, p) {
  if (!sorted.length) return null
  const rank = Math.ceil((p / 100) * sorted.length) - 1
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))]
}

export function summarise(values) {
  const sorted = values.map(Math.round).sort((a, b) => a - b)
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
    max: sorted.length ? sorted[sorted.length - 1] : null,
  }
}

export class Recorder {
  constructor(startedAt = Date.now()) {
    this.startedAt = startedAt
    this.timings = new Map()
    this.counts = new Map()
    this.errors = new Map()
    this.buckets = []
    this.gauges = { editing: 0, waiting: 0, compiling: 0 }
    this.peaks = { editing: 0, waiting: 0, compiling: 0, waitingPosition: 0 }
  }

  bucket(at = Date.now()) {
    const index = Math.max(0, Math.floor((at - this.startedAt) / BUCKET_MS))
    while (this.buckets.length <= index) {
      this.buckets.push({
        edits: 0,
        editMsMax: 0,
        compiles: 0,
        compileFailures: 0,
        errors: 0,
        ...this.gauges,
      })
    }
    return this.buckets[index]
  }

  time(name, ms) {
    if (!this.timings.has(name)) this.timings.set(name, [])
    this.timings.get(name).push(ms)
  }

  count(name, by = 1) {
    this.counts.set(name, (this.counts.get(name) ?? 0) + by)
  }

  error(kind, message) {
    const entry = this.errors.get(kind) ?? { count: 0, examples: [] }
    entry.count++
    if (entry.examples.length < 3 && !entry.examples.includes(message))
      entry.examples.push(message)
    this.errors.set(kind, entry)
    this.bucket().errors++
  }

  edit(ms) {
    this.time('edit applied', ms)
    const bucket = this.bucket()
    bucket.edits++
    bucket.editMsMax = Math.max(bucket.editMsMax, Math.round(ms))
  }

  compile(status, ms) {
    this.time('compile', ms)
    this.count(`compile ${status}`)
    const bucket = this.bucket()
    bucket.compiles++
    if (status !== 'success') bucket.compileFailures++
  }

  gauge(name, delta) {
    this.gauges[name] += delta
    this.peaks[name] = Math.max(this.peaks[name], this.gauges[name])
    Object.assign(this.bucket(), this.gauges)
  }

  position(position) {
    this.peak('waitingPosition', position)
  }

  peak(name, value) {
    this.peaks[name] = Math.max(this.peaks[name] ?? 0, value ?? 0)
  }

  report(settings) {
    const timings = {}
    for (const [name, values] of this.timings) timings[name] = summarise(values)
    return {
      settings,
      startedAt: new Date(this.startedAt).toISOString(),
      seconds: Math.round((Date.now() - this.startedAt) / 1000),
      timings,
      counts: Object.fromEntries(this.counts),
      errors: Object.fromEntries(this.errors),
      peaks: this.peaks,
      timeline: this.buckets.map((bucket, i) => ({
        second: (i * BUCKET_MS) / 1000,
        ...bucket,
      })),
    }
  }
}

const ms = value =>
  value == null
    ? '–'
    : value >= 10_000
      ? `${(value / 1000).toFixed(1)} s`
      : `${Math.round(value)} ms`

export function markdown(report) {
  const { settings, timings, counts, errors, peaks } = report
  const lines = [
    `# Load test, ${report.startedAt}`,
    '',
    `Target ${settings.url}; ${settings.users} users, ramp-up ${settings.rampSeconds} s, ` +
      `${settings.durationSeconds} s at full load (${report.seconds} s in all). ` +
      `Each user typed ${settings.charsPerEdit} characters every ${settings.editEveryMs} ms ` +
      `and compiled about every ${settings.compileEverySeconds} s.`,
    '',
    '| Step | n | median | p90 | p95 | max |',
    '| --- | --- | --- | --- | --- | --- |',
  ]
  for (const [name, t] of Object.entries(timings)) {
    lines.push(
      `| ${name} | ${t.n} | ${ms(t.p50)} | ${ms(t.p90)} | ${ms(t.p95)} | ${ms(t.max)} |`
    )
  }
  lines.push(
    '',
    `Peaks: ${peaks.editing} editing at once, ${peaks.waiting} in the waiting room at once ` +
      `(furthest back: position ${peaks.waitingPosition || '–'}), ${peaks.compiling} compiles in flight` +
      (peaks.compileQueueLength
        ? `, ${peaks.compileQueueLength} compiles waiting for a slot at once.`
        : '.'),
    ''
  )
  if (Object.keys(counts).length) {
    lines.push('| Count | |', '| --- | --- |')
    for (const [name, value] of Object.entries(counts).sort())
      lines.push(`| ${name} | ${value} |`)
    lines.push('')
  }
  if (Object.keys(errors).length) {
    lines.push('| Error | Count | Examples |', '| --- | --- | --- |')
    for (const [kind, { count, examples }] of Object.entries(errors)) {
      lines.push(
        `| ${kind} | ${count} | ${examples.map(e => e.replace(/\|/g, '/')).join('; ')} |`
      )
    }
  } else lines.push('No errors.')
  return lines.join('\n') + '\n'
}

export function timelineCsv(report) {
  const columns = [
    'second',
    'editing',
    'waiting',
    'compiling',
    'edits',
    'editMsMax',
    'compiles',
    'compileFailures',
    'errors',
  ]
  return (
    [
      columns.join(','),
      ...report.timeline.map(row => columns.map(c => row[c]).join(',')),
    ].join('\n') + '\n'
  )
}
