import path from 'node:path'
import { parser as LaTeXParser } from '../../../../../frontend/js/features/source-editor/lezer-latex/latex.mjs'
import { createLineIndex, createLocation } from './source-location.mjs'

const FILE_COMMANDS = new Map([
  ['Input', 'input'],
  ['Include', 'include'],
  ['Subfile', 'subfile'],
])
const PROJECT_CLASS_COMMANDS = new Set(['loadclass', 'loadclasswithoptions'])
const PACKAGE_COMMANDS = new Set([
  'requirepackage',
  'requirepackagewithoptions',
])
const MACRO_DEFINITION_NODES = new Set([
  'NewCommand',
  'RenewCommand',
  'NewEnvironment',
  'RenewEnvironment',
  'Def',
])
const RAW_TEXT_ENVIRONMENTS = new Set([
  'verbatim*',
  'Verbatim*',
  'BVerbatim',
  'BVerbatim*',
  'LVerbatim',
  'LVerbatim*',
  'SaveVerbatim',
  'filecontents',
  'filecontents*',
])
const RANGE_REF_COMMANDS = new Set([
  'crefrange',
  'vrefrange',
  'vpagerefrange',
  'zvpagerefrange',
  'zvrefrange',
  'cpagerefrange',
  'zcrefrange',
])
const MULTICITE_COMMANDS = new Set([
  'cites',
  'parencites',
  'autocites',
  'textcites',
  'smartcites',
  'supercites',
  'footcites',
  'footnotecites',
])
// \import{folder/}{file} and its relatives: the path is in two arguments
const IMPORT_COMMANDS = new Set([
  'import',
  'subimport',
  'includefrom',
  'subincludefrom',
  'inputfrom',
  'subinputfrom',
])
// Environments and commands that take their label as an option, label={key}
const OPTION_LABEL_ENVIRONMENTS = new Set([
  'lstlisting',
  'frame',
  'tcolorbox',
  'tcblisting',
])
const OPTION_LABEL_COMMANDS = new Set(['lstinputlisting'])
// They give labels that no command in the source shows
const HIDDEN_LABEL_COMMANDS = new Set([
  'externaldocument',
  'newtcbtheorem',
  'renewtcbtheorem',
])
const FIGURE_COMMANDS = new Map([
  ['IncludeGraphics', 'includegraphics'],
  ['IncludeSvg', 'includesvg'],
])
const SUPPORTED_ENVIRONMENTS = new Map([
  ['figure', 'figure'],
  ['figure*', 'figure'],
  ['table', 'table'],
  ['table*', 'table'],
  ['longtable', 'table'],
])
const MAX_OPTIONS_LENGTH = 2000
const ENVIRONMENT_NODE_TYPES = new Set([
  'FigureEnvironment',
  'TableEnvironment',
  'TabularEnvironment',
  'Environment',
])

export function assignContainingEnvironment(
  items,
  environments,
  kindFilter,
  onMatch
) {
  if (items.length === 0 || environments.length === 0) return
  const stack = []
  let envIndex = 0
  for (const item of items) {
    const itemFrom = item.location.from
    const itemTo = item.location.to
    while (
      envIndex < environments.length &&
      environments[envIndex].from <= itemFrom
    ) {
      stack.push(environments[envIndex++])
    }
    while (stack.length > 0 && stack[stack.length - 1].to < itemFrom) {
      stack.pop()
    }
    let containing = null
    let bestSpan = Infinity
    for (let i = stack.length - 1; i >= 0; i--) {
      const environment = stack[i]
      if (kindFilter && environment.kind !== kindFilter) continue
      if (itemFrom >= environment.from && itemTo <= environment.to) {
        const span = environment.to - environment.from
        if (span <= bestSpan) {
          bestSpan = span
          containing = environment
        }
      }
    }
    if (containing) onMatch(containing, item)
  }
}

function commandName(raw) {
  return raw.match(/^\\([A-Za-z@]+)/)?.[1]?.toLowerCase() ?? ''
}

function topLevelArguments(raw, openChar, closeChar, skipOpen, skipClose) {
  const results = []
  let targetDepth = 0
  let skipDepth = 0
  let start = -1
  let escaped = false

  for (let index = 0; index < raw.length; index++) {
    const char = raw[index]
    if (escaped) {
      escaped = false
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    if (char === '%') {
      while (index < raw.length && raw[index] !== '\n') index++
      continue
    }
    if (char === skipOpen && targetDepth === 0) {
      skipDepth++
      continue
    }
    if (char === skipClose && targetDepth === 0 && skipDepth > 0) {
      skipDepth--
      continue
    }
    if (skipDepth > 0) continue
    if (char === openChar) {
      if (targetDepth === 0) start = index + 1
      targetDepth++
    } else if (char === closeChar && targetDepth > 0) {
      targetDepth--
      if (targetDepth === 0 && start >= 0) {
        results.push({
          value: raw.slice(start, index),
          from: start,
          to: index,
        })
        start = -1
      }
    }
  }
  return results
}

function topLevelBraceArguments(raw) {
  return topLevelArguments(raw, '{', '}', '[', ']')
}

function topLevelBracketArguments(raw) {
  return topLevelArguments(raw, '[', ']', '{', '}')
}

function stripLatexCommentsWithMap(value) {
  let text = ''
  const offsets = []
  let backslashes = 0
  let index = 0

  while (index < value.length) {
    const char = value[index]
    if (char === '\\') {
      backslashes++
      offsets.push(index)
      text += char
      index++
      continue
    }
    if (char === '%' && backslashes % 2 === 0) {
      while (index < value.length && value[index] !== '\n') index++
      if (index < value.length && value[index] === '\n') {
        index++
        while (
          index < value.length &&
          (value[index] === ' ' || value[index] === '\t')
        ) {
          index++
        }
      }
      backslashes = 0
      continue
    }
    backslashes = 0
    offsets.push(index)
    text += char
    index++
  }

  return { text, offsets }
}

function stripLatexComments(value) {
  return stripLatexCommentsWithMap(value).text
}

function staticValue(value) {
  const trimmed = stripLatexComments(value).trim()
  if (!trimmed || /[\\#]/.test(trimmed)) return null
  return trimmed
}

// The value of label= in the options in square brackets at the start of raw
function optionLabel(raw) {
  const options = raw.match(/^\s*\[/) && topLevelBracketArguments(raw)[0]
  if (!options) return null
  const match = stripLatexComments(options.value).match(
    /(?:^|,)\s*label\s*=\s*(?:\{([^{}]*)\}|([^,{}]*))/
  )
  return match ? { value: match[1] ?? match[2] ?? '' } : null
}

function splitStaticList(value) {
  return stripLatexComments(value)
    .split(',')
    .map(item => staticValue(item))
    .filter(Boolean)
}

function splitStaticListWithOffsets(value) {
  const { text, offsets } = stripLatexCommentsWithMap(value)
  const results = []
  let offset = 0
  for (const item of text.split(',')) {
    const trimmed = item.trim()
    const key = trimmed && !/[\\#]/.test(trimmed) ? trimmed : null
    if (key) {
      const localFrom = offset + item.indexOf(key)
      const localTo = localFrom + key.length
      results.push({
        key,
        from: offsets[localFrom],
        to: offsets[localTo - 1] + 1,
      })
    }
    offset += item.length + 1
  }
  return results
}

function commandLastArg(raw) {
  const args = topLevelBraceArguments(raw)
  if (args.length > 0) return args.at(-1)
  const match = raw.match(/^\\[A-Za-z@]+\s*/)
  if (!match) return null
  const from = match[0].length
  return { value: raw.slice(from), from, to: raw.length }
}

function commandTarget(raw) {
  const arg = commandLastArg(raw)
  return arg ? staticValue(arg.value) : null
}

function commandWrapperNode(node) {
  let current = node
  while (
    current.parent &&
    (current.parent.type.name === 'KnownCommand' ||
      current.parent.type.name === 'Command' ||
      current.parent.type.name === 'DefinitionFragmentCommand' ||
      current.parent.type.name === 'MathCommand')
  ) {
    current = current.parent
  }
  return current
}

function extractFollowingGroupArgs(source, node, maxGroups, allowOptional) {
  const groups = []
  let sibling = commandWrapperNode(node).nextSibling
  let bracketDepth = 0

  while (sibling && groups.length < maxGroups) {
    const siblingType = sibling.type.name
    if (
      siblingType === 'Whitespace' ||
      siblingType === 'NewLine' ||
      siblingType === 'Comment'
    ) {
      sibling = sibling.nextSibling
      continue
    }
    if (allowOptional) {
      if (bracketDepth > 0) {
        if (siblingType === 'OpenBracket') bracketDepth++
        else if (siblingType === 'CloseBracket') bracketDepth--
        sibling = sibling.nextSibling
        continue
      }
      if (siblingType === 'OpenBracket') {
        bracketDepth = 1
        sibling = sibling.nextSibling
        continue
      }
      if (siblingType === 'OptionalArgument') {
        sibling = sibling.nextSibling
        continue
      }
    }
    if (
      (siblingType === 'Group' || siblingType === 'NonEmptyGroup') &&
      source[sibling.from] === '{' &&
      source[sibling.to - 1] === '}'
    ) {
      groups.push({
        from: sibling.from + 1,
        to: sibling.to - 1,
        value: source.slice(sibling.from + 1, sibling.to - 1),
      })
      sibling = sibling.nextSibling
      continue
    }
    break
  }

  return groups
}

function commandLocation(source, lineStarts, doc, node, raw, value) {
  const relativeOffset = value ? raw.indexOf(value) : 0
  const from = node.from + Math.max(0, relativeOffset)
  return createLocation(source, lineStarts, {
    entityId: doc.id,
    path: doc.path,
    from,
    to: value ? from + value.length : node.to,
  })
}

function fullCommandLocation(source, lineStarts, doc, node) {
  return createLocation(source, lineStarts, {
    entityId: doc.id,
    path: doc.path,
    from: node.from,
    to: node.to,
  })
}

function parseGraphicPaths(value) {
  const paths = []
  for (const argument of topLevelBraceArguments(value)) {
    const path = staticValue(argument.value)
    if (path) paths.push(path)
  }
  return paths
}

export function extractLatex(doc) {
  const source = doc.content
  const lineStarts = createLineIndex(source)
  const tree = LaTeXParser.parse(source)
  const result = {
    path: doc.path,
    entityId: doc.id,
    includes: [],
    packages: [],
    figures: [],
    bibliographyFiles: [],
    captions: [],
    labels: [],
    references: [],
    citations: [],
    bibliographyEntries: [],
    environments: [],
    graphicPaths: [],
    dynamicReferences: [],
    parseErrorCount: 0,
  }
  let macroDepth = 0

  function addOptionLabel(node, options) {
    const label = optionLabel(options)
    if (!label) return
    const key = staticValue(label.value)
    const location = fullCommandLocation(source, lineStarts, doc, node)
    if (key && macroDepth === 0) {
      result.labels.push({ key, location, fromOption: true })
    } else {
      result.dynamicReferences.push({ kind: 'label', location })
    }
  }

  tree.iterate({
    enter(node) {
      const type = node.type.name
      if (node.type.isError) {
        result.parseErrorCount++
        return
      }
      if (MACRO_DEFINITION_NODES.has(type)) {
        macroDepth++
        return
      }

      const raw = source.slice(node.from, node.to)
      if (type === 'DocumentClass') {
        if (macroDepth > 0) return
        const target = commandTarget(raw)
        const location = commandLocation(
          source,
          lineStarts,
          doc,
          node,
          raw,
          target
        )
        if (target) {
          result.includes.push({
            relation: 'documentclass',
            target,
            location,
          })
        }
        return
      }

      if (type === 'UsePackage') {
        const value = topLevelBraceArguments(raw).at(-1)?.value ?? ''
        const location = commandLocation(
          source,
          lineStarts,
          doc,
          node,
          raw,
          value
        )
        if (macroDepth > 0) {
          result.dynamicReferences.push({ kind: 'package', location })
          return
        }
        const names = splitStaticList(value)
        if (names.length > 0) {
          for (const name of names) {
            result.packages.push({ name, location })
          }
        } else {
          result.dynamicReferences.push({ kind: 'package', location })
        }
        return
      }

      if (type === 'BeginEnv') {
        // The options of a listing are part of its text, not of BeginEnv
        const begin = raw.match(/^\\begin\s*\{([^}]+)\}/)
        if (begin && OPTION_LABEL_ENVIRONMENTS.has(begin[1].trim())) {
          const rest = node.from + begin[0].length
          addOptionLabel(node, source.slice(rest, rest + MAX_OPTIONS_LENGTH))
        }
        return
      }

      const fileRelation = FILE_COMMANDS.get(type)
      if (fileRelation) {
        const target = commandTarget(raw)
        const location = commandLocation(
          source,
          lineStarts,
          doc,
          node,
          raw,
          target
        )
        if (target && macroDepth === 0) {
          result.includes.push({ relation: fileRelation, target, location })
        } else {
          result.dynamicReferences.push({ kind: fileRelation, location })
        }
        return
      }

      const figureRelation = FIGURE_COMMANDS.get(type)
      if (figureRelation) {
        const target = commandTarget(raw)
        const location = commandLocation(
          source,
          lineStarts,
          doc,
          node,
          raw,
          target
        )
        if (target && macroDepth === 0) {
          result.figures.push({ relation: figureRelation, target, location })
        } else {
          result.dynamicReferences.push({ kind: figureRelation, location })
        }
        return
      }

      if (type === 'BibliographyCommand') {
        const value = topLevelBraceArguments(raw).at(-1)?.value ?? ''
        const targets = splitStaticList(value)
        const location = commandLocation(
          source,
          lineStarts,
          doc,
          node,
          raw,
          value
        )
        if (targets.length > 0 && macroDepth === 0) {
          for (const target of targets) {
            result.bibliographyFiles.push({
              relation: 'bibliography',
              target,
              location,
            })
          }
        } else {
          result.dynamicReferences.push({ kind: 'bibliography', location })
        }
        return
      }

      if (type === 'Caption') {
        if (macroDepth > 0) return
        const value = stripLatexComments(
          topLevelBraceArguments(raw).at(-1)?.value ?? ''
        )
        if (value.trim()) {
          result.captions.push({
            value: value.trim(),
            location: fullCommandLocation(source, lineStarts, doc, node),
          })
        }
        return
      }

      if (type === 'Label') {
        const value = topLevelBraceArguments(raw).at(-1)?.value ?? ''
        const key = staticValue(value)
        const location = fullCommandLocation(source, lineStarts, doc, node)
        if (key && macroDepth === 0) {
          result.labels.push({
            key,
            location,
          })
        } else {
          result.dynamicReferences.push({ kind: 'label', location })
        }
        return
      }

      if (type === 'Ref') {
        const value = topLevelBraceArguments(raw).at(-1)?.value ?? ''
        const location = fullCommandLocation(source, lineStarts, doc, node)
        if (macroDepth > 0) {
          result.dynamicReferences.push({ kind: 'reference', location })
          return
        }
        const keys = splitStaticList(value)
        if (keys.length > 0) {
          for (const key of keys) result.references.push({ key, location })
        } else {
          result.dynamicReferences.push({ kind: 'reference', location })
        }
        if (RANGE_REF_COMMANDS.has(commandName(raw))) {
          for (const group of extractFollowingGroupArgs(
            source,
            node.node,
            1,
            false
          )) {
            const extraKeys = splitStaticList(group.value)
            const groupLocation = createLocation(source, lineStarts, {
              entityId: doc.id,
              path: doc.path,
              from: group.from - 1,
              to: group.to + 1,
            })
            if (extraKeys.length > 0) {
              for (const key of extraKeys) {
                result.references.push({ key, location: groupLocation })
              }
            } else {
              result.dynamicReferences.push({
                kind: 'reference',
                location: groupLocation,
              })
            }
          }
        }
        return
      }

      if (type === 'Cite') {
        const arg = topLevelBraceArguments(raw).at(-1)
        const value = arg?.value ?? ''
        const valueOffset = arg ? arg.from : 0
        if (macroDepth > 0) {
          result.dynamicReferences.push({
            kind: 'citation',
            location: commandLocation(
              source,
              lineStarts,
              doc,
              node,
              raw,
              value
            ),
          })
          return
        }
        const keys = splitStaticListWithOffsets(value)
        const name = commandName(raw)
        if (keys.length > 0) {
          for (const key of keys) {
            const from = node.from + valueOffset + key.from
            result.citations.push({
              key: key.key,
              nocite: name === 'nocite',
              location: createLocation(source, lineStarts, {
                entityId: doc.id,
                path: doc.path,
                from,
                to: node.from + valueOffset + key.to,
              }),
            })
          }
        } else {
          const location = commandLocation(
            source,
            lineStarts,
            doc,
            node,
            raw,
            value
          )
          result.dynamicReferences.push({ kind: 'citation', location })
        }
        if (MULTICITE_COMMANDS.has(name)) {
          for (const group of extractFollowingGroupArgs(
            source,
            node.node,
            Infinity,
            true
          )) {
            const extraKeys = splitStaticListWithOffsets(group.value)
            if (extraKeys.length > 0) {
              for (const key of extraKeys) {
                result.citations.push({
                  key: key.key,
                  nocite: false,
                  location: createLocation(source, lineStarts, {
                    entityId: doc.id,
                    path: doc.path,
                    from: group.from + key.from,
                    to: group.from + key.to,
                  }),
                })
              }
            } else if (stripLatexComments(group.value).trim()) {
              result.dynamicReferences.push({
                kind: 'citation',
                location: createLocation(source, lineStarts, {
                  entityId: doc.id,
                  path: doc.path,
                  from: group.from,
                  to: group.to,
                }),
              })
            }
          }
        }
        return
      }

      if (
        type === 'UnknownCommand' ||
        type === 'DefinitionFragmentUnknownCommand'
      ) {
        const name = commandName(raw)
        const value = topLevelBraceArguments(raw).at(-1)?.value ?? ''
        const location = commandLocation(
          source,
          lineStarts,
          doc,
          node,
          raw,
          value
        )
        if (IMPORT_COMMANDS.has(name)) {
          const [folder, file] = topLevelBraceArguments(raw).map(argument =>
            staticValue(argument.value)
          )
          if (file && macroDepth === 0) {
            result.includes.push({
              relation: name,
              target: folder ? path.posix.join(folder, file) : file,
              location,
            })
          } else {
            result.dynamicReferences.push({ kind: 'input', location })
          }
        } else if (OPTION_LABEL_COMMANDS.has(name)) {
          addOptionLabel(node, raw.replace(/^\\[A-Za-z]+/, ''))
        } else if (HIDDEN_LABEL_COMMANDS.has(name)) {
          result.dynamicReferences.push({ kind: 'label', location })
        } else if (PROJECT_CLASS_COMMANDS.has(name)) {
          if (macroDepth > 0) return
          const target = staticValue(value)
          if (target) {
            result.includes.push({ relation: name, target, location })
          }
        } else if (PACKAGE_COMMANDS.has(name)) {
          if (macroDepth > 0) {
            result.dynamicReferences.push({ kind: 'package', location })
            return
          }
          const names = splitStaticList(value)
          if (names.length > 0) {
            for (const pkgName of names) {
              result.packages.push({ name: pkgName, location })
            }
          } else {
            result.dynamicReferences.push({ kind: 'package', location })
          }
        } else if (RANGE_REF_COMMANDS.has(name)) {
          const refLocation = fullCommandLocation(source, lineStarts, doc, node)
          if (macroDepth > 0) {
            result.dynamicReferences.push({
              kind: 'reference',
              location: refLocation,
            })
            return
          }
          for (const arg of topLevelBraceArguments(raw).slice(0, 2)) {
            const keys = splitStaticList(arg.value)
            if (keys.length > 0) {
              for (const key of keys) {
                result.references.push({ key, location: refLocation })
              }
            } else {
              result.dynamicReferences.push({
                kind: 'reference',
                location: refLocation,
              })
            }
          }
        } else if (MULTICITE_COMMANDS.has(name)) {
          if (macroDepth > 0) {
            result.dynamicReferences.push({ kind: 'citation', location })
            return
          }
          for (const arg of topLevelBraceArguments(raw)) {
            const keys = splitStaticListWithOffsets(arg.value)
            if (keys.length > 0) {
              for (const key of keys) {
                result.citations.push({
                  key: key.key,
                  nocite: false,
                  location: createLocation(source, lineStarts, {
                    entityId: doc.id,
                    path: doc.path,
                    from: node.from + arg.from + key.from,
                    to: node.from + arg.from + key.to,
                  }),
                })
              }
            } else if (stripLatexComments(arg.value).trim()) {
              result.dynamicReferences.push({
                kind: 'citation',
                location: createLocation(source, lineStarts, {
                  entityId: doc.id,
                  path: doc.path,
                  from: node.from + arg.from,
                  to: node.from + arg.to,
                }),
              })
            }
          }
        } else if (name === 'hyperref') {
          const bracket = topLevelBracketArguments(raw)[0]
          if (!bracket) return
          const refLocation = fullCommandLocation(source, lineStarts, doc, node)
          const key = staticValue(bracket.value)
          if (key && macroDepth === 0) {
            result.references.push({ key, location: refLocation })
          } else if (stripLatexComments(bracket.value).trim()) {
            result.dynamicReferences.push({
              kind: 'reference',
              location: refLocation,
            })
          }
        } else if (name === 'addbibresource') {
          const target = staticValue(value)
          if (target && macroDepth === 0) {
            result.bibliographyFiles.push({
              relation: 'addbibresource',
              target,
              location,
            })
          } else {
            result.dynamicReferences.push({
              kind: 'addbibresource',
              location,
            })
          }
        } else if (name === 'graphicspath') {
          const paths = parseGraphicPaths(value)
          if (macroDepth === 0) {
            result.graphicPaths.push(...paths)
          }
          if (paths.length === 0 || macroDepth > 0) {
            result.dynamicReferences.push({ kind: 'graphicspath', location })
          }
        } else if (name === 'bibitem') {
          const key = staticValue(value)
          if (key && macroDepth === 0) {
            result.bibliographyEntries.push({ key, location })
          } else {
            result.dynamicReferences.push({
              kind: 'bibliography-entry',
              location,
            })
          }
        }
        return
      }

      if (!ENVIRONMENT_NODE_TYPES.has(type)) return
      const name = raw.match(/^\\begin\s*\{([^}]+)\}/)?.[1]?.trim()
      if (type === 'Environment' && RAW_TEXT_ENVIRONMENTS.has(name)) {
        return false
      }
      if (macroDepth > 0) return
      const kind = SUPPORTED_ENVIRONMENTS.get(name)
      if (!kind) return
      result.environments.push({
        kind,
        name,
        from: node.from,
        to: node.to,
        location: createLocation(source, lineStarts, {
          entityId: doc.id,
          path: doc.path,
          from: node.from,
          to: Math.min(node.to, node.from + raw.indexOf('}') + 1),
        }),
        captions: [],
        labels: [],
        figures: [],
      })
    },
    leave(node) {
      if (MACRO_DEFINITION_NODES.has(node.type.name) && macroDepth > 0) {
        macroDepth--
      }
    },
  })

  assignContainingEnvironment(
    result.labels,
    result.environments,
    null,
    (containing, label) => {
      containing.labels.push(label.key)
      label.environmentKind = containing.kind
    }
  )

  assignContainingEnvironment(
    result.captions,
    result.environments,
    null,
    (containing, caption) => {
      containing.captions.push(caption)
      caption.environmentKind = containing.kind
    }
  )

  assignContainingEnvironment(
    result.figures,
    result.environments,
    'figure',
    (containing, figure) => {
      containing.figures.push(figure)
      figure.environmentFrom = containing.from
    }
  )

  return result
}
