import { EditorState, Transaction, TransactionSpec } from '@codemirror/state'
import {
  packageSuggestionsForCommands,
  packageSuggestionsForEnvironments,
} from '@/ide/human-readable-logs/HumanReadableLogsPackageSuggestions'
import {
  ensurePackage,
  hasPackage,
  lineChanges,
  narrowChanges,
  readPageSetup,
  TextChange,
} from '@modules/page-setup/frontend/js/preamble'

// The packages that the tools of the editor may add
const ADDED = [
  'amsmath',
  'amssymb',
  'array',
  'booktabs',
  'graphicx',
  'hyperref',
  'multirow',
  'svg',
]

// Packages that load the first one
const ALTERNATIVES: Record<string, string[]> = {
  amsmath: ['mathtools'],
  array: ['tabularx', 'tabulary', 'colortbl', 'siunitx'],
}

const LOADED_BY_CLASS: Record<string, string[]> = {
  beamer: ['amsmath', 'amssymb', 'graphicx', 'hyperref'],
  'iitmandi-thesis': ['amsmath', 'amssymb', 'graphicx', 'hyperref'],
  acmart: ['amsmath', 'graphicx', 'hyperref'],
  amsart: ['amsmath'],
  amsbook: ['amsmath'],
}

// amssymb stops with an error after a math font that has these symbols. Many
// classes of publishers load such a font, so it is only added to the classes
// that are known not to.
const CLASSES_FOR_AMSSYMB =
  /^(?:(?:ext)?(?:article|report|book)|letter|minimal|standalone|scr(?:artcl|reprt|book|lttr2)|memoir|IEEEtran|elsarticle|llncs|revtex4-2|ams(?:art|book|proc))$/
const MATH_FONTS = [
  'unicode-math',
  'newtx',
  'newtxmath',
  'newpx',
  'newpxmath',
  'txfonts',
  'pxfonts',
  'mathdesign',
  'stix',
  'stix2',
  'mathabx',
  'MnSymbol',
  'fdsymbol',
  'kpfonts',
  'libertinust1math',
]

/** The names of the packages that the commands in some LaTeX come from */
export function neededPackages(latex: string): string[] {
  const names = new Set<string>()
  for (const [command, environment] of latex.matchAll(
    /\\begin\{([^{}]*)\}|\\(?:[a-zA-Z]+|[^a-zA-Z])/g
  )) {
    const suggestion = environment
      ? packageSuggestionsForEnvironments.get(environment)
      : packageSuggestionsForCommands.get(command)
    if (suggestion && ADDED.includes(suggestion.name)) {
      names.add(suggestion.name)
    }
  }
  return [...names]
}

const documentClassOf = (doc: string): string | null => {
  const documentClass = readPageSetup(doc)?.documentClass
  // A subfile's preamble is skipped when compiled from its main file, and runs
  // after the main file's preamble when compiled alone
  return documentClass && documentClass !== 'subfiles' ? documentClass : null
}

/** Whether packages can be added to this text: only a main file has a preamble */
export function isMainFile(doc: string): boolean {
  return documentClassOf(doc) !== null
}

/**
 * The changes to the preamble that load the packages which `latex` needs.
 * None when the text is not a main file, or loads them already. When
 * `currentDoc` differs from `doc` (a dialog snapshot), packages already
 * satisfied or unsafe in `currentDoc` are skipped too.
 */
export function neededPackageChanges(
  doc: string,
  latex: string,
  currentDoc = doc
): TextChange[] {
  const documentClass = documentClassOf(currentDoc)
  if (!documentClass || !documentClassOf(doc)) return []
  let text = doc
  for (const name of neededPackages(latex)) {
    if (LOADED_BY_CLASS[documentClass]?.includes(name)) continue
    if (
      name === 'amssymb' &&
      (!CLASSES_FOR_AMSSYMB.test(documentClass) ||
        hasPackage(currentDoc, MATH_FONTS))
    ) {
      continue
    }
    // cleveref has to be loaded after hyperref
    if (name === 'hyperref' && hasPackage(currentDoc, ['cleveref'])) continue
    if (
      currentDoc !== doc &&
      ensurePackage(currentDoc, name, ALTERNATIVES[name]) === currentDoc
    ) {
      continue
    }
    text = ensurePackage(text, name, ALTERNATIVES[name])
  }
  return narrowChanges(doc, lineChanges(doc, text))
}

/**
 * Dispatches a transaction that puts in `latex`, together with the changes
 * that load the packages it needs, so that one undo takes back both.
 */
export function withNeededPackages(
  state: EditorState,
  latex: string,
  dispatch: (
    first: Transaction | TransactionSpec,
    ...rest: TransactionSpec[]
  ) => void,
  currentState = state
) {
  return (transaction: Transaction) => {
    const changes = neededPackageChanges(
      state.doc.toString(),
      latex,
      currentState.doc.toString()
    )
    if (changes.length === 0) {
      dispatch(transaction)
      return
    }
    const userEvent = transaction.annotation(Transaction.userEvent)
    dispatch(
      {
        changes: transaction.changes,
        selection: transaction.selection,
        effects: transaction.effects,
        scrollIntoView: transaction.scrollIntoView,
        annotations: userEvent ? Transaction.userEvent.of(userEvent) : [],
      },
      { changes }
    )
  }
}
