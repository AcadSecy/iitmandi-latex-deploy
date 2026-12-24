// Has CLSI make a Word file of a draft (services/clsi/app/js/DraftToWordController.js).
// The draft and the original go there; the Word file comes back.

import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import FormData from "form-data";
import { fetchStream, RequestFailedError } from "@overleaf/fetch-utils";

// CLSI allows an export 60 seconds; starting and removing its container adds a few
export const WORD_SECONDS = 90;

export class WordError extends Error {
  /** @param {'timeout' | 'worker-error'} code */
  constructor(code, cause) {
    super(`PDF to Word: ${code}`, { cause });
    this.name = "WordError";
    this.code = code;
  }
}

/**
 * @param {string} clsiUrl
 * @return {(job: { draft: string, original: string, originalName: string, output: string, signal?: AbortSignal }) => Promise<void>}
 */
export function createWordClient(clsiUrl) {
  return async function makeWord({
    draft,
    original,
    originalName,
    output,
    signal,
  }) {
    const url = new URL("/convert/draft-to-word", clsiUrl);
    const form = new FormData();
    form.append("draft", Buffer.from(draft, "utf8"), { filename: "main.tex" });
    const file = fs.createReadStream(original);
    form.append("original", file, { filename: originalName });
    try {
      const stream = await fetchStream(url, {
        method: "POST",
        body: form,
        signal,
      });
      await pipeline(stream, fs.createWriteStream(output, { mode: 0o600 }), {
        signal,
      });
    } catch (error) {
      if (
        error instanceof RequestFailedError &&
        error.response.status === 422
      ) {
        throw new WordError(
          /"timeout"/.test(error.body ?? "") ? "timeout" : "worker-error",
          error,
        );
      }
      throw error;
    } finally {
      file.destroy();
    }
  };
}
