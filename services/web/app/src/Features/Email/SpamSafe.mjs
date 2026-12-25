import XRegExp from 'xregexp'

// A note about SAFE_REGEX:
// We have to escape the escape characters because XRegExp compiles it first.
// \p{L} = any letter in any language
// \p{M} = marks that belong to a letter, such as the vowel signs of Hindi, Tamil
//         and most other Indian scripts
// \p{N} = any kind of numeric character
// \p{Zs} = any kind of space, but no new line
// U+200C and U+200D join or separate letters in Indian scripts and in Persian
// https://www.regular-expressions.info/unicode.html#prop is a good resource for
// more obscure regex features. standard RegExp does not support these

const HAN_REGEX = XRegExp('\\p{Han}')
const HAS_LETTER_OR_DIGIT_REGEX = XRegExp('[\\p{L}\\p{N}]')
const SAFE_REGEX = XRegExp(
  "^[\\p{L}\\p{M}\\p{N}\\p{Zs}\\u200C\\u200D\\-_!'&\\(\\)]+$"
)
const EMAIL_REGEX = XRegExp('^[\\p{L}\\p{N}.+_-]+@[\\w.-]+$')
const SPAM_TAGS_REGEX = /qun|jiaqun|jia|jnd/i
// Signs that are common in the names of projects, as in "Lab 3: Optics", "Report,
// final", "Thesis v2.1" or "C++ notes". None of them may join two words, since
// mail programs turn "site.example" into a link: a dot, colon, comma or semicolon
// only counts between two digits, or before a space or the end
const PROJECT_NAME_SIGNS_REGEX =
  /(?<=\d)[.:,](?=\d)|(?<=[^\s.:,;])[.:,;](?=\s|$)|[#+]/g
// Six digits or more, also with spaces, dashes or other signs between them, may
// be the number of a phone or of a chat group
const LONG_NUMBER_REGEX = /\d(?:[\s\-_().:,;+#]*\d){5}/
// As in "Dr. A. Kumar": a dot at the end of a word is not part of a web address
const INITIAL_REGEX = /\.(?=\s|$)/g

const MAX_USER_NAME_LENGTH = 60
const MAX_EMAIL_LENGTH = 50

function countDigits(str) {
  return (str.match(/\d/g) || []).length
}

const SpamSafe = {
  isSafeUserName(name) {
    if (typeof name !== 'string' || !HAS_LETTER_OR_DIGIT_REGEX.test(name)) {
      return false
    }
    return (
      SAFE_REGEX.test(name.replace(INITIAL_REGEX, '')) &&
      name.length <= MAX_USER_NAME_LENGTH
    )
  },

  isSafeProjectName(name) {
    if (typeof name !== 'string' || !HAS_LETTER_OR_DIGIT_REGEX.test(name)) {
      return false
    }
    if (SPAM_TAGS_REGEX.test(name) || LONG_NUMBER_REGEX.test(name)) {
      return false
    }

    if (HAN_REGEX.test(name)) {
      return SAFE_REGEX.test(name) && name.length <= 10
    }
    return (
      SAFE_REGEX.test(name.replace(PROJECT_NAME_SIGNS_REGEX, '')) &&
      name.length <= 100
    )
  },

  isSafeEmail(email) {
    if (!EMAIL_REGEX.test(email) || email.length > MAX_EMAIL_LENGTH) {
      return false
    }

    // All-digits, e.g. qq, is safe, but mixed digits and letters is not.
    const localPart = email.split('@')[0]
    const digitCount = countDigits(localPart)
    return digitCount === localPart.length || digitCount <= 5
  },

  safeUserName(name, alternative, project) {
    if (project == null) {
      project = false
    }
    if (SpamSafe.isSafeUserName(name)) {
      return name
    }
    return alternative
  },

  safeProjectName(name, alternative) {
    if (SpamSafe.isSafeProjectName(name)) {
      return name
    }
    return alternative
  },

  safeEmail(email, alternative) {
    if (SpamSafe.isSafeEmail(email)) {
      return email
    }
    return alternative
  },
}

export default SpamSafe
