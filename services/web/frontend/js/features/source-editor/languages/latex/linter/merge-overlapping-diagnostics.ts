import { Diagnostic } from '@codemirror/lint'
import { Range } from '../../../utils/range'

const diagnosticsTouchOrOverlap = (d1: Diagnostic, d2: Diagnostic) => {
  return new Range(d1.from, d1.to).touchesOrIntersects(
    new Range(d2.from, d2.to)
  )
}

const mergeDiagnostics = (d1: Diagnostic, d2: Diagnostic) => {
  const diagnostic: Diagnostic = {
    from: Math.min(d1.from, d2.from),
    to: Math.max(d1.to, d2.to),
    severity: d1.severity,
    message: d1.message,
  }
  if ('source' in d1) {
    diagnostic.source = d1.source
  }
  return diagnostic
}

const mergeOverlappingDiagnostics = (diagnostics: Diagnostic[]) => {
  const diagnosticsByMessage = new Map<string, Diagnostic[]>()
  for (const diagnostic of diagnostics) {
    let diagnosticsForMessage = diagnosticsByMessage.get(diagnostic.message)
    if (diagnosticsForMessage) {
      diagnosticsForMessage.push(diagnostic)
    } else {
      diagnosticsForMessage = [diagnostic]
      diagnosticsByMessage.set(diagnostic.message, diagnosticsForMessage)
    }
  }
  const merged: Diagnostic[] = []
  for (const diagnosticsForMessage of diagnosticsByMessage.values()) {
    diagnosticsForMessage.sort(
      (d1: Diagnostic, d2: Diagnostic) => d1.from - d2.from
    )
    let current = diagnosticsForMessage[0]
    for (let i = 1; i < diagnosticsForMessage.length; i++) {
      const next = diagnosticsForMessage[i]
      if (diagnosticsTouchOrOverlap(current, next)) {
        current = mergeDiagnostics(current, next)
      } else {
        merged.push(current)
        current = next
      }
    }
    merged.push(current)
  }
  return merged
}

// Group objects of a specified type by a single property and return an array
// of arrays, one array per property value
const groupBy = function <T>(arr: T[], prop: keyof T) {
  const grouped = new Map<T[keyof T], T[]>()
  for (const item of arr) {
    const key = item[prop]
    let group = grouped.get(key)
    if (!group) {
      group = [] as T[]
      grouped.set(key, group)
    }
    group.push(item)
  }
  return Array.from(grouped.values())
}

export const mergeCompatibleOverlappingDiagnostics = (
  diagnostics: Diagnostic[]
) => {
  const allMergedDiagnostics = []

  // Partition by diagnostic source (compiler or linter)
  for (const diagnosticsForSource of groupBy(diagnostics, 'source')) {
    // Partition into severities
    const diagnosticsBySeverity = groupBy(diagnosticsForSource, 'severity')

    // Merge overlapping diagnostics for each severity in turn
    for (const diagnosticsForSeverity of diagnosticsBySeverity) {
      allMergedDiagnostics.push(
        ...mergeOverlappingDiagnostics(diagnosticsForSeverity)
      )
    }
  }

  return allMergedDiagnostics
}
