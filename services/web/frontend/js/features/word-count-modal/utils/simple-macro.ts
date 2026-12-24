import { SyntaxNode, SyntaxNodeRef } from '@lezer/common'

/** Whether LaTeX prints this text as it stands */
export const isPlainText = (text: string) =>
  text.length > 0 && !/[\\{}#$%&_~^]/u.test(text)

export const isMacroDefinition = (nodeRef: SyntaxNodeRef) =>
  nodeRef.type.is('NewCommand') ||
  nodeRef.type.is('RenewCommand') ||
  nodeRef.type.is('Def')

/**
 * Reads the definition of a command that has no arguments and only prints
 * text, such as \newcommand{\course}{Data Science}
 */
export const readSimpleMacro = (
  content: string,
  definition: SyntaxNode
): { name: string; text: string } | undefined => {
  if (
    (!definition.type.is('Def') &&
      definition.getChildren('OptionalArgument').length > 0) ||
    definition.getChildren('MacroParameter').length > 0
  ) {
    return
  }

  const nameNode =
    definition.getChild('Csname') ?? definition.getChild('LiteralArgContent')
  const textNode = definition.getChild('DefinitionArgument')
  if (!nameNode || !textNode) {
    return
  }

  const name = /\\([A-Za-z@]+)/u.exec(
    content.substring(nameNode.from, nameNode.to)
  )?.[1]
  const text = content
    .substring(textNode.from + 1, textNode.to - 1)
    // spaces of a fixed width
    .replace(/\\[ ,]|~/g, ' ')

  if (name && isPlainText(text)) {
    return { name, text }
  }
}
