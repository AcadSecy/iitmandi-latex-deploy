import { FileProblem } from './sheet'

/** Reads XML without running or loading anything that it names */
export function parseXml(text: string): Element {
  // the parts of a spreadsheet have no definitions of their own; these could
  // make a short file grow without end
  if (/<!(?:DOCTYPE|ENTITY)/i.test(text.slice(0, 4096))) {
    throw new FileProblem('damaged')
  }
  const { documentElement } = new DOMParser().parseFromString(
    text,
    'application/xml'
  )
  if (
    !documentElement ||
    documentElement.localName === 'parsererror' ||
    documentElement.getElementsByTagName('parsererror').length > 0
  ) {
    throw new FileProblem('damaged')
  }
  return documentElement
}

/** The elements right below this one, whatever the prefix of their names */
export function* childrenOf(element: Element | undefined, name?: string) {
  for (
    let child = element?.firstElementChild;
    child;
    child = child.nextElementSibling
  ) {
    if (!name || child.localName === name) yield child
  }
}

export const childOf = (element: Element | undefined, name: string) => {
  for (const child of childrenOf(element, name)) return child
  return undefined
}

/** An attribute by its name without a prefix */
export function attribute(element: Element | undefined, name: string) {
  if (!element) return null
  const plain = element.getAttribute(name)
  if (plain !== null) return plain
  for (const one of Array.from(element.attributes)) {
    if (one.localName === name) return one.value
  }
  return null
}
