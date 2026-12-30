/**
 * CSI (colour, cursor) and OSC (hyperlink, title) sequences.
 *
 * Deliberately not the `ansi-regex` pattern: that one restricts OSC payloads to
 * a URL-ish character class that excludes `|`, so an OSC 8 hyperlink whose URL
 * contains a pipe is only partially matched. This uses the general grammar —
 * OSC runs to its BEL or ST terminator whatever it contains.
 *
 * Two deliberate narrowings, both because a caller-supplied string reaches this
 * and a character wrongly counted as part of an escape is a character
 * `escapeInCell` never escapes:
 *
 * - `\` (0x5C) and `|` (0x7C) are cut out of the CSI final-byte class. ECMA-48
 *   admits them and no terminal emits them, so admitting them here bought
 *   nothing and let `ESC[|` swallow the one character that most needs escaping.
 * - A lone introducer matches as a one-character sequence. Without it an
 *   unterminated OSC opener made the payload run to the *next* terminator
 *   anywhere in the string, hiding everything in between; with it, the opener
 *   is consumed and the rest of the string stays visible. It also keeps a stray
 *   ESC out of text the `text` style promises is escape-free.
 *
 * An OSC payload ends at a terminator or the next OSC opener. Excluding
 * introducers from the payload means an incomplete OSC never scans across
 * another opener. The disjoint payload runs keep matching linear without
 * cutting off long, complete hyperlinks.
 *
 * C1 introducers are matched alongside their `ESC`-prefixed forms — `U+009B`
 * for CSI, `U+009D` for OSC, `U+009C` as an ST terminator — so a raw one cannot
 * survive into output documented as escape-free. The fallback removes any
 * remaining C1 control from literal text.
 */
const ANSI_PATTERN = '(?:\\u001B\\]|\\u009D)[^\\u0007\\u001B\\u009C\\u009D]*(?:\\u0007|\\u001B\\\\|\\u009C)|(?:\\u001B\\[|\\u009B)[\\u0030-\\u003F]*[\\u0020-\\u002F]*[\\u0040-\\u005B\\u005D-\\u007B\\u007D\\u007E]|[\\u001B\\u0080-\\u009F]';

// Compiled once: this runs per table cell and per text node. Safe to share —
// `matchAll` iterates a clone and `replaceAll` resets lastIndex itself.
const ANSI_REGEXP = new RegExp(ANSI_PATTERN, 'g');

/**
 * Splits a string into alternating plain-text and escape-sequence runs, so a
 * caller can transform the visible text without touching the escapes — a pipe
 * inside an OSC 8 hyperlink URL must not be escaped like a visible one.
 *
 * @param {string} value
 * @param {(text: string) => string} callback
 * @returns {string}
 */
export function mapVisibleText (value, callback) {
  let result = '';
  let lastIndex = 0;

  for (const match of value.matchAll(ANSI_REGEXP)) {
    result += callback(value.slice(lastIndex, match.index)) + match[0];
    lastIndex = match.index + match[0].length;
  }

  return result + callback(value.slice(lastIndex));
}

/**
 * @param {string} value
 * @returns {string}
 */
export function stripAnsi (value) {
  return value.replaceAll(ANSI_REGEXP, '');
}
