import getMeta from '@/utils/meta'
import { FetchError, parseResponseBody } from '@/infrastructure/fetch-json'
import type { Ink, Recognition } from './recognition'

/**
 * Asks the server to read the strokes or the photo.
 *
 * They go as a file and not as a JSON body: the Institute's proxy refuses a
 * JSON body that holds more than about 1000 numbers, which a formula of ten
 * signs reaches, and every body above 128 KiB, which most photos exceed. Files
 * of up to 12 MiB pass.
 */
export async function sendInk(
  projectId: string,
  ink: Ink
): Promise<Recognition> {
  const [first] = ink
  const request =
    first && 'pixels' in first ? { picture: first } : { strokes: ink }
  const body = new FormData()
  body.append('ink', new Blob([JSON.stringify(request)]), 'ink')

  const path = `/project/${projectId}/handwriting/recognize`
  // No Content-Type here: the browser adds it with the form's boundary
  const options = {
    method: 'POST',
    credentials: 'same-origin' as const,
    headers: {
      'X-Csrf-Token': getMeta('ol-csrfToken'),
      Accept: 'application/json',
    },
    body,
  }
  const response = await fetch(path, options)
  const data = await parseResponseBody(response)
  if (!response.ok) {
    throw new FetchError(response.statusText, path, options, response, data)
  }
  return data
}
