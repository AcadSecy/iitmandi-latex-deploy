import crypto from "node:crypto";
import fs from "node:fs";
import Path from "node:path";
import { pipeline } from "node:stream/promises";
import multer from "multer";
import logger from "@overleaf/logger";
import Metrics from "@overleaf/metrics";
import Settings from "@overleaf/settings";
import ConversionManager from "./ConversionManager.js";
import { ConversionError } from "./Errors.js";

// The last step of PDF to Word (services/web/modules/conversion-pilot): the web
// service sends the LaTeX draft it made of a PDF, and the PDF, whose figures the
// draft shows. Pandoc makes the Word file in the sandbox, as for the export of
// a project. The draft is made of text from a file that nobody has checked, so
// it is only ever read there.

const ORIGINALS = new Set(["original.pdf", "original.jpg", "original.png"]);

const upload = multer({
  dest: Settings.path.uploadFolder,
  limits: { fileSize: Settings.maxUploadSize, files: 2, fields: 0 },
}).fields([
  { name: "draft", maxCount: 1 },
  { name: "original", maxCount: 1 },
]);

function requireEnabled(req, res, next) {
  // Never without the container
  if (!Settings.pdfToWord?.enabled || Settings.clsi?.dockerRunner !== true) {
    return res.sendStatus(404);
  }
  next();
}

async function convertDraftToWord(req, res) {
  const draft = req.files?.draft?.[0];
  const original = req.files?.original?.[0];
  const conversionId = crypto.randomUUID();
  const directory = Path.join(Settings.path.compilesDir, conversionId);
  try {
    if (!draft || !original || !ORIGINALS.has(original.originalname)) {
      return res.status(400).json({ error: "invalid-request" });
    }
    await fs.promises.mkdir(directory, { recursive: true });
    await fs.promises.copyFile(draft.path, Path.join(directory, "main.tex"));
    await fs.promises.copyFile(
      original.path,
      Path.join(directory, original.originalname),
    );
    let document;
    try {
      document =
        await ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
          conversionId,
          directory,
          "main.tex",
          "docx",
        );
    } catch (err) {
      if (!(err instanceof ConversionError)) throw err;
      logger.warn({ err, conversionId }, "draft could not be made a Word file");
      Metrics.inc("draft-to-word", 1, { status: "refused" });
      return res
        .status(422)
        .json({ error: err.cause?.timedout ? "timeout" : "failed" });
    }
    const { size } = await fs.promises.stat(document);
    Metrics.inc("draft-to-word", 1, { status: "ok" });
    res.setHeader("Content-Length", size);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    await pipeline(fs.createReadStream(document), res);
  } finally {
    const paths = [directory, draft?.path, original?.path].filter(Boolean);
    for (const path of paths) {
      await fs.promises
        .rm(path, { recursive: true, force: true })
        .catch((err) => logger.warn({ err }, "could not remove a draft"));
    }
  }
}

export default {
  requireEnabled,
  receiveFiles: upload,
  convertDraftToWord: (req, res, next) =>
    convertDraftToWord(req, res).catch(next),
};
