// [fullLine, lineNumber, messageType, message]
const LINE_SPLITTER_REGEX = /^\[(\d+)].*>\s(INFO|WARN|ERROR|FATAL)\s-\s(.*)$/

const MULTILINE_WARNING_REGEX = /^Warning--(.+)\n--line (\d+) of file (.+)$/m
const SINGLELINE_WARNING_REGEX = /^Warning--(.+)$/m
const MULTILINE_ERROR_REGEX =
  /^(.*)---line (\d+) of file (.*)\n([^]+?)\nI'm skipping whatever remains of this entry$/m
const BAD_CROSS_REFERENCE_REGEX =
  /^(A bad cross reference---entry ".+?"\nrefers to entry.+?, which doesn't exist)$/m
const MULTILINE_COMMAND_ERROR_REGEX =
  /^(.*)\n?---line (\d+) of file (.*)\n([^]+?)\nI'm skipping whatever remains of this command$/m
// Errors hit in BST file have a slightly different format
const BST_ERROR_REGEX =
  /^(?! : )(.*?)\nwhile executing---line (\d+) of file (.*)/m
// BibTeX can't do anything without these commands
const NO_STYLE_REGEX =
  /^I found no \\bibstyle command---while reading file .+$/m
const NO_CITATION_REGEX =
  /^I found no \\citation commands---while reading file .+$/m
// Without \bibliography nobody asked for a list of references, so nothing is
// missing. Some classes (tufte-handout) let BibTeX run all the same.
const NO_DATA_REGEX = /^I found no \\bibdata command---while reading file .+$/m
// With \includeonly (or when compiling one chapter), omitted chapters have no
// .aux file yet, which is intentional rather than a BibTeX error.
const MISSING_INCLUDE_AUX_BLOCK_REGEX =
  /^I couldn't open auxiliary file [^\n]+\n---line \d+ of file [^\n]+\n\s*:\s*\\@input\{[^\n]*\n(?:\s*:[^\n]*\n)*I'm skipping whatever remains of this command(?:\n|$)/gm
// Biber copies each .bib file under another name before it reads it
const BIBER_SOURCE_REGEX = /^Found BibTeX data source '(.+)'$/
const BIBER_FILE_ERROR_REGEX = /^BibTeX subsystem: (\/.+), line (\d+), (.+)$/

const MESSAGE_LEVELS = {
  INFO: 'info',
  WARN: 'warning',
  ERROR: 'error',
  FATAL: 'error',
}

type Parser<T> = [RegExp, (match: RegExpExecArray) => T]

const parserReducer = function (maxErrors: number | null) {
  return function <T>(
    accumulator: [T[], string],
    parser: Parser<T>
  ): [T[], string] {
    const consume = function (
      logText: string,
      regex: RegExp,
      process: (match: RegExpExecArray) => T
    ): [T[], string] {
      let match
      let text = logText
      const result: T[] = []
      let iterationCount = 0

      while ((match = regex.exec(text))) {
        iterationCount++
        const newEntry = process(match)

        // Too many log entries can cause browser crashes
        // Construct a too many files error from the last match
        if (maxErrors != null && iterationCount >= maxErrors) {
          return [result, '']
        }

        result.push(newEntry)
        text =
          match.input.slice(0, match.index) +
          match.input.slice(
            match.index + match[0].length + 1,
            match.input.length
          )
      }

      return [result, text]
    }

    const [currentErrors, text] = accumulator
    const [regex, process] = parser
    const [errors, _remainingText] = consume(text, regex, process)
    return [currentErrors.concat(errors), _remainingText]
  }
}

export type BibLogEntry = {
  file: string
  level: string
  message: string
  line: string
  raw: string
  ruleId?: string
}

// Which advice (HumanReadableLogsExtraHints.tsx) belongs to a BibTeX warning
function warningRuleId(message: string): string | undefined {
  if (/^(?:empty|no|to sort, need|there's no) .+ in \S+$/.test(message)) {
    return 'hint_bib_field_missing'
  }
  if (/^entry type for .+ isn't style-file defined$/.test(message)) {
    return 'hint_bib_type_unknown'
  }
}

const BIB_ERROR_RULES: [RegExp, string][] = [
  [/^I was expecting a `,' or a `}'/, 'hint_bib_missing_comma'],
  [/^Illegal end of database file/, 'hint_bib_illegal_end'],
  [/^Repeated entry$/, 'hint_bib_repeated_entry'],
  [/^I was expecting an "="$/, 'hint_bib_missing_equals'],
  [/^I couldn't open style file /, 'hint_bib_style_not_found'],
]

function errorRuleId(message: string): string | undefined {
  const first = message.trim()
  return BIB_ERROR_RULES.find(([regex]) => regex.test(first))?.[1]
}

export default class BibLogParser {
  text: string
  options: Record<string, any>
  lines: string[]
  warningParsers: Parser<BibLogEntry>[]
  errorParsers: Parser<BibLogEntry>[]

  constructor(text: string, options = {}) {
    if (typeof text !== 'string') {
      throw new Error('BibLogParser Error: text parameter must be a string')
    }
    this.text = text.replace(/(\r\n)|\r/g, '\n')
    this.options = options
    this.lines = this.text.split('\n')

    // each parser is a pair of [regex, processFunction], where processFunction
    // describes how to transform the regex mactch into a log entry object.
    this.warningParsers = [
      [
        MULTILINE_WARNING_REGEX,
        function (match) {
          const [fullMatch, message, lineNumber, fileName] = match
          return {
            file: fileName,
            level: 'warning',
            message,
            line: lineNumber,
            raw: fullMatch,
            ruleId: warningRuleId(message),
          }
        },
      ],
      [
        SINGLELINE_WARNING_REGEX,
        function (match) {
          const [fullMatch, message] = match
          return {
            file: '',
            level: 'warning',
            message,
            line: '',
            raw: fullMatch,
            ruleId: warningRuleId(message),
          }
        },
      ],
      [
        NO_CITATION_REGEX,
        function (match) {
          return {
            file: '',
            level: 'warning',
            message:
              'The bibliography is empty: nothing is cited yet. Use \\cite, or \\nocite{*} to list every entry.',
            line: '',
            raw: match[0],
          }
        },
      ],
    ]
    this.errorParsers = [
      [
        NO_STYLE_REGEX,
        function (match) {
          return {
            file: '',
            level: 'error',
            message:
              'No bibliography style is set, so no references are printed. Add a line such as \\bibliographystyle{plain} before \\bibliography.',
            line: '',
            raw: match[0],
          }
        },
      ],
      [
        BST_ERROR_REGEX,
        function (match) {
          const [fullMatch, firstMessage, lineNumber, fileName] = match
          return {
            file: fileName,
            level: 'error',
            message: firstMessage,
            line: lineNumber,
            raw: fullMatch,
          }
        },
      ],
      [
        MULTILINE_ERROR_REGEX,
        function (match) {
          const [fullMatch, firstMessage, lineNumber, fileName, secondMessage] =
            match
          return {
            file: fileName,
            level: 'error',
            message: firstMessage + '\n' + secondMessage,
            line: lineNumber,
            raw: fullMatch,
            ruleId: errorRuleId(firstMessage),
          }
        },
      ],
      [
        BAD_CROSS_REFERENCE_REGEX,
        function (match) {
          const [fullMatch, message] = match
          return {
            file: '',
            level: 'error',
            message,
            line: '',
            raw: fullMatch,
          }
        },
      ],
      [
        MULTILINE_COMMAND_ERROR_REGEX,
        function (match) {
          const [fullMatch, firstMessage, lineNumber, fileName, secondMessage] =
            match
          return {
            file: fileName,
            level: 'error',
            message: firstMessage + '\n' + secondMessage,
            line: lineNumber,
            raw: fullMatch,
            ruleId: errorRuleId(firstMessage),
          }
        },
      ],
    ]
  }

  parseBibtex() {
    if (NO_DATA_REGEX.test(this.text)) {
      this.text = this.text
        .replace(NO_STYLE_REGEX, '')
        .replace(NO_CITATION_REGEX, '')
    }
    this.text = this.text.replace(MISSING_INCLUDE_AUX_BLOCK_REGEX, '')
    // reduce over the parsers, starting with the log text,
    const [allWarnings, remainingText] = this.warningParsers.reduce(
      parserReducer(this.options.maxErrors),
      [[] as BibLogEntry[], this.text]
    )
    const [allErrors] = this.errorParsers.reduce(
      parserReducer(this.options.maxErrors),
      [[] as BibLogEntry[], remainingText]
    )

    return {
      all: allWarnings.concat(allErrors),
      errors: allErrors,
      warnings: allWarnings,
      files: [], // not used
      typesetting: [], // not used
    }
  }

  parseBiber() {
    const result: Record<
      'all' | 'errors' | 'warnings' | 'files' | 'typesetting',
      BibLogEntry[]
    > = {
      all: [],
      errors: [],
      warnings: [],
      files: [], // not used
      typesetting: [], // not used
    }
    // the .bib file that Biber is reading
    let source = ''
    this.lines.forEach(function (line) {
      const match = line.match(LINE_SPLITTER_REGEX)
      if (match) {
        const [fullLine, , messageType, message] = match
        const newEntry = {
          file: '',
          level:
            MESSAGE_LEVELS[messageType as keyof typeof MESSAGE_LEVELS] ||
            'INFO',
          message,
          line: '',
          raw: fullLine,
        }
        source = message.match(BIBER_SOURCE_REGEX)?.[1] ?? source
        // try extract file, line-number and the 'real' message from lines like:
        //   BibTeX subsystem: /.../original.bib_123.utf8, line 8, syntax error: it's bad
        // or, in newer versions, with a hash in place of the file's name
        const lineMatch = message.match(BIBER_FILE_ERROR_REGEX)
        if (lineMatch) {
          const [, copy, lineNumber, realMessage] = lineMatch
          newEntry.file = copy.match(/([^/]+\.\w+)_[^/]+$/)?.[1] ?? source
          newEntry.line = lineNumber
          newEntry.message = realMessage
        }
        result.all.push(newEntry)
        switch (newEntry.level) {
          case 'error':
            return result.errors.push(newEntry)
          case 'warning':
            return result.warnings.push(newEntry)
        }
      }
    })
    return result
  }

  parse() {
    const firstLine = this.lines[0]
    if (firstLine.match(/^.*INFO - This is Biber.*$/)) {
      return this.parseBiber()
    } else if (firstLine.match(/^This is BibTeX, Version.+$/)) {
      return this.parseBibtex()
    } else {
      throw new Error(
        'BibLogParser Error: cannot determine whether text is biber or bibtex output'
      )
    }
  }
}
