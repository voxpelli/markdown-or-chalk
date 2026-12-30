import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item';
import { toMarkdown } from 'mdast-util-to-markdown';

import { mdastTableHelper } from '../utils/mdast-table.js';
import { clampHeadingLevel, indentText } from '../utils/misc.js';
import { filterHyperlinkUrl } from '../utils/url.js';

/** @import { Options } from 'mdast-util-to-markdown' */
/** @import { FromMdast } from '../mdast-output-types.js' */
/** @import { LogSymbols } from '../log-symbols-types.js' */
/** @import { MarkdownStyledOutput } from '../style-interface-types.js' */

/**
 * @param {{ tablePipeAlign?: boolean|undefined }} [options]
 * @returns {Options}
 */
const markdownOptions = ({ tablePipeAlign } = {}) => ({
  extensions: [
    gfmFootnoteToMarkdown(),
    gfmStrikethroughToMarkdown(),
    gfmTableToMarkdown({ tablePipeAlign }),
    gfmTaskListItemToMarkdown(),
  ],
});

// Reused across calls — the extensions and handlers are identical for every
// call that doesn't override tablePipeAlign
const defaultMarkdownOptions = markdownOptions();

/** @type {FromMdast} */
const markdownOutputFromMdast = (node, options) => toMarkdown(
  node,
  options?.tablePipeAlign === undefined ? defaultMarkdownOptions : markdownOptions(options)
);

const markdownLogSymbols = /** @satisfies {LogSymbols} */ (Object.freeze({
  info: ':information_source:',
  error: ':stop_sign:',
  success: ':white_check_mark:',
  warning: ':warning:',
}));

/**
 * Escape structural brackets in composed Markdown while leaving code spans
 * intact. A code span closes at the next backtick run of the same length.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeLinkLabel (text) {
  /** @type {Map<number, number[]>} */
  const fences = new Map();

  for (const match of [...text.matchAll(/`+/g)].toReversed()) {
    const [fence] = match;
    const { length } = fence;
    const positions = fences.get(length) ?? [];

    positions.push(match.index);
    fences.set(length, positions);
  }

  let codeEnd = 0;

  return text.replaceAll(/\\[\\`[\]]|`+|[[\]]/g, (token, /** @type {number} */ offset) => {
    if (offset < codeEnd) return token;
    if (token === '[' || token === ']') return '\\' + token;

    if (token.startsWith('`')) {
      const positions = fences.get(token.length);

      while (positions?.length && (positions.at(-1) ?? Infinity) <= offset) positions.pop();

      const close = positions?.at(-1);

      if (close !== undefined) codeEnd = close + token.length;
    }

    return token;
  });
}

const markdownOutput = /** @satisfies {MarkdownStyledOutput} */ (/** @type {const} */({
  type: 'markdown',

  fromMdast: markdownOutputFromMdast,

  bold: text => `**${text}**`,
  // Note: In markdown mode, dim renders as italic (_text_) since markdown has no "dim" concept.
  dim: text => `_${text}_`,
  italic: text => `_${text}_`,
  strikethrough: text => `~~${text}~~`,

  // Both fence through the serializer rather than by hand, so a value's
  // backtick runs and padding are handled the same way fromMdast() handles them
  json: value => markdownOutputFromMdast({
    type: 'code',
    lang: 'json',
    value: JSON.stringify(value) ?? 'null',
  }).trimEnd(),

  code: text => markdownOutputFromMdast({
    type: 'paragraph',
    children: [{ type: 'inlineCode', value: text }],
  }).trimEnd(),

  hyperlink (text, url) {
    const safeUrl = filterHyperlinkUrl(url);

    if (!safeUrl) return text;

    // `text` is already-formatted output here, exactly as it is for bold() and
    // the rest — `hyperlink(bold(x), url)` has to keep working — so only the
    // two characters that would break the link *structure* are escaped, not
    // markdown syntax in general. The url is escaped the way the serializer
    // does it: angle brackets when needed, backslashes otherwise.
    const escapedText = escapeLinkLabel(text);
    // A code span containing an unescaped ]: can look like a reference
    // definition at the start of a line. An empty title disambiguates it.
    const title = /(?<!\\)(?:\\\\)*\]:/.test(escapedText) ? ' ""' : '';
    const escapedUrl = /\s/.test(safeUrl)
      ? `<${safeUrl.replaceAll(/[<>\\]/g, String.raw`\$&`)}>`
      : safeUrl.replaceAll(/[()<>\\]/g, String.raw`\$&`);

    return `[${escapedText}](${escapedUrl}${title})`;
  },

  list (items) {
    if (items.length === 0) return '';
    // `this?.indent` so an overridden indent() is honoured, falling back when
    // the method is detached from its styler
    return items.map(item => '* ' + (this?.indent ?? indentText)(item).trimStart()).join('\n') + '\n';
  },

  header (text, level = 1) {
    // A heading is single-line by definition — collapse any newlines
    const singleLineText = text.replaceAll(/\r?\n/g, ' ');

    return `\n${''.padStart(clampHeadingLevel(level), '#')} ${singleLineText}\n`;
  },

  indent: indentText,

  table: (rows, align, { tablePipeAlign } = {}) =>
    markdownOutputFromMdast(
      mdastTableHelper(rows, align),
      { tablePipeAlign }
    ),

  get logSymbols () {
    return markdownLogSymbols;
  },

  get logSymbolsMdast () {
    return markdownLogSymbols;
  },
}));

export default Object.freeze(markdownOutput);
