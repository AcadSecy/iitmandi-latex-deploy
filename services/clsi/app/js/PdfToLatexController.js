import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import { parseReq, z } from '@overleaf/validation-tools'
import PdfToLatexSandbox from './PdfToLatexSandbox.js'

const MIB = 1024 * 1024

const whole = (min, max) => z.coerce.number().int().min(min).max(max)

const pdfToLatexSchema = z.object({
  headers: z.object({
    'content-length': whole(1, Settings.maxUploadSize ?? 50 * MIB),
  }),
  query: z.object({
    timeoutSeconds: whole(10, 1800),
    memoryMb: whole(512, 16384),
    cpus: whole(1, 8),
    maxPages: whole(1, 200),
    maxPixels: whole(1_000_000, 2_000_000_000),
    maxOutputMb: whole(1, 512),
  }),
})

/** One frame of the answer: a type letter, the length and the data */
export function frame(type, data) {
  const header = Buffer.alloc(5)
  header.write(type, 0, 'latin1')
  header.writeUInt32BE(data.length, 1)
  return Buffer.concat([header, data])
}

/**
 * POST /convert/pdf-to-latex, for the web service only. The body is the file.
 *
 * The answer is a stream of frames: "O" frames with what the worker printed,
 * as it prints it, and one last "E" frame with how it ended, as JSON:
 * {"outcome": "exited" | "timeout" | "memory" | "output-too-large" | "failed",
 * "exitCode"}. Without an "E" frame the answer is incomplete. Closing the
 * connection stops the conversion.
 *
 * The worker's output comes from a container that has read an untrusted file:
 * whoever reads it has to check it.
 */
function requireEnabled(req, res, next) {
  if (!Settings.pdfToLatex?.enabled) {
    return res.sendStatus(404)
  }
  next()
}

async function convertPdfToLatex(req, res) {
  const { headers, query } = parseReq(req, pdfToLatexSchema)
  let job
  let closed = false
  res.on('close', () => {
    closed = true
    if (!res.writableEnded) job?.stop('cancelled')
  })
  const sendHeaders = () => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/octet-stream')
      res.setHeader('X-Content-Type-Options', 'nosniff')
    }
  }
  try {
    job = await PdfToLatexSandbox.start({
      input: req,
      inputBytes: headers['content-length'],
      limits: query,
      onOutput: chunk => {
        if (!closed && !res.destroyed) {
          sendHeaders()
          res.write(frame('O', chunk))
        }
      },
    })
  } catch (err) {
    if (!(err instanceof PdfToLatexSandbox.SandboxUnavailableError)) throw err
    if (err.reason === 'busy') {
      logger.info({}, 'PDF to LaTeX refused: too many containers')
    } else {
      logger.error({ err }, 'PDF to LaTeX sandbox unavailable')
    }
    req.resume()
    return res
      .status(503)
      .json({ error: err.reason === 'busy' ? 'busy' : 'sandbox-unavailable' })
  }
  if (closed) job.stop('cancelled') // while the container was starting

  const { outcome, exitCode, stderr } = await job.finished
  if (outcome !== 'exited' || exitCode !== 0) {
    logger.info({ outcome, exitCode, stderr }, 'PDF to LaTeX worker stopped')
  }
  if (closed) return
  sendHeaders()
  res.end(frame('E', Buffer.from(JSON.stringify({ outcome, exitCode }))))
}

export default {
  requireEnabled,
  convertPdfToLatex: (req, res, next) =>
    convertPdfToLatex(req, res).catch(next),
}
