import assert from 'node:assert/strict';
import {
  after, before, describe, it,
} from 'node:test';

import { fromMarkdown } from 'mdast-util-from-markdown';

import { getOutputStyler } from '../index.js';
import { forceColor } from './force-color.js';

/** @import { AnyStyledOutput } from '../index.js' */

describe('hyperlink', () => {
  describe('markdown mode', () => {
    /** @type {AnyStyledOutput} */
    let moc;

    before(() => {
      moc = getOutputStyler('markdown');
    });

    it('should return a markdown link', () => {
      assert.equal(moc.hyperlink('text', 'https://example.com'), '[text](https://example.com)');
    });

    it('should return plain text when url is undefined', () => {
      // @ts-ignore -- testing missing url
      assert.equal(moc.hyperlink('text'), 'text');
    });

    it('should return plain text when url is empty string', () => {
      assert.equal(moc.hyperlink('text', ''), 'text');
    });

    it('should ignore fallbackToUrl option', () => {
      assert.equal(moc.hyperlink('text', 'url', { fallbackToUrl: true }), '[text](url)');
    });

    it('should ignore fallback option', () => {
      assert.equal(moc.hyperlink('text', 'url', { fallback: false }), '[text](url)');
    });
  });

  describe('ansi style', () => {
    /** @type {AnyStyledOutput} */
    let moc;

    /** @type {() => void} */
    let restoreColor;

    before(() => {
      restoreColor = forceColor('0');
      moc = getOutputStyler('ansi');
    });

    after(() => {
      restoreColor();
    });

    it('should return a string containing text or url', () => {
      const result = moc.hyperlink('text', 'https://example.com');
      assert.equal(typeof result, 'string');
      assert.ok(result.includes('text') || result.includes('https://example.com'));
    });

    it('should return plain text when url is undefined', () => {
      // @ts-ignore -- testing missing url
      assert.equal(moc.hyperlink('text'), 'text');
    });

    it('should return plain text when url is empty string', () => {
      assert.equal(moc.hyperlink('text', ''), 'text');
    });

    it('should return url when fallbackToUrl is true in non-supporting terminal', () => {
      assert.equal(moc.hyperlink('text', 'url', { fallbackToUrl: true }), 'url');
    });
  });

  describe('url filtering', () => {
    /** @type {AnyStyledOutput} */
    let moc;

    before(() => {
      moc = getOutputStyler('markdown');
    });

    it('should block javascript: urls', () => {
      assert.equal(moc.hyperlink('text', 'javascript:alert(1)'), 'text');
      assert.equal(moc.hyperlink('text', 'JaVaScRiPt:alert(1)'), 'text');
      assert.equal(moc.hyperlink('text', '  javascript:alert(1)'), 'text');
    });

    it('should block javascript: urls hidden by control characters', () => {
      assert.equal(moc.hyperlink('text', 'java\u0000script:alert(1)'), 'text');
      assert.equal(moc.hyperlink('text', 'java\tscript:alert(1)'), 'text');
      assert.equal(moc.hyperlink('text', '\u0001javascript:alert(1)'), 'text');
    });

    it('should block data: and vbscript: urls', () => {
      assert.equal(moc.hyperlink('text', 'data:text/html,foo'), 'text');
      assert.equal(moc.hyperlink('text', 'vbscript:msgbox'), 'text');
    });

    it('should strip control characters from allowed urls', () => {
      assert.equal(moc.hyperlink('text', 'https://example.com/\u0007a'), '[text](https://example.com/a)');
    });
  });

  describe('markdown escaping', () => {
    /** @type {AnyStyledOutput} */
    let moc;

    before(() => {
      moc = getOutputStyler('markdown');
    });

    it('should escape parentheses in urls', () => {
      assert.equal(
        moc.hyperlink('a', 'https://en.wikipedia.org/wiki/Foo_(bar)'),
        String.raw`[a](https://en.wikipedia.org/wiki/Foo_\(bar\))`
      );
    });

    it('should wrap urls containing spaces in angle brackets', () => {
      assert.equal(moc.hyperlink('a', 'https://example.com/a b'), '[a](<https://example.com/a b>)');
    });

    it('should escape square brackets in the link text', () => {
      assert.equal(moc.hyperlink('a]b', 'https://example.com/'), String.raw`[a\]b](https://example.com/)`);
    });

    it('should not markdown-escape the link text, so it composes', () => {
      // `text` is already-formatted output, exactly as it is for bold() and the
      // rest — escaping markdown syntax here would turn hyperlink(bold(x), url)
      // into literal asterisks. Only link *structure* characters are escaped.
      assert.equal(moc.hyperlink(moc.bold('x'), 'https://example.com/'), '[**x**](https://example.com/)');
      assert.equal(moc.hyperlink('a*b_c', 'https://example.com/'), '[a*b_c](https://example.com/)');
    });

    it('should preserve brackets inside code spans while escaping brackets outside', () => {
      const code = moc.code('a`[b]');

      assert.equal(
        moc.hyperlink(`[${code}]`, 'https://example.com/'),
        '[\\[' + code + '\\]](https://example.com/)'
      );
    });

    it('should keep a code span containing a reference-definition marker in the label', () => {
      assert.equal(
        moc.hyperlink(moc.code('a]:'), 'https://example.com/'),
        '[`a]:`](https://example.com/ "")'
      );
    });

    it('should keep backslashes, parentheses, and angle brackets inside the destination', () => {
      assert.equal(
        moc.hyperlink('label', String.raw`https://example.com/a\)b<c>`),
        String.raw`[label](https://example.com/a\\\)b\<c\>)`
      );
    });

    it('should preserve inline image markup while escaping surrounding literal brackets', () => {
      assert.equal(
        moc.hyperlink('[![logo [icon]](logo.png "Logo")]', '/home'),
        String.raw`[\[![logo [icon]](logo.png "Logo")\]](/home)`
      );
    });

    it('should preserve a trailing backslash without escaping the label delimiter', () => {
      const url = 'https://example.com/';
      const one = 'x\\';
      const two = 'x\\\\';

      assert.equal(moc.hyperlink(one, url), moc.hyperlink(two, url));
      assert.equal(moc.hyperlink(one, url), moc.fromMdast({
        type: 'link',
        url,
        children: [{ type: 'text', value: one }],
      }).trim());
    });

    it('should preserve literal entity-like text in both kinds of link destination', () => {
      for (const url of ['https://example.com/?q=&copy;', 'https://example.com/a b?q=&copy;']) {
        const [paragraph] = fromMarkdown(moc.hyperlink('text', url)).children;

        assert.ok(paragraph?.type === 'paragraph');
        const [link] = paragraph.children;

        assert.ok(link?.type === 'link');
        assert.equal(link.url, url);
      }
    });

    it('should compose the same way in every style', () => {
      for (const style of /** @type {const} */ (['markdown', 'ansi', 'text', 'html'])) {
        const styler = getOutputStyler(style);
        const result = styler.hyperlink(styler.bold('x'), 'https://example.com/');

        assert.ok(result.includes(styler.bold('x')), `${style}: ${result}`);
      }
    });
  });
});
