// What a student types once. It stays in the local storage of this browser.
export const DETAILS = [
  'name',
  'roll',
  'programme',
  'department',
  'supervisor',
  'email',
  'course',
] as const
export type Detail = (typeof DETAILS)[number]
export type Details = Record<Detail, string>

export const noDetails = (): Details => ({
  name: '',
  roll: '',
  programme: '',
  department: '',
  supervisor: '',
  email: '',
  course: '',
})

export const MAX_LENGTH = 200

/** One line without control characters */
export const tidy = (text: string) =>
  text
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LENGTH)

export const isEmpty = (details: Details) =>
  DETAILS.every(detail => !tidy(details[detail]))

// Each account has its own, for browsers that several people sign in with
const storageKey = (userId: string) => `my-details:${userId}`

/** Null when nothing, or nothing sound, is stored */
export function loadDetails(userId: string): Details | null {
  let stored: unknown = null
  try {
    stored = JSON.parse(
      window.localStorage.getItem(storageKey(userId)) ?? 'null'
    )
  } catch {
    return null
  }
  if (typeof stored !== 'object' || stored === null) return null
  const details = noDetails()
  for (const detail of DETAILS) {
    const value = (stored as Record<string, unknown>)[detail]
    if (typeof value === 'string') details[detail] = tidy(value)
  }
  return isEmpty(details) ? null : details
}

/** False when the browser keeps nothing: the storage is full or switched off */
export function saveDetails(userId: string, details: Details) {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(details))
    return true
  } catch {
    return false
  }
}

export function clearDetails(userId: string) {
  try {
    window.localStorage.removeItem(storageKey(userId))
  } catch {
    // then nothing was stored either
  }
}

/** "B.Tech (CSE)", "B.Tech, CSE" and "B.Tech in CSE" have two parts */
export function splitProgramme(text: string) {
  const match =
    /^(.+?)\s*\((?!by\s)([^()]+)\)$/i.exec(text) ??
    /^([^,]+?)\s*,\s*(.+)$/.exec(text) ??
    /^(.+?)\s+in\s+(.+)$/i.exec(text)
  return match
    ? { degree: match[1].trim(), discipline: match[2].trim() }
    : { degree: text, discipline: '' }
}

/** "IC 152: Computing and Data Science" has a code and a name */
export function splitCourse(text: string) {
  const match =
    /^([A-Z]{2,4}[\s-]?\d{3}[A-Z]{0,2})(?:\s*[:,\u2013\u2014-]\s*|\s+|$)(.*)$/i.exec(
      text
    )
  return match
    ? { code: match[1].trim(), name: match[2].trim() }
    : { code: '', name: text }
}

/** "School of Engineering (SE)" has a short name */
export function splitDepartment(text: string) {
  const match = /^(.+?)\s*\(([\p{L}&]{2,10})\)$/u.exec(text)
  return match
    ? { name: match[1].trim(), short: match[2] }
    : { name: text, short: '' }
}

/** Letters that pdfLaTeX has no font for, such as Hindi ones */
export const needsOtherFont = (text: string) =>
  /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text)
