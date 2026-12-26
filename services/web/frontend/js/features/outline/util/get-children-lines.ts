import { OutlineItemData } from '@/features/ide-react/types/outline'

const collectChildrenLines = (
  children: OutlineItemData[] | undefined,
  out: number[]
) => {
  if (!children) {
    return
  }
  for (const child of children) {
    collectChildrenLines(child.children, out)
    out.push(child.line)
  }
}

export function containsOutlineLine(
  children: OutlineItemData[] | undefined,
  targetLine: number
): boolean {
  if (!children) {
    return false
  }
  for (const child of children) {
    if (
      child.line === targetLine ||
      containsOutlineLine(child.children, targetLine)
    ) {
      return true
    }
  }
  return false
}

export default function getChildrenLines(
  children?: OutlineItemData[]
): number[] {
  const lines: number[] = []
  collectChildrenLines(children, lines)
  return lines
}
