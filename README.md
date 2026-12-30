# Markdown or Chalk

Print through a single interface as Markdown, terminal, HTML or plain text output.

[![npm version](https://img.shields.io/npm/v/markdown-or-chalk.svg?style=flat)](https://www.npmjs.com/package/markdown-or-chalk)
[![npm downloads](https://img.shields.io/npm/dm/markdown-or-chalk.svg?style=flat)](https://www.npmjs.com/package/markdown-or-chalk)
[![neostandard javascript style](https://img.shields.io/badge/code_style-neostandard-7fffff?style=flat\&labelColor=ff80ff)](https://github.com/neostandard/neostandard)
[![Module type: ESM](https://img.shields.io/badge/module%20type-esm-brightgreen)](https://github.com/voxpelli/badges-cjs-esm)
[![Types in JS](https://img.shields.io/badge/types_in_js-yes-brightgreen)](https://github.com/voxpelli/types-in-js)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/voxpelli/markdown-or-chalk)

## Usage

The core idea: keep your formatting calls the same, and decide output style at runtime.

```javascript
import { getOutputStyler } from 'markdown-or-chalk';

const printAsMarkdown = true;

const format = getOutputStyler(printAsMarkdown ? 'markdown' : 'ansi');

format.header('Wow');
```

This lets one code path support terminal UX and markdown/report output.

## API

### `getOutputStyler(style)`

Returns a formatter for one of these styles:

* `'markdown'` – Markdown output
* `'ansi'` – ANSI terminal output
* `'html'` – Semantic HTML, with no inline styles and no classes except the conventional `language-*` on code blocks
* `'text'` – Plain text, with no ANSI and no markup — for pipes, log files and `NO_COLOR`
* `'ansi-rich'` – `'ansi'` plus boxed, syntax-highlighted code blocks

Unknown styles throw a `TypeError`.

Only `'ansi-rich'` loads `boxen` and `emphasize`, and both are **optional peer
dependencies** — install them yourself if you select that style. Plain `'ansi'`
renders code blocks with a dim rule instead. Run `npm run bench` for the numbers.

### Customizing a style

Every style is a plain frozen object, so a copy with overrides works — including
inside `fromMdast()`:

```javascript
import { getOutputStyler } from 'markdown-or-chalk';

const format = {
  ...getOutputStyler('ansi'),
  header: text => `=== ${text} ===`,
};

format.fromMdast({ type: 'heading', depth: 1, children: [{ type: 'text', value: 'Wow' }] });
// '=== Wow ===\n'
```

`fromMdast()` honours overrides in `'ansi'`, `'ansi-rich'`, `'html'` and
`'text'`. `'markdown'` is the exception: it serializes stock, so that its output
stays valid markdown rather than whatever a caller substituted. Overrides still
apply when you call its string methods directly.

An override is read off `this`, so it has to stay attached to the styler —
`const { fromMdast } = format` renders with the base style, not with yours.

### `getMdastOutputter(style)`

Returns only the `fromMdast` renderer function for the selected style.

### Instance Methods

| Method                           | Description                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `header(text, level?)`           | Heading (1-6, default 1). Markdown: `# text`. Terminal: bold+underline                                                               |
| `bold(text)`                     | Bold. Markdown: `**text**`. Terminal: bold                                                                                           |
| `dim(text)`                      | Dim/italic. Markdown: `_text_`. Terminal: dim                                                                                        |
| `italic(text)`                   | Italic. Markdown: `_text_`. Terminal: italic                                                                                         |
| `strikethrough(text)`            | Strikethrough. Markdown: `~~text~~`. Terminal: strikethrough                                                                         |
| `code(text)`                     | Inline code. Markdown: `` `text` ``. Terminal: plain text                                                                            |
| `hyperlink(text, url, options?)` | Link. Markdown: `[text](url)` (options ignored). Terminal: terminal link. Options: `{ fallback?: boolean, fallbackToUrl?: boolean }` |
| `list(items)`                    | Bullet list. Markdown: `* item`. Terminal: `- item`                                                                                  |
| `indent(text, level?)`           | Indent by level × 2 spaces (default level is 1)                                                                                      |
| `json(value)`                    | JSON output. Markdown: fenced code block. Terminal: plain JSON                                                                       |
| `table(rows, align?, options?)`  | Table. Markdown: GFM table (supports `{ tablePipeAlign?: boolean }`). Terminal: aligned columns (`align` is markdown-only)           |
| `fromMdast(node, options?)`      | Render any mdast node to string                                                                                                      |

### Getters

| Getter            | Returns                                                      |
| ----------------- | ------------------------------------------------------------ |
| `type`            | the selected style string                                    |
| `logSymbols`      | `{info, success, warning, error}` — emoji or styled symbols  |
| `logSymbolsMdast` | `{info, success, warning, error}` — mdast-compatible symbols |

### Exported Helpers

| Helper                                 | Description                                   |
| -------------------------------------- | --------------------------------------------- |
| `mdastTableHelper(rows, align?)`       | Build an mdast Table node                     |
| `mdastListHelper(items)`               | Build an mdast List node                      |
| `mdastLinkify(value, url, skipLinks?)` | Build an mdast Link or Text node              |
| `ensurePhrasingContentList(list)`      | Turn strings into mdast Text nodes for a tree |

### Advanced: mdast helpers

Compose `fromMdast` with the mdast helpers to build rich structured output:

```javascript
import { getMdastOutputter, mdastListHelper, mdastLinkify } from 'markdown-or-chalk';

const fromMdast = getMdastOutputter('markdown');

const list = mdastListHelper([
  [mdastLinkify('chalk', 'https://www.npmjs.com/package/chalk')],
  [mdastLinkify('mdast', 'https://www.npmjs.com/package/mdast')],
  ['plain text item'],
]);

console.log(fromMdast(list));
// * [chalk](https://www.npmjs.com/package/chalk)
// * [mdast](https://www.npmjs.com/package/mdast)
// * plain text item
```

## Migrating from 0.3.2 to 0.4.0

* Pass an explicit style to `getOutputStyler()` or `getMdastOutputter()`. Replace `true` with `'markdown'` and replace `false` or `'chalk'` with `'ansi'`. Removed selectors throw a `TypeError`.
* Import Chalk separately if you used the `.chalk` getter. Update any mode checks that expect `.type === 'chalk'`.
* For boxed, syntax-highlighted code blocks, install `boxen@^8.0.1` and `emphasize@^7.0.0` and select `'ansi-rich'`. The other styles work without either peer.
* Upgrade to Node.js `^22.19.0 || >=24.5.0`. These versions preserve outer terminal styles when formatting is nested.
* Recheck snapshots for links, lists, tables, and code blocks if your application depends on exact output.

On 0.2.x, replace `new MarkdownOrChalk(true)` with `getOutputStyler('markdown')` and `new MarkdownOrChalk(false)` with `getOutputStyler('ansi')`.

## Rendering content you receive

* `html` escapes mdast text and generated attributes and filters link and image URLs. Raw mdast `html` nodes pass through unchanged. Sanitize untrusted trees before rendering, and pass trusted or escaped fragments to string methods such as `bold()` and `header()`.
* `markdown` serializes mdast as Markdown, including raw HTML. Apply your Markdown viewer’s safety policy before displaying it. The standalone `hyperlink()` helper filters URLs.
* `ansi`, `ansi-rich`, and `text` strip recognized ANSI escapes from mdast text and filter link URLs. ANSI renderers can emit styling and honor intentionally preformatted `ansiTextElement` nodes. Use `text` for logs and pipes when you want plain output.

## Used by

* [`@voxpelli/pretty-ts-errors-cli`](https://github.com/voxpelli/pretty-ts-errors-cli)
* [`compare-eslint-configs`](https://github.com/voxpelli/compare-eslint-configs)

## See also

* [`chalk`](https://www.npmjs.com/package/chalk)
* [`mdast`](https://www.npmjs.com/package/mdast)
* [`mdast-util-to-markdown`](https://www.npmjs.com/package/mdast-util-to-markdown)
