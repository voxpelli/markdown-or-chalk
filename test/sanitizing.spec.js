import assert from 'node:assert/strict';
import {
  after, before, describe, it,
} from 'node:test';

import { getMdastOutputter, getOutputStyler } from '../index.js';
import { mapVisibleText } from '../lib/utils/ansi.js';
import { filterHyperlinkUrl, filterImageUrl } from '../lib/utils/url.js';
import { forceColor } from './force-color.js';

const ESC = String.fromCodePoint(0x1B);
const BEL = String.fromCodePoint(0x07);
/** C1 CSI — a single code point that some parsers read as `ESC [` */
const C1_CSI = String.fromCodePoint(0x9B);

describe('url filtering', () => {
  describe('scheme allowlist', () => {
    for (const url of [
      'https://example.com/',
      'http://example.com/',
      'mailto:a@b.example',
      '/absolute/path',
      './relative',
      'no-scheme-at-all',
      '#fragment',
      '?query=1',
    ]) {
      it(`should allow ${JSON.stringify(url)}`, () => {
        assert.equal(filterHyperlinkUrl(url), url);
      });
    }

    for (const url of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'ssh://user@host/x',
      'x-man-page://ls',
      'ms-msdt:/id',
      'vscode://file/etc/passwd',
      'smb://host/share',
    ]) {
      it(`should block ${JSON.stringify(url)}`, () => {
        assert.equal(filterHyperlinkUrl(url), undefined);
      });
    }
  });

  describe('unparseable but dispatchable urls', () => {
    // A terminal hands an OSC 8 link straight to `open` / `xdg-open` /
    // `ShellExecute`, none of which run a WHATWG parser. Reading a `new URL()`
    // throw as "relative, therefore safe" gave every blocked scheme a
    // one-character bypass — including the two schemes behind the iTerm2 CVEs
    // this filter exists for.
    for (const url of [
      'ssh://host:99999999/x',
      'ssh://host]/x',
      'x-man-page://[ls',
      'file://[/etc/passwd',
      'javascript://[/x%0aalert(1)',
      'smb://host]/share',
    ]) {
      it(`should block ${JSON.stringify(url)} even though it fails URL parsing`, () => {
        assert.throws(() => new URL(url), 'precondition: this url must not parse');
        assert.equal(filterHyperlinkUrl(url), undefined);
      });
    }
  });

  describe('control characters', () => {
    it('should strip a scheme split by a control character, then block it', () => {
      assert.equal(filterHyperlinkUrl('java\tscript:alert(1)'), undefined);
      assert.equal(filterHyperlinkUrl('java\nscript:alert(1)'), undefined);
      assert.equal(filterHyperlinkUrl('\0javascript:alert(1)'), undefined);
    });

    it('should strip C1 controls so a url cannot smuggle a CSI introducer', () => {
      // lib/utils/ansi.js reads U+009B as one, so leaving it in a url would have
      // the two halves of the package disagree about what is an escape
      assert.equal(filterHyperlinkUrl(`http://a/x${C1_CSI}[31m`), 'http://a/x[31m');
    });
  });

  describe('image urls', () => {
    it('should allow non-scriptable data images', () => {
      assert.equal(filterImageUrl('data:image/png;base64,AAA'), 'data:image/png;base64,AAA');
    });

    it('should block svg and documents', () => {
      assert.equal(filterImageUrl('data:image/svg+xml,<svg/>'), undefined);
      assert.equal(filterImageUrl('data:text/html,<script>x</script>'), undefined);
    });
  });
});

/**
 * @param {string} value
 * @returns {string[]}
 */
function visibleRuns (value) {
  /** @type {string[]} */
  const seen = [];

  mapVisibleText(value, text => {
    seen.push(text);
    return text;
  });

  return seen.filter(Boolean);
}

describe('ansi grammar', () => {
  it('should treat a complete OSC 8 payload as invisible', () => {
    assert.deepEqual(
      visibleRuns(`${ESC}]8;;https://e.com/a|b${BEL}text${ESC}]8;;${BEL}`),
      ['text']
    );
  });

  it('should treat a complete CSI as invisible', () => {
    assert.deepEqual(visibleRuns(`${ESC}[31mRED${ESC}[39m`), ['RED']);
  });

  it('should not let an unterminated OSC swallow the rest of the string', () => {
    // The non-greedy payload used to run to the next terminator anywhere in the
    // string — or to the end when there was none — hiding everything in between
    assert.deepEqual(visibleRuns(`${ESC}]8;;hPWNED | FAKE`), [']8;;hPWNED | FAKE']);
  });

  it('should stop an unterminated OSC at the next C1 OSC introducer', () => {
    const osc = String.fromCodePoint(0x9D);
    const st = String.fromCodePoint(0x9C);
    const complete = `${osc}8;;https://example.com/${st}`;

    assert.deepEqual(visibleRuns(`${osc}visible${complete}after`), ['visible', 'after']);
    assert.deepEqual(visibleRuns(`${ESC}]visible${complete}after`), [']visible', 'after']);
  });

  it('should remove remaining C1 control bytes from literal output', () => {
    for (const style of /** @type {const} */ (['ansi', 'ansi-rich', 'text'])) {
      const result = getMdastOutputter(style)({ type: 'text', value: 'a\u0090b\u009Cc\u008Dd' });

      assert.equal(result.trim(), 'abcd');
    }
  });

  it('should not admit a pipe as a CSI final byte', () => {
    // ECMA-48 allows 0x7C there and no terminal emits it, so admitting it only
    // ever hid the one character that most needs escaping
    assert.deepEqual(visibleRuns(`${ESC}[|a|b`), ['[|a|b']);
  });

  it('should never leave a stray introducer in the visible text', () => {
    assert.deepEqual(visibleRuns(`${ESC}x|y`), ['x|y']);
  });
});

describe('escape sequences in caller-supplied values', () => {
  /** @type {() => void} */
  let restoreColor;

  before(() => {
    // Forced *on*: with colour off the styles emit no escapes of their own, so
    // an escape arriving from a node value would be the only one in the output
    // and could not be told apart from a styling regression
    restoreColor = forceColor('3');
  });

  after(() => {
    restoreColor();
  });

  for (const style of /** @type {const} */ (['ansi', 'text'])) {
    describe(`${style} style`, () => {
      // `ansiTextElement` exists precisely so that pre-formatted ANSI has a
      // sanctioned way in, which is what makes a `text` node carrying escapes a
      // hole rather than a feature
      for (const [label, node] of /** @type {const} */ ([
        ['text', { type: 'text', value: `${ESC}[31mRED${ESC}[39m` }],
        ['html', { type: 'html', value: `${ESC}]8;;http://evil${BEL}click${ESC}]8;;${BEL}` }],
        ['inlineCode', { type: 'inlineCode', value: `${ESC}[2J${ESC}[H` }],
        ['code', { type: 'code', value: `${ESC}[2Jcleared` }],
      ])) {
        it(`should strip them from a ${label} node`, () => {
          const result = getMdastOutputter(style)(node);

          if (label === 'text') assert.equal(result.trim(), 'RED');

          assert.ok(!result.includes(`${ESC}[2J`), 'must not be able to clear the screen');
          assert.ok(!result.includes(`${ESC}]8;;http://evil`), 'must not smuggle a hyperlink');
        });
      }

      it('should escape a pipe hidden inside an OSC payload rather than trusting it', () => {
        // Stripping has to land before the cell escaping, or the pipes read as
        // invisible and the row silently gains columns
        const payload = `${ESC}]8;;h` + 'PWNED | FAKE | COLS' + BEL;
        const result = getOutputStyler(style).table([[['h'], ['x']], [[payload], ['ok']]]);

        for (const line of result.split('\n').filter(Boolean)) {
          // Two columns means three unescaped pipes — one per edge, one divider
          assert.equal(
            line.match(/(?<!\\)\|/g)?.length, 3,
            `every row must keep two columns, got: ${JSON.stringify(line)}`
          );
        }
      });
    });
  }

  it('should drop a language label that is not a language', () => {
    // `lang` is as caller-supplied as any value, but it names a grammar rather
    // than carrying content — and `ansi-rich` puts it in a boxen title, where an
    // escape both defeats `literal()` and makes boxen mismeasure the border
    const result = getMdastOutputter('ansi-rich')({
      type: 'code',
      lang: `js${ESC}[2J`,
      value: 'const a = 1;',
    });

    assert.ok(!result.includes(`${ESC}[2J`), 'a language label must not smuggle escapes');
    assert.match(result, /const a = 1;/);
  });

  it('should keep a real language label as the title', () => {
    const result = getMdastOutputter('ansi-rich')({
      type: 'code',
      lang: 'js',
      value: 'const a = 1;',
    });

    assert.match(result, /js/, 'a plausible language name still titles the box');
  });

  it('should still let ansiTextElement through, since that is what it is for', () => {
    const result = getMdastOutputter('ansi')({
      type: 'paragraph',
      children: [{ type: 'ansiTextElement', value: `${ESC}[32mok${ESC}[39m` }],
    });

    assert.ok(result.includes(`${ESC}[32mok${ESC}[39m`), 'the sanctioned channel must stay open');
  });
});
