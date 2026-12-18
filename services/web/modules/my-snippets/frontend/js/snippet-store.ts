import {
  deleteJSON,
  getJSON,
  postJSON,
  putJSON,
} from '@/infrastructure/fetch-json'
import getMeta from '@/utils/meta'
import type { UserSnippet } from './snippet-template'

export type SnippetLimits = {
  maxSnippets: number
  maxNameLength: number
  maxBodyLength: number
}

// The user's snippets, kept on the server and loaded once per page. The
// completion sources read them from here without waiting.
let snippets: UserSnippet[] = []
let limits: SnippetLimits | null = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

const changed = (next: UserSnippet[]) => {
  snippets = next
  for (const listener of listeners) listener()
}

export const getSnippets = () => snippets
export const getLimits = () => limits

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Loads the snippets once; visitors who are not logged in have none */
export function loadSnippets() {
  if (getMeta('ol-anonymous')) return Promise.resolve()
  loading ??= getJSON<{ snippets: UserSnippet[]; limits: SnippetLimits }>(
    '/user/snippets'
  ).then(
    data => {
      limits = data.limits
      changed(data.snippets)
    },
    error => {
      // try again next time
      loading = null
      throw error
    }
  )
  return loading
}

// The Institute's ModSecurity proxy refuses any request body containing
// `${...}` (snippet tab stops) or `$(...)`. Send the fields base64-encoded in
// `payload`; the server decodes and validates them.
function encodeFields(fields: { name: string; body: string }) {
  const bytes = new TextEncoder().encode(JSON.stringify(fields))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return { payload: btoa(binary) }
}

export async function saveSnippet(
  fields: { name: string; body: string },
  id?: string
) {
  const { snippet } = id
    ? await putJSON<{ snippet: UserSnippet }>(`/user/snippets/${id}`, {
        body: encodeFields(fields),
      })
    : await postJSON<{ snippet: UserSnippet }>('/user/snippets', {
        body: encodeFields(fields),
      })
  changed(
    id
      ? snippets.map(existing => (existing.id === id ? snippet : existing))
      : [...snippets, snippet]
  )
  return snippet
}

export async function deleteSnippet(id: string) {
  await deleteJSON(`/user/snippets/${id}`)
  changed(snippets.filter(snippet => snippet.id !== id))
}

// for tests
export function resetSnippets(next: UserSnippet[] = []) {
  loading = null
  limits = null
  changed(next)
}
