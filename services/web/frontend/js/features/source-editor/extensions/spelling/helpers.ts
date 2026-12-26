export const WORD_REGEX =
  /\\?['\p{L}\p{M}]+(?:[\u200c\u200d][\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*)*/gu
export const BARE_URL_REGEX =
  /\b(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>{}()[\]"'\\]+/gi
