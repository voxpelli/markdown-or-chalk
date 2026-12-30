import { toMarkdown } from 'mdast-util-to-markdown';

import { createOptionsCache } from '../mdast-handlers.js';
import { escapeHtml, escapeHtmlAttribute } from '../utils/html-escape.js';
import { unicodeLogSymbols } from '../utils/log-symbols-plain.js';
import { mdastTableHelper } from '../utils/mdast-table.js';
import { clampHeadingLevel, indentText } from '../utils/misc.js';
import { filterHyperlinkUrl, filterImageUrl } from '../utils/url.js';

/** @import { Nodes, Parents, TableCell, TableRow } from 'mdast' */
/** @import { Info, State } from 'mdast-util-to-markdown' */
/** @import { FromMdast } from '../mdast-output-types.js' */
/** @import { HtmlStyledOutput, TextStylingInterface } from '../style-interface-types.js' */

/**
 * @template N
 * @typedef {(node: N, parent: Parents | undefined, state: State, Info: Info) => string} Handle
 */

/**
 * @param {TableCell} cell
 * @param {'th' | 'td'} cellTag
 * @param {State} state
 * @param {Info} info
 * @returns {string}
 */
function renderCell (cell, cellTag, state, info) {
  return `<${cellTag}>${state.containerPhrasing(cell, { ...info, before: '', after: '' })}</${cellTag}>`;
}

/**
 * @param {TableRow | undefined} row
 * @param {'th' | 'td'} cellTag
 * @param {State} state
 * @param {Info} info
 * @returns {string}
 */
function renderRow (row, cellTag, state, info) {
  const cells = (row?.children ?? []).map(cell => renderCell(cell, cellTag, state, info));

  return `<tr>${cells.join('')}</tr>`;
}

/**
 * Semantic HTML only — no classes and no inline styles, per the project's
 * "emit semantic HTML, consumers style it" rule. The one exception is the
 * conventional `language-*` class on code blocks, which is the hook every
 * client-side highlighter looks for (highlighting itself is out of scope).
 */
const htmlOptions = createOptionsCache(format => ({
  handlers: /** @satisfies {{ [K in Nodes['type']]?: Handle<Extract<Nodes, { type: K }>> }} */ ({
    text (node) {
      return escapeHtml(node.value);
    },
    paragraph (node, _parent, state, info) {
      return `<p>${state.containerPhrasing(node, { ...info, before: '', after: '' })}</p>`;
    },
    // The styling nodes render through `format`, so a customized styler —
    // `{ ...getOutputStyler('html'), header }` — has its overrides honored here
    // exactly as the terminal styles do
    heading (node, _parent, state, info) {
      return format.header(
        state.containerPhrasing(node, { ...info, before: '', after: '' }),
        node.depth
      );
    },
    strong (node, _parent, state, info) {
      return format.bold(state.containerPhrasing(node, { ...info, before: '', after: '' }));
    },
    emphasis (node, _parent, state, info) {
      return format.italic(state.containerPhrasing(node, { ...info, before: '', after: '' }));
    },
    delete (node, _parent, state, info) {
      return format.strikethrough(state.containerPhrasing(node, { ...info, before: '', after: '' }));
    },
    inlineCode (node) {
      // Through `format` like the other styling nodes — `code()` already
      // escapes, so this must not escape first or the markup arrives doubled
      return format.code(node.value);
    },
    code (node) {
      // Restricted rather than merely escaped: this lands in a class name, and
      // `lang` is free-form on a programmatically built tree
      const languageClass = node.lang && /^[\w.+-]+$/.test(node.lang)
        ? ` class="language-${node.lang}"`
        : '';
      return `<pre><code${languageClass}>${escapeHtml(node.value)}</code></pre>`;
    },
    link (node, _parent, state, info) {
      // Serialized children rather than toString(), so nested markup inside the
      // link text survives — and through `format` so overrides are honored
      return format.hyperlink(
        state.containerPhrasing(node, { ...info, before: '', after: '' }),
        node.url
      );
    },
    linkReference (node, _parent, state, info) {
      // Reference links have no url of their own; without a handler they fall
      // through to markdown serialization and leak `[text][id]` into the page
      return state.containerPhrasing(node, { ...info, before: '', after: '' });
    },
    imageReference (node) {
      return escapeHtml(node.alt ?? '');
    },
    listItem (node, _parent, state, info) {
      // Reached only when a listItem is rendered outside a list — `list` below
      // handles its own children. Without this the default markdown handler
      // takes it and prints a `* ` bullet into the page
      return `<li>${state.containerFlow(node, info)}</li>`;
    },
    definition () {
      // The definition itself is not rendered content — its url is resolved by
      // whoever pairs it with its references
      return '';
    },
    image (node) {
      const safeUrl = filterImageUrl(node.url);
      const alt = ` alt="${escapeHtmlAttribute(node.alt ?? '')}"`;
      const title = node.title ? ` title="${escapeHtmlAttribute(node.title)}"` : '';

      return safeUrl ? `<img src="${escapeHtmlAttribute(safeUrl)}"${alt}${title}>` : escapeHtml(node.alt ?? '');
    },
    blockquote (node, _parent, state, info) {
      return `<blockquote>\n${state.containerFlow(node, info)}\n</blockquote>`;
    },
    footnoteReference (node) {
      const id = escapeHtmlAttribute(node.identifier);
      return `<sup><a href="#fn-${id}" id="fnref-${id}">${escapeHtml(node.label ?? node.identifier)}</a></sup>`;
    },
    footnoteDefinition (node, _parent, state, info) {
      const id = escapeHtmlAttribute(node.identifier);
      return `<div id="fn-${id}">\n${state.containerFlow(node, info)}\n</div>`;
    },
    thematicBreak () {
      return '<hr>';
    },
    break () {
      return '<br>';
    },
    html (node) {
      // Raw HTML passes through — that is what an `html` node means
      return node.value;
    },
    list (node, _parent, state, info) {
      const tag = node.ordered ? 'ol' : 'ul';
      const start = node.ordered && typeof node.start === 'number' && node.start !== 1
        ? ` start="${node.start}"`
        : '';

      const spread = node.spread || node.children.some(child => child.spread);

      const items = node.children.map(child => {
        // A tight item omits paragraph wrappers even beside other blocks.
        const content = spread
          ? state.containerFlow(child, info)
          : child.children.map(block => block.type === 'paragraph'
            ? state.containerPhrasing(block, { ...info, before: '', after: '' })
            : state.handle(block, child, state, info)).join('\n');

        // Task list items render as a disabled checkbox, matching how GitHub
        // and other renderers express `listItem.checked`
        const checkbox = typeof child.checked === 'boolean'
          ? `<input type="checkbox" disabled${child.checked ? ' checked' : ''}> `
          : '';

        return `<li>${checkbox}${content}</li>`;
      });

      return `<${tag}${start}>\n${items.join('\n')}\n</${tag}>`;
    },
    table (node, _parent, state, info) {
      const [headerRow, ...bodyRows] = node.children;

      const head = headerRow ? `<thead>\n${renderRow(headerRow, 'th', state, info)}\n</thead>\n` : '';
      const body = bodyRows.length
        ? `<tbody>\n${bodyRows.map(row => renderRow(row, 'td', state, info)).join('\n')}\n</tbody>\n`
        : '';

      return `<table>\n${head}${body}</table>`;
    },
    // `table` renders its own rows and cells, so these are reached only when one
    // is the node being serialized. The terminal styles get them free from
    // `gfmTableToMarkdown`; without them a tree that renders everywhere else
    // throws here alone
    tableRow (node, _parent, state, info) {
      return renderRow(node, 'td', state, info);
    },
    tableCell (node, _parent, state, info) {
      return renderCell(node, 'td', state, info);
    },
  }),
}));

/**
 * @this {TextStylingInterface | void}
 * @param {Parameters<FromMdast>[0]} node
 * @returns {string}
 */
function htmlOutputFromMdast (node) {
  return toMarkdown(node, htmlOptions(this || htmlOutput));
}

/**
 * Escaping, precisely:
 *
 * - `fromMdast()` escapes `text` nodes, and escapes attributes it builds.
 * - `fromMdast()` does **not** escape `html` nodes — those are raw HTML by
 *   definition and pass through verbatim, so a tree parsed from untrusted
 *   markdown can carry script through this style. Callers own their content
 *   (see VISION); sanitize the tree before rendering if it is not yours.
 * - Most string methods compose already-formatted fragments and so, as in every
 *   other style, do **not** escape their input: `bold`, `italic`, `dim`,
 *   `strikethrough`, `header`, `list` and `hyperlink`'s text all pass through.
 * - `code()` and `json()` are the exceptions and *do* escape, because their
 *   argument is data rather than a rendered fragment — a code span showing
 *   markup is showing it, not applying it.
 *
 * Urls always go through the url filters and are attribute-escaped: links via
 * `filterHyperlinkUrl`, images via `filterImageUrl`, which additionally permits
 * non-scriptable `data:image/*` payloads.
 */
const htmlOutput = /** @satisfies {HtmlStyledOutput} */ (/** @type {const} */({
  type: 'html',

  fromMdast: htmlOutputFromMdast,

  /**
   * @this {TextStylingInterface | void}
   * @param {Parameters<HtmlStyledOutput['table']>[0]} rows
   * @returns {string}
   */
  table (rows) {
    return htmlOutputFromMdast.call(this, mdastTableHelper(rows));
  },

  bold: text => `<strong>${text}</strong>`,
  // No semantic element means "dim"; emphasis matches what markdown mode does
  dim: text => `<em>${text}</em>`,
  italic: text => `<em>${text}</em>`,
  strikethrough: text => `<del>${text}</del>`,
  code: text => `<code>${escapeHtml(text)}</code>`,

  json: value => `<pre><code class="language-json">${escapeHtml(JSON.stringify(value, undefined, 2) ?? 'null')}</code></pre>`,

  hyperlink (text, url) {
    const safeUrl = filterHyperlinkUrl(url);

    return safeUrl ? `<a href="${escapeHtmlAttribute(safeUrl)}">${text}</a>` : text;
  },

  list (items) {
    if (items.length === 0) return '';
    return `<ul>\n${items.map(item => `<li>${item}</li>`).join('\n')}\n</ul>\n`;
  },

  header (text, level = 1) {
    const htmlLevel = clampHeadingLevel(level);
    return `\n<h${htmlLevel}>${text.replaceAll(/\r?\n/g, ' ')}</h${htmlLevel}>\n`;
  },

  indent: indentText,

  get logSymbols () {
    return unicodeLogSymbols;
  },

  get logSymbolsMdast () {
    return unicodeLogSymbols;
  },
}));

export default Object.freeze(htmlOutput);
