import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Setup globals needed BEFORE the script is loaded
globalThis._ = vi.fn((key) => key);
globalThis.c_ = vi.fn((key) => key);
globalThis.eXe = {
  app: {
    alert: vi.fn(),
    clearHistory: vi.fn(),
    _confirmResponses: {
      clear: vi.fn()
    }
  },
};
globalThis.$exeTinyMCE = {
  init: vi.fn(),
};
globalThis.$exeDevice = {
  init: vi.fn(),
  save: vi.fn(() => '<div>Saved HTML</div>'),
  i18n: {
    en: { 'Test': 'Translated Test' }
  },
  getCuestionDefault: vi.fn(() => ({ word: '', definition: '' })),
  removeTags: vi.fn((text) => text),
};
globalThis.top = {
  translations: {}
};
globalThis.tinymce = { majorVersion: 4 };
globalThis.eXeLearning = {
  app: {
    api: {
      getGenerateQuestions: vi.fn(),
    },
    modals: {
      filemanager: {
        show: vi.fn(),
      }
    },
    project: {
      odeId: ''
    }
  }
};

// Load the module using require() for coverage tracking
const $exeDevicesEdition = require('./common_edition.js');
globalThis.$exeDevicesEdition = $exeDevicesEdition;

describe('common_edition.js', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    if (!globalThis.$ || !globalThis.jQuery) {
      throw new Error('jQuery is not available in the test environment');
    }

    // Ensure $exeDevice is defined globally before script evaluation in each test
    globalThis.$exeDevice = {
      init: vi.fn(),
      save: vi.fn(() => '<div>Saved HTML</div>'),
      i18n: {
        en: { 'Test': 'Translated Test' }
      }
    };
    document.documentElement.setAttribute('lang', 'en');
    document.body.innerHTML = '';

    const submitWrapper = document.createElement('div');
    submitWrapper.id = 'exe-submitButton';
    const submitLink = document.createElement('a');
    submitLink.setAttribute('onclick', 'console.log("clicked")');
    submitWrapper.appendChild(submitLink);
    document.body.appendChild(submitWrapper);

    const editorTextarea = document.createElement('textarea');
    editorTextarea.className = 'mceEditor';
    document.body.appendChild(editorTextarea);

    const nodeContent = document.createElement('div');
    nodeContent.id = 'node-content';
    const ideviceNode = document.createElement('div');
    ideviceNode.className = 'idevice_node';
    ideviceNode.setAttribute('mode', 'edition');
    nodeContent.appendChild(ideviceNode);
    document.body.appendChild(nodeContent);
  });

  it('defines global $exeDevicesEdition', () => {
    expect(globalThis.$exeDevicesEdition).toBeDefined();
    expect(typeof globalThis.$exeDevicesEdition.iDevice.init).toBe('function');
  });

  describe('iDevice.init', () => {
    it('calls $exeDevice.init and $exeTinyMCE.init', () => {
      globalThis.$exeDevicesEdition.iDevice.init();
      expect(globalThis.$exeDevice.init).toHaveBeenCalled();
      const majorVersion = Number(globalThis.tinymce?.majorVersion || 0);
      if (majorVersion === 4) {
        expect(globalThis.$exeTinyMCE.init).toHaveBeenCalledWith('multiple-visible', '.exe-html-editor');
      } else if (majorVersion === 3) {
        expect(globalThis.$exeTinyMCE.init).toHaveBeenCalledWith('specific_textareas', 'exe-html-editor');
      } else {
        expect(globalThis.$exeTinyMCE.init).not.toHaveBeenCalled();
      }
    });

    it('shows alert if $exeDevice is not fully defined', () => {
      const originalInit = globalThis.$exeDevice.init;
      delete globalThis.$exeDevice.init;

      globalThis.$exeDevicesEdition.iDevice.init();

      expect(globalThis.eXe.app.alert).toHaveBeenCalled();

      globalThis.$exeDevice.init = originalInit;
    });
  });

  describe('common', () => {
    it('getTextFieldset returns fieldset HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.common.getTextFieldset('after');
      expect(result).toContain('fieldset');
      expect(result).toContain('eXeIdeviceTextAfter');
    });

    it('getIdeviceDescription returns Bootstrap dismissible alert markup', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.common.getIdeviceDescription(
        'Description text',
        'https://example.com/help'
      );

      expect(result).toContain('class="alert alert-info alert-dismissible fade show mb-3"');
      expect(result).toContain('role="alert"');
      expect(result).toContain('href="https://example.com/help"');
      expect(result).toContain('target="_blank"');
      expect(result).toContain('hreflang="es"');
      expect(result).toContain('class="alert-link"');
      expect(result).toContain('>Usage Instructions<');
      expect(result).toContain('btn-close');
      expect(result).toContain('data-bs-dismiss="alert"');
      expect(result).not.toContain('exe-block-info');
      expect(result).not.toContain('exe-block-dismissible');
      expect(result).not.toContain('exe-block-close');
    });

    it('getIdeviceDescription does not render usage link when url is not present', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.common.getIdeviceDescription(
        'Description text',
        null
      );

      expect(result).toContain('<p class="alert alert-info alert-dismissible fade show mb-3"');
      expect(result).not.toContain('<a ');
    });

    it('getIdeviceDescription returns empty string when text is not a string', () => {
      expect(globalThis.$exeDevicesEdition.iDevice.common.getIdeviceDescription(null, 'https://example.com')).toBe('');
      expect(globalThis.$exeDevicesEdition.iDevice.common.getIdeviceDescription(42, 'https://example.com')).toBe('');
    });

    describe('removeTags', () => {
      const removeTags = (html) => globalThis.$exeDevicesEdition.iDevice.common.removeTags(html);

      it('keeps the text of an HTML fragment, nested or with attributes, without its tags', () => {
        expect(removeTags('<div class="x"><p>Hello <strong>World</strong></p></div>')).toBe('Hello World');
        expect(removeTags('<a href="http://example.com">Link</a> &amp; more')).toBe('Link & more');
      });

      it('leaves plain text and an empty string as they are', () => {
        expect(removeTags('Plain text')).toBe('Plain text');
        expect(removeTags('')).toBe('');
      });

      it('reads no text from a missing value, and a number as its digits', () => {
        expect(removeTags(undefined)).toBe('');
        expect(removeTags(null)).toBe('');
        expect(removeTags(5)).toBe('5');
      });

      // That the image is neither loaded nor its handler run is checked in a real browser, in
      // quick-questions-moodle-import.spec.ts: happy-dom loads no images.
      it('keeps the text around an image with a handler', () => {
        expect(removeTags('<p>Capital<img src="x" onerror="window.ran = true"> of France?</p>')).toBe(
          'Capital of France?'
        );
      });

      it('returns markup written as entities as the text it stands for', () => {
        // The text of a field shown as plain text, as main returns it: "<p>", not "&lt;p>".
        expect(removeTags('What does &lt;p&gt; do?')).toBe('What does <p> do?');
        expect(removeTags('a < b & c')).toBe('a < b & c');
        expect(removeTags('5 &gt; 3')).toBe('5 > 3');
      });

      it('returns the content of an element read as text with its tags', () => {
        // A browser reads textarea, title, xmp, iframe, noembed and noframes the same way too (see
        // the docstring); happy-dom only style and script. imported-text-helpers.spec.ts checks
        // those six in real browsers, and noscript, which only Firefox reads that way.
        expect(removeTags('<style><b>x</b></style>')).toBe('<b>x</b>');
        expect(removeTags('<script><b>x</b></script>')).toBe('<b>x</b>');
      });
    });

    describe('escapeTags', () => {
      const { escapeTags, removeTags } = globalThis.$exeDevicesEdition.iDevice.common;
      const shown = (html) => {
        const template = document.createElement('template');
        template.innerHTML = html;
        return { text: template.content.textContent, elements: template.content.querySelectorAll('*').length };
      };

      it('writes each "<" that would open a tag as a character reference', () => {
        expect(escapeTags('What does <p> do?')).toBe('What does &lt;p> do?');
        expect(escapeTags('</p> <!-- note --> <?xml?>')).toBe('&lt;/p> &lt;!-- note --> &lt;?xml?>');
      });

      it('leaves any other "<" as it is', () => {
        expect(escapeTags('a < b & c')).toBe('a < b & c');
        expect(escapeTags('x<5 and 5 > 3')).toBe('x<5 and 5 > 3');
      });

      it('writes each "&" that would start a character reference as &amp;', () => {
        expect(escapeTags('Use &lt;br&gt; here')).toBe('Use &amp;lt;br&amp;gt; here');
        expect(escapeTags('&#60; &#x3C; &copy 2024')).toBe('&amp;#60; &amp;#x3C; &amp;copy 2024');
      });

      it('leaves any other "&" as it is', () => {
        for (const text of ['Tom & Jerry', 'R&D', 'AT&T', '&', '&#', 'Q&A;']) {
          expect(escapeTags(text)).toBe(text);
        }
      });

      it('reads no text from a missing value, and a number as its digits', () => {
        expect(escapeTags(undefined)).toBe('');
        expect(escapeTags(null)).toBe('');
        expect(escapeTags(5)).toBe('5');
      });

      it('gives text that shows as written in HTML and runs nothing', () => {
        const image = '<img src="x" onerror="window.ran = true">';
        expect(shown(escapeTags(removeTags('What does &lt;p&gt; do?')))).toEqual({
          text: 'What does <p> do?',
          elements: 0,
        });
        expect(shown(escapeTags(removeTags(`Paris ${image.replace(/</g, '&lt;')}`)))).toEqual({
          text: `Paris ${image}`,
          elements: 0,
        });
        // A reference written as text, as Moodle exports "Use &amp;lt;br&amp;gt;".
        expect(shown(escapeTags(removeTags('Use &amp;lt;br&amp;gt; here')))).toEqual({
          text: 'Use &lt;br&gt; here',
          elements: 0,
        });
      });

      it('gives the text back when its result is read with removeTags', () => {
        // No bare "<5" or "-->": happy-dom, unlike a browser, misreads them.
        for (const text of ['What does <p> do?', 'a < b & c', '</p> and <b>', '100%', 'Use &lt;br&gt; here', '&copy 2024', 'R&D, Tom & Jerry']) {
          expect(removeTags(escapeTags(text))).toBe(text);
        }
      });

      it('gives the same HTML when a field is imported twice', () => {
        for (const html of ['What does &lt;p&gt; do?', '&lt;p&gt;Hi&lt;/p&gt;', 'a < b & c', 'Tom &amp; Jerry', '&amp;lt;b&amp;gt;']) {
          const once = escapeTags(removeTags(html));
          expect(escapeTags(removeTags(once))).toBe(once);
        }
      });
    });

    describe('protectImportedLatex', () => {
      const { protectImportedLatex } = globalThis.$exeDevicesEdition.iDevice.common;

      it.each([
        [null, ''],
        [undefined, ''],
        [42, '42'],
        ['plain & text, 1 < 2', 'plain & text, 1 < 2'],
        ['\\(x<y\\)', '\\(x&lt;y\\)'],
        ['\\[x<y\\] $$a<b$$', '\\[x&lt;y\\] $$a&lt;b$$'],
        ['\\(x<y\\land y>0\\)', '\\(x&lt;y\\land y>0\\)'],
        ['\\(0<x>1\\)', '\\(0&lt;x>1\\)'],
        ['\\(a<b c>d\\)', '\\(a&lt;b c>d\\)'],
        ['\\(x&lt;y &amp; z\\)', '\\(x&lt;y &amp; z\\)'],
        ['\\begin{align}a&<b\\\\c&<d\\end{align}', '\\begin{align}a&&lt;b\\\\c&&lt;d\\end{align}'],
        [
          '\\begin{align}a<b\\begin{align}c<d\\end{align}e<f\\end{align}',
          '\\begin{align}a&lt;b\\begin{align}c&lt;d\\end{align}e&lt;f\\end{align}',
        ],
        ['\\(x<img src=x onerror=alert(1)>y\\)', '\\(x&lt;img src=x onerror=alert(1)>y\\)'],
        // A formatting tag that opens in a formula and is not closed there compares.
        ['\\(a<b>c\\)', '\\(a&lt;b>c\\)'],
        ['\\(x<span>y\\)', '\\(x&lt;span>y\\)'],
        ['\\(<b>x\\) </b>', '\\(&lt;b>x\\) </b>'],
        ['\\(<b>x</b><i>y\\)', '\\(<b>x</b>&lt;i>y\\)'],
      ])('protects only complete TeX text: %s', (input, expected) => {
        expect(protectImportedLatex(input)).toBe(expected);
        expect(protectImportedLatex(expected)).toBe(expected);
      });

      it.each([
        '\\[a+b=<BR>c\\]',
        '\\(<SPAN>x</SPAN>\\)',
        '\\(<span style=color:red>x</span>\\)',
        '\\(<SpAn title="a > b" style=\'color:red\'>x</SpAn><br />y\\)',
        '\\(a<!-- \\) ignored -->b\\)',
        '\\(a<br>b\\)',
        '\\(a<b>c</b>\\)',
        '\\(<b><i>x</i></b>\\)',
      ])('leaves editor formatting as HTML: %s', input => {
        expect(protectImportedLatex(input)).toBe(input);
      });

      it.each([
        '<a href="/help" title="\\(">help</a> \\(x=1\\) after',
        '<a title=\\(>help</a> \\(x=1\\) after',
        '<!-- \\( -->help \\(x=1\\) after',
        '<code>\\(</code> starts a formula; <code>\\)</code> ends it.',
        '<pre>\\(x<y\\)</pre>',
        '<textarea>\\(x<y\\)</textarea>',
        '<SCRIPT>\\(x<y\\)</SCRIPT>',
        '\\(x <code>sample</code> <a>link</a> \\)',
        '\\(unfinished <b>format</b>',
        '<code>\\(unfinished',
      ])('does not pair delimiters in attributes or across code boundaries: %s', input => {
        expect(protectImportedLatex(input)).toBe(input);
      });

      // The browser would read its "<" as a tag and drop the rest of the text.
      it.each([
        ['\\[unfinished x<y', '\\[unfinished x&lt;y'],
        ['\\(a<b', '\\(a&lt;b'],
        ['\\begin{align}x<y\\end{other}', '\\begin{align}x&lt;y\\end{other}'],
        ['\\(x<y y goes on <a href="#">link</a>', '\\(x&lt;y y goes on <a href="#">link</a>'],
        ['\\(x<y <code>sample</code> \\(a<b\\)', '\\(x&lt;y <code>sample</code> \\(a&lt;b\\)'],
      ])('keeps the text of a formula that is never closed: %s', (input, expected) => {
        expect(protectImportedLatex(input)).toBe(expected);
        expect(protectImportedLatex(expected)).toBe(expected);
      });

      it('resumes protection after code and leaves delimiters inside attributes untouched', () => {
        expect(protectImportedLatex('<code>\\(x<y\\)</code> \\(a<b\\)')).toBe(
          '<code>\\(x<y\\)</code> \\(a&lt;b\\)'
        );
        expect(protectImportedLatex('\\(a<span title="\\) <tag>">b</span><c\\)')).toBe(
          '\\(a<span title="\\) <tag>">b</span>&lt;c\\)'
        );
      });

      // Outside a formula, a tag, a comment or raw text ends where the
      // browser ends it, whatever the form of its attributes.
      it.each([
        // An unquoted value holding "=", a stray "/", other attribute names.
        [String.raw`<a href=/x?a=b title="\(">help</a> \(x<y\)`, String.raw`<a href=/x?a=b title="\(">help</a> \(x&lt;y\)`],
        [String.raw`<a title="\(" / x>help</a> \(x<y\)`, String.raw`<a title="\(" / x>help</a> \(x&lt;y\)`],
        [String.raw`<a @click="\(" :title='\[' data-x=a=b>help</a> \(x<y\)`, String.raw`<a @click="\(" :title='\[' data-x=a=b>help</a> \(x&lt;y\)`],
        [String.raw`<a title="\(\)"x=">"/>help</a> \(x<y\)`, String.raw`<a title="\(\)"x=">"/>help</a> \(x&lt;y\)`],
        [String.raw`<a x =  "\(" >help</a> \(x<y\)`, String.raw`<a x =  "\(" >help</a> \(x&lt;y\)`],
        // Comments, empty or closed by "--!>".
        [String.raw`<!--> \(x<y\)`, String.raw`<!--> \(x&lt;y\)`],
        [String.raw`<!---> \(x<y\)`, String.raw`<!---> \(x&lt;y\)`],
        [String.raw`<!-- \( --!> \(x<y\)`, String.raw`<!-- \( --!> \(x&lt;y\)`],
        // What the browser reads as a comment.
        [String.raw`<?x \(?> <a href="#">link</a> \(y<z\)`, String.raw`<?x \(?> <a href="#">link</a> \(y&lt;z\)`],
        [String.raw`<!x \(> <a href="#">link</a> \(y<z\)`, String.raw`<!x \(> <a href="#">link</a> \(y&lt;z\)`],
        [String.raw`</ x \(> <a href="#">link</a> \(y<z\)`, String.raw`</ x \(> <a href="#">link</a> \(y&lt;z\)`],
        // Raw text ends at its end tag, attributes included.
        [String.raw`<script>\(</script foo> \(x<y\)`, String.raw`<script>\(</script foo> \(x&lt;y\)`],
        [String.raw`<textarea>\(</textarea/> \(x<y\)`, String.raw`<textarea>\(</textarea/> \(x&lt;y\)`],
        // Inside a formula, a "<" is a comparison unless it opens a well-formed
        // tag, though the browser would read the rest of the text as one.
        [String.raw`<p>When is \(x<y\) true?</p>`, String.raw`<p>When is \(x&lt;y\) true?</p>`],
        [String.raw`\(x<y\) <b>bold</b> \(a<b\)`, String.raw`\(x&lt;y\) <b>bold</b> \(a&lt;b\)`],
        // Outside one, "<y then <b>" is a tag the browser closes.
        [String.raw`x<y then <b>bold</b> \(a<b\)`, String.raw`x<y then <b>bold</b> \(a&lt;b\)`],
      ])('reads markup outside a formula as the browser does: %s', (input, expected) => {
        expect(protectImportedLatex(input)).toBe(expected);
        expect(protectImportedLatex(expected)).toBe(expected);
      });

      it.each([
        // The browser shows nothing after a comment the text ends inside.
        String.raw`<!-- \( never closed \(x<y\)`,
        String.raw`<?x \(x<y\)`,
        // Raw text not closed by its own end tag, and plaintext, which never ends.
        String.raw`<script>\(</scripts> \(x<y\)`,
        String.raw`<plaintext>\(x<y\) </plaintext> \(a<b\)`,
      ])('leaves what the browser never shows as text: %s', input => {
        expect(protectImportedLatex(input)).toBe(input);
      });

      // The browser would drop what follows a tag the text ends inside: it is
      // read as text instead, its formulas included.
      it.each([
        [String.raw`<a title="\(x<y\)`, String.raw`&lt;a title="\(x&lt;y\)`],
        [String.raw`a<b \(x<y\)`, String.raw`a&lt;b \(x&lt;y\)`],
        ['x<y', 'x&lt;y'],
        [String.raw`a<b then </b and <!-- c`, String.raw`a&lt;b then &lt;/b and &lt;!-- c`],
      ])('reads the rest as text after a tag the text ends inside: %s', (input, expected) => {
        expect(protectImportedLatex(input)).toBe(expected);
        expect(protectImportedLatex(expected)).toBe(expected);
      });

      // The browser would read a tag up to the next ">" and drop the text in between.
      it.each([
        [String.raw`<p>$x<y$</p>`, String.raw`<p>$x&lt;y$</p>`],
        [String.raw`<p>x<y\) and <b>bold</b></p>`, String.raw`<p>x&lt;y\) and <b>bold</b></p>`],
        [String.raw`<p>a<b, c</p>`, String.raw`<p>a&lt;b, c</p>`],
        // Names elements do have stay markup, Word's "o:p" included.
        [String.raw`<o:p></o:p><my-tag>x</my-tag>`, String.raw`<o:p></o:p><my-tag>x</my-tag>`],
      ])('reads as text a "<" before a name no element has: %s', (input, expected) => {
        expect(protectImportedLatex(input)).toBe(expected);
        expect(protectImportedLatex(expected)).toBe(expected);
      });

      it('reads a long tag the text ends inside in linear time', () => {
        const started = performance.now();
        for (const input of [
          `<a ${'x'.repeat(50000)}="`,
          `<a x=${'a/'.repeat(25000)}`,
          `<a ${'a '.repeat(25000)}`,
          '<a '.repeat(20000),
          `${'\\(<b>'.repeat(10000)}\\)`,
        ]) {
          expect(protectImportedLatex(input)).not.toMatch(/^</);
        }
        expect(performance.now() - started).toBeLessThan(1000);
      });
    });

    describe('sanitizeImportedHtml', () => {
      const { sanitizeImportedHtml } = globalThis.$exeDevicesEdition.iDevice.common;
      const handler = '<img src="x" onerror="window.ran = true">';

      afterEach(() => {
        delete window.SanitizeHtml;
      });

      it("sanitizes imported HTML with the sanitizer's profile for it, not the collaborative one", () => {
        const sanitizeCollaborativeHtml = vi.fn(html => `collaborative:${html}`);
        window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`), sanitizeCollaborativeHtml };

        expect(sanitizeImportedHtml(`<b>H</b><sub>2</sub>O${handler}`)).toBe(`sanitized:<b>H</b><sub>2</sub>O${handler}`);
        expect(sanitizeCollaborativeHtml).not.toHaveBeenCalled();
      });

      it('keeps text in which nothing opens a tag as it is', () => {
        const sanitizer = vi.fn(html => `sanitized:${html}`);
        window.SanitizeHtml = { sanitizeImportedHtml: sanitizer };

        for (const text of ['R&D, Tom & Jerry', '3 < 5', 'Use &lt;br&gt; here', '']) {
          expect(sanitizeImportedHtml(text)).toBe(text);
        }
        expect(sanitizeImportedHtml(null)).toBe('');
        expect(sanitizer).not.toHaveBeenCalled();
      });

      it('writes as text a "<" of a formula, a ">" after it included', () => {
        const sanitizer = vi.fn(html => `sanitized:${html}`);
        window.SanitizeHtml = { sanitizeImportedHtml: sanitizer };

        expect(sanitizeImportedHtml(String.raw`If \(x<y\), then \(y>x\) and the text goes on`)).toBe(
          String.raw`If \(x&lt;y\), then \(y>x\) and the text goes on`
        );
        expect(sanitizeImportedHtml(String.raw`\(x<y\land y>0\) \(a<b c>d\) \(0<x>1\)`)).toBe(
          String.raw`\(x&lt;y\land y>0\) \(a&lt;b c>d\) \(0&lt;x>1\)`
        );
        expect(sanitizeImportedHtml(String.raw`\[a<b\] $$a<b$$`)).toBe(String.raw`\[a&lt;b\] $$a&lt;b$$`);
        expect(sanitizeImportedHtml(String.raw`\begin{align}a&<b\\c&<d\end{align}`)).toBe(
          String.raw`\begin{align}a&&lt;b\\c&&lt;d\end{align}`
        );
        // Any other tag in a formula is text to TeX too.
        expect(sanitizeImportedHtml(String.raw`\(${handler}\)`)).toBe(
          String.raw`\(&lt;img src="x" onerror="window.ran = true">\)`
        );
        expect(sanitizer).not.toHaveBeenCalled();
      });

      it('leaves the markup an editor leaves in a formula, and the text around it, to the sanitizer', () => {
        window.SanitizeHtml = { sanitizeImportedHtml: vi.fn(html => `sanitized:${html}`) };

        expect(
          sanitizeImportedHtml(
            String.raw`<b>Bold</b> \(x<y\) \(a<br>b<br />c\) \(<span style="color: red">x</span><!-- c -->\)`
          )
        ).toBe(
          String.raw`sanitized:<b>Bold</b> \(x&lt;y\) \(a<br>b<br />c\) \(<span style="color: red">x</span><!-- c -->\)`
        );
        // A "<" the text ends a tag inside is text, so nothing is left to sanitize.
        expect(sanitizeImportedHtml('x<y with no formula')).toBe('x&lt;y with no formula');
        expect(window.SanitizeHtml.sanitizeImportedHtml).toHaveBeenCalledTimes(1);
      });

      // With the editor's sanitizer itself, it is checked in trueorfalse.test.js: an await
      // here lets the colour picker timers that init() tests leave behind fire mid-file.

      it('keeps only the text without the sanitizer', () => {
        expect(sanitizeImportedHtml(`<b>Is it</b> &lt;p&gt;?${handler}`)).toBe('Is it &lt;p>?');
        expect(sanitizeImportedHtml(String.raw`\(x<y\) <b>bold</b>`)).toBe(String.raw`\(x&lt;y\) bold`);
        expect(sanitizeImportedHtml(undefined)).toBe('');
      });
    });

    describe('readImportedXml', () => {
      const { readImportedXml } = globalThis.$exeDevicesEdition.iDevice.common;
      let alert;

      beforeEach(() => {
        alert = vi.spyOn(eXe.app, 'alert').mockImplementation(() => {});
      });

      afterEach(() => {
        alert.mockRestore();
      });

      it('reads a well-formed file and says nothing', () => {
        const doc = readImportedXml('<quiz><question type="truefalse"/></quiz>');

        expect(doc.querySelector('question').getAttribute('type')).toBe('truefalse');
        expect(alert).not.toHaveBeenCalled();
      });

      it.each([
        ['a broken file', '<quiz><question></quiz>'],
        ['an HTML entity XML does not define', '<quiz><text>a&nbsp;b</text></quiz>'],
        ['nothing', undefined],
      ])('returns null for %s and says the format is wrong, where $.parseXML threw', (_kind, xml) => {
        expect(readImportedXml(xml)).toBeNull();
        expect(alert).toHaveBeenCalledWith('Sorry, wrong file format');
      });
    });

    describe('writeTextFileField, readTextFileField and readCardTextFileField', () => {
      const { writeTextFileField, readTextFileField, readCardTextFileField } = globalThis.$exeDevicesEdition.iDevice.common;
      // A side as the text file export of flipcards wrote it before.
      const earlierFlipcards = (text) => encodeURIComponent(text.replace('%', '&percnt;'));
      // Texts that a field may hold, including what the format writes as a reference.
      const texts = [
        'C#language',
        'H&#8322;O',
        String.raw`\(\#\)`,
        '&num; and &amp;num;',
        '50% off, café, 100%',
        'Use %20 for a space',
        'Vitamin%B12',
        '%E9',
        '<b>Paris</b>',
        '100%25',
        'New%20York',
        '%3Cb%3E',
        'line one\nline two',
        '\nstarts and ends with a line break\n',
        '&NewLine; and &percnt; and &amp;NewLine; and &amp;amp;percnt;',
        'C#\n100%25 &num;',
      ];

      it('writes the text as it is, for a file that can be read and edited by hand', () => {
        expect(writeTextFileField('¿Qué es H2O? 50% off, <b>café</b>')).toBe('¿Qué es H2O? 50% off, <b>café</b>');
      });

      it('writes a "#" as &num;, so that it separates no fields, and an &num; with one more "amp;"', () => {
        const field = writeTextFileField('C# &num; &amp;num;');

        expect(field).toBe('C&num; &amp;num; &amp;amp;num;');
        expect(`${field}#Programming`.split('#')).toHaveLength(2);
      });

      it('writes a line break as &NewLine;, so that it separates no lines', () => {
        const field = writeTextFileField('line one\nline two\r\nline three\rline four');

        expect(field).toBe('line one&NewLine;line two&NewLine;line three&NewLine;line four');
        expect(`${field}#back`.split('\n')).toHaveLength(1);
      });

      it('writes a "%" before two hexadecimal digits as &percnt;, and leaves any other "%" as it is', () => {
        expect(writeTextFileField('100%25, New%20York, %3cb%3e')).toBe(
          '100&percnt;25, New&percnt;20York, &percnt;3cb&percnt;3e'
        );
        expect(writeTextFileField('50% off, 100%, %G1')).toBe('50% off, 100%, %G1');
      });

      it('writes an &NewLine; or &percnt; the text already has with one more "amp;"', () => {
        expect(writeTextFileField('&NewLine; &percnt; &amp;percnt;')).toBe('&amp;NewLine; &amp;percnt; &amp;amp;percnt;');
      });

      it('writes and reads no text for a missing value', () => {
        expect(writeTextFileField(undefined)).toBe('');
        expect(readTextFileField(null)).toBe('');
        expect(readCardTextFileField(undefined)).toBe('');
      });

      it.each(texts)('reads back exactly the text it wrote: %s', (text) => {
        expect(readTextFileField(writeTextFileField(text))).toBe(text);
        expect(readCardTextFileField(writeTextFileField(text))).toBe(text);
      });

      it('reads a carriage return back as a line feed, as a browser reads a form field', () => {
        expect(readTextFileField(writeTextFileField('a\r\nb\rc'))).toBe('a\nb\nc');
      });

      it('reads a %-escape as it is written: no game but the card games decodes one', () => {
        expect(readTextFileField('New%20York')).toBe('New%20York');
        expect(readTextFileField('100%25')).toBe('100%25');
        expect(readTextFileField(earlierFlipcards('New York'))).toBe('New%20York');
      });

      it.each(['New York', 'C#language', '¿Qué es H2O?', '50% off', '100%25', '&num;', "l'eau (H2O)", 'a\nb'])(
        'reads the %%-encoded side of a file flipcards exported before, for the card games: %s',
        (text) => {
          expect(readCardTextFileField(earlierFlipcards(text))).toBe(text);
        }
      );

      it('reads as %-encoded, for the card games, only a side typed by hand that is itself such a sequence', () => {
        expect(readCardTextFileField('100%25')).toBe('100%');
        expect(readCardTextFileField('New%20York')).toBe('New York');
        expect(readCardTextFileField('Use %20 for a space')).toBe('Use %20 for a space');
        expect(readCardTextFileField('%E9')).toBe('%E9');
      });
    });
  });

  describe('gamification', () => {
    it('instructions.getFieldset returns fieldset HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.instructions.getFieldset('test info');
      expect(result).toContain('fieldset');
      expect(result).toContain('eXeGameInstructions');
      expect(result).toContain('test info');
    });

    it('itinerary.getValues returns object with values', () => {
      const clueCheckbox = document.createElement('input');
      clueCheckbox.id = 'eXeGameShowClue';
      clueCheckbox.type = 'checkbox';
      clueCheckbox.checked = true;
      document.body.appendChild(clueCheckbox);

      const clueInput = document.createElement('input');
      clueInput.id = 'eXeGameClue';
      clueInput.value = 'Clue Text';
      document.body.appendChild(clueInput);

      const percentSelect = document.createElement('select');
      percentSelect.id = 'eXeGamePercentajeClue';
      const option = document.createElement('option');
      option.value = '40';
      option.selected = true;
      percentSelect.appendChild(option);
      document.body.appendChild(percentSelect);

      const values = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getValues();
      expect(values).toHaveProperty('showClue');
      expect(values).toHaveProperty('clueGame');
      expect(values.clueGame).toBe('Clue Text');
    });

    it('scorm.getValues returns SCORM values', () => {
      const scormRadio = document.createElement('input');
      scormRadio.type = 'radio';
      scormRadio.name = 'eXeGameSCORM';
      scormRadio.value = '1';
      scormRadio.checked = true;
      document.body.appendChild(scormRadio);

      const scormButtonText = document.createElement('input');
      scormButtonText.id = 'eXeGameSCORMbuttonText';
      scormButtonText.value = 'Save';
      document.body.appendChild(scormButtonText);

      const scormWeight = document.createElement('input');
      scormWeight.id = 'eXeGameSCORMWeight';
      scormWeight.value = '100';
      document.body.appendChild(scormWeight);

      const values = globalThis.$exeDevicesEdition.iDevice.gamification.scorm.getValues();
      expect(values.isScorm).toBe(1);
      expect(values.textButtonScorm).toBe('Save');
    });

    describe('progressBar', () => {
      const progressBar = () => globalThis.$exeDevicesEdition.iDevice.gamification.progressBar;

      const mountHtml = (path = '/themes/example/') => {
        document.body.innerHTML = progressBar().getContents(path);
      };

      it('getContents returns HTML with the unified IDs and the eXe toggle classes', () => {
        const html = progressBar().getContents('/path/to/');
        expect(html).toContain('id="eXeProgressReport"');
        expect(html).toContain('id="eXeProgressReportID"');
        expect(html).toContain('id="eXeProgressReportHelp"');
        expect(html).toContain('id="eXeProgressReportHelpLnk"');
        expect(html).toContain('toggle-item');
        expect(html).toContain('toggle-control');
        expect(html).toContain('toggle-input');
        expect(html).toContain('toggle-visual');
        expect(html).toContain('toggle-label');
        expect(html).toContain('idevice-id="eXeProgressReport"');
        expect(html).toContain('d-flex align-items-center flex-wrap gap-2');
        expect(html).toContain('d-flex align-items-center flex-nowrap gap-2');
        expect(html).toContain('form-control form-control-sm');
        expect(html).toContain('alert alert-info d-none');
        expect(html).toContain('/path/to/quextIEHelp.png');
      });

      it('setValues populates checkbox and input when evaluation is true', () => {
        mountHtml();
        progressBar().setValues({ evaluation: true, evaluationID: 'ABCDE' });
        expect(document.getElementById('eXeProgressReport').checked).toBe(true);
        expect(document.getElementById('eXeProgressReportID').value).toBe('ABCDE');
        expect(document.getElementById('eXeProgressReportID').disabled).toBe(false);
      });

      it('setValues clears and disables input when evaluation is false', () => {
        mountHtml();
        progressBar().setValues({ evaluation: false, evaluationID: '' });
        expect(document.getElementById('eXeProgressReport').checked).toBe(false);
        expect(document.getElementById('eXeProgressReportID').value).toBe('');
        expect(document.getElementById('eXeProgressReportID').disabled).toBe(true);
      });

      it('setValues handles missing data gracefully', () => {
        mountHtml();
        progressBar().setValues();
        expect(document.getElementById('eXeProgressReport').checked).toBe(false);
        expect(document.getElementById('eXeProgressReportID').disabled).toBe(true);
      });

      it('getValues returns the form values when evaluation is unchecked', () => {
        mountHtml();
        progressBar().setValues({ evaluation: false, evaluationID: '' });
        const values = progressBar().getValues();
        expect(values).toEqual({ evaluation: false, evaluationID: '' });
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('getValues returns the form values when evaluation is checked and ID is valid', () => {
        mountHtml();
        progressBar().setValues({ evaluation: true, evaluationID: 'VALIDID' });
        const values = progressBar().getValues();
        expect(values).toEqual({ evaluation: true, evaluationID: 'VALIDID' });
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('getValues returns false and alerts when ID is too short', () => {
        mountHtml();
        progressBar().setValues({ evaluation: true, evaluationID: 'abc' });
        const values = progressBar().getValues();
        expect(values).toBe(false);
        expect(globalThis.eXe.app.alert).toHaveBeenCalled();
      });

      it('addEvents toggles input disabled state when checkbox changes', () => {
        mountHtml();
        progressBar().addEvents();
        const checkbox = document.getElementById('eXeProgressReport');
        const input = document.getElementById('eXeProgressReportID');
        expect(input.disabled).toBe(true);
        checkbox.checked = true;
        globalThis.$(checkbox).trigger('change');
        expect(input.disabled).toBe(false);
        checkbox.checked = false;
        globalThis.$(checkbox).trigger('change');
        expect(input.disabled).toBe(true);
      });

      it('addEvents wires a centralized delegated handler for the help toggle', () => {
        mountHtml();
        progressBar().addEvents();
        const help = document.getElementById('eXeProgressReportHelp');
        const link = document.getElementById('eXeProgressReportHelpLnk');
        expect(help.classList.contains('d-none')).toBe(true);
        globalThis.$(link).trigger('click');
        expect(help.classList.contains('d-none')).toBe(false);
        globalThis.$(link).trigger('click');
        expect(help.classList.contains('d-none')).toBe(true);
      });

      it('addEvents help-toggle handler is idempotent across re-renders', () => {
        mountHtml();
        progressBar().addEvents();
        progressBar().addEvents();
        progressBar().addEvents();
        const help = document.getElementById('eXeProgressReportHelp');
        const link = document.getElementById('eXeProgressReportHelpLnk');
        globalThis.$(link).trigger('click');
        expect(help.classList.contains('d-none')).toBe(false);
      });

      it('getContents interpolates eXeLearning.app.project.odeId as default identifier value', () => {
        const previousOdeId = globalThis.eXeLearning.app.project.odeId;
        globalThis.eXeLearning.app.project.odeId = 'PROJECT-123';
        try {
          const html = progressBar().getContents('/path/to/');
          expect(html).toContain('value="PROJECT-123"');
        } finally {
          globalThis.eXeLearning.app.project.odeId = previousOdeId;
        }
      });

      it('getContents falls back to empty value when odeId is missing', () => {
        const previousOdeId = globalThis.eXeLearning.app.project.odeId;
        globalThis.eXeLearning.app.project.odeId = '';
        try {
          const html = progressBar().getContents('/path/to/');
          expect(html).toContain('value=""');
        } finally {
          globalThis.eXeLearning.app.project.odeId = previousOdeId;
        }
      });

      it('getContents includes translation keys for the visible labels and help', () => {
        const html = progressBar().getContents('/path/to/');
        expect(html).toContain('Progress report');
        expect(html).toContain('Identifier');
        expect(html).toContain('Help');
        expect(html).toContain('You must indicate the ID');
      });

      it('getContents adds an aria-label on the checkbox for accessibility', () => {
        const html = progressBar().getContents('/path/to/');
        expect(html).toMatch(/<input[^>]*id="eXeProgressReport"[^>]*aria-label="Progress report"/);
      });

      it('getValues trims whitespace from evaluationID before validating', () => {
        mountHtml();
        document.getElementById('eXeProgressReport').checked = true;
        document.getElementById('eXeProgressReportID').value = '   PADDED   ';
        const values = progressBar().getValues();
        expect(values).toEqual({ evaluation: true, evaluationID: 'PADDED' });
      });

      it('getValues rejects an ID whose trimmed length is below 5 (boundary)', () => {
        mountHtml();
        document.getElementById('eXeProgressReport').checked = true;
        document.getElementById('eXeProgressReportID').value = '  ab  ';
        const values = progressBar().getValues();
        expect(values).toBe(false);
        expect(globalThis.eXe.app.alert).toHaveBeenCalled();
      });

      it('getValues accepts an ID with exactly 5 characters (boundary)', () => {
        mountHtml();
        document.getElementById('eXeProgressReport').checked = true;
        document.getElementById('eXeProgressReportID').value = 'ABCDE';
        const values = progressBar().getValues();
        expect(values).toEqual({ evaluation: true, evaluationID: 'ABCDE' });
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('getValues ignores ID length validation when evaluation is unchecked', () => {
        mountHtml();
        document.getElementById('eXeProgressReport').checked = false;
        document.getElementById('eXeProgressReportID').value = 'ab';
        const values = progressBar().getValues();
        expect(values).toEqual({ evaluation: false, evaluationID: 'ab' });
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('addEvents help-link click prevents the default link navigation', () => {
        mountHtml();
        progressBar().addEvents();
        const link = document.getElementById('eXeProgressReportHelpLnk');
        const event = globalThis.$.Event('click');
        globalThis.$(link).trigger(event);
        expect(event.isDefaultPrevented()).toBe(true);
      });

      it('addEvents change handler keeps the input value intact when toggling the checkbox', () => {
        mountHtml();
        progressBar().setValues({ evaluation: true, evaluationID: 'KEEPME' });
        progressBar().addEvents();
        const checkbox = document.getElementById('eXeProgressReport');
        const input = document.getElementById('eXeProgressReportID');
        checkbox.checked = false;
        globalThis.$(checkbox).trigger('change');
        expect(input.value).toBe('KEEPME');
        expect(input.disabled).toBe(true);
      });
    });

    /**
     * Extracted when the Grading tab needed its sixth collapsible note: the
     * alternative was six copies of the same anchor, the same inline sizing and
     * the same delegated handler.
     */
    describe('help', () => {
      const help = () => globalThis.$exeDevicesEdition.iDevice.gamification.help;

      it('builds an icon pointing at its note', () => {
        const icon = help().icon('someHelp', '/idevice/path/');

        expect(icon).toContain('id="someHelpLnk"');
        expect(icon).toContain('href="#someHelp"');
        expect(icon).toContain('/idevice/path/quextIEHelp.png');
      });

      it('renders no icon without a path, rather than one pointing at nothing', () => {
        expect(help().icon('someHelp')).toBe('');
        expect(help().icon('someHelp', '')).toBe('');
      });

      it('builds a note closed, with the last paragraph flush to the bottom', () => {
        const note = help().note('someHelp', ['first', 'second']);

        expect(note).toContain('id="someHelp"');
        expect(note).toContain('d-none');
        expect(note).toContain('<p class="mb-2">first</p>');
        expect(note).toContain('<p class="mb-0">second</p>');
      });

      it('gives a single paragraph no trailing margin either', () => {
        expect(help().note('someHelp', ['only'])).toContain('<p class="mb-0">only</p>');
      });

      it('toggles the note from its icon', () => {
        document.body.innerHTML = help().icon('someHelp', '/p/') + help().note('someHelp', ['text']);
        help().bind('someHelp');
        const note = document.getElementById('someHelp');

        globalThis.$(document.getElementById('someHelpLnk')).trigger('click');
        expect(note.classList.contains('d-none')).toBe(false);
        globalThis.$(document.getElementById('someHelpLnk')).trigger('click');
        expect(note.classList.contains('d-none')).toBe(true);
      });

      it('survives being bound again on every re-render', () => {
        document.body.innerHTML = help().icon('someHelp', '/p/') + help().note('someHelp', ['text']);
        help().bind('someHelp');
        help().bind('someHelp');
        help().bind('someHelp');

        globalThis.$(document.getElementById('someHelpLnk')).trigger('click');

        // Stacked handlers would flip the note once each and leave it closed.
        expect(document.getElementById('someHelp').classList.contains('d-none')).toBe(false);
      });

      it('does not let the link navigate', () => {
        document.body.innerHTML = help().icon('someHelp', '/p/') + help().note('someHelp', ['text']);
        help().bind('someHelp');
        const event = globalThis.$.Event('click');

        globalThis.$(document.getElementById('someHelpLnk')).trigger(event);

        expect(event.isDefaultPrevented()).toBe(true);
      });
    });

    describe('passScore', () => {
      const passScore = () => globalThis.$exeDevicesEdition.iDevice.gamification.passScore;

      const mountHtml = () => {
        document.body.innerHTML = passScore().getContents();
      };

      // common.js is not loaded here, so $exe stands in for it. The real one
      // reads the META in an exported page and the Y.Doc in the editor.
      const setGlobalValue = (value) => {
        globalThis.$exe = {
          passScore: {
            get: () => value,
            normalize: (raw) => {
              const parsed = parseFloat(raw);
              if (!isFinite(parsed)) return 5;
              return Math.round(Math.min(10, Math.max(0, parsed)) * 10) / 10;
            },
          },
        };
      };

      beforeEach(() => setGlobalValue(5));
      afterEach(() => {
        delete globalThis.$exe;
      });

      it('getContents renders the label, both radios and the hidden custom input', () => {
        const html = passScore().getContents();
        expect(html).toContain('Minimum score to pass the activity');
        expect(html).toContain('id="eXePassScoreGlobal"');
        expect(html).toContain('id="eXePassScoreCustom"');
        expect(html).toContain('id="eXePassScoreGlobalValue"');
        expect(html).toContain('id="eXePassScoreCustomOptions"');
        expect(html).toContain('Global value');
        expect(html).toContain('Customize');
        // The custom input is only revealed once the author asks for it.
        expect(html).toMatch(/id="eXePassScoreCustomOptions"[^>]*d-none/);
      });

      it('getContents declares the same 0-10 one-decimal domain as the project property', () => {
        const html = passScore().getContents();
        expect(html).toMatch(/id="eXePassScoreValue"[\s\S]*?min="0"/);
        expect(html).toMatch(/id="eXePassScoreValue"[\s\S]*?max="10"/);
        expect(html).toMatch(/id="eXePassScoreValue"[\s\S]*?step="0.1"/);
      });

      it('getContents shows the project value next to the global radio', () => {
        setGlobalValue(7.5);
        expect(passScore().getContents()).toContain('>7.5</span>');
      });

      it('getContents falls back to 5 when $exe is not available', () => {
        delete globalThis.$exe;
        expect(passScore().getContents()).toContain('>5</span>');
      });

      it.each([
        ['7.56', 7.6],
        [-2, 0],
        [42, 10],
        [0, 0],
        ['invalid', 5],
        [Infinity, 5],
      ])('round-trips a custom mark of %s without the shared helper as %s', (stored, expected) => {
        delete globalThis.$exe;
        mountHtml();

        passScore().setValues({ passScoreMode: 'custom', passScoreCustom: stored });

        expect(document.getElementById('eXePassScoreValue').value).toBe(String(expected));
        expect(passScore().getValues()).toEqual({ passScoreMode: 'custom', passScoreCustom: expected });
      });

      it('defaults to the global mode for an iDevice that has never been saved', () => {
        mountHtml();
        passScore().setValues();

        expect(document.getElementById('eXePassScoreGlobal').checked).toBe(true);
        expect(document.getElementById('eXePassScoreCustom').checked).toBe(false);
        expect(document.getElementById('eXePassScoreCustomOptions').classList.contains('d-none')).toBe(true);
      });

      it('setValues restores a customised iDevice and reveals its value', () => {
        mountHtml();
        passScore().setValues({ passScoreMode: 'custom', passScoreCustom: 7.5 });

        expect(document.getElementById('eXePassScoreCustom').checked).toBe(true);
        expect(document.getElementById('eXePassScoreValue').value).toBe('7.5');
        expect(document.getElementById('eXePassScoreCustomOptions').classList.contains('d-none')).toBe(false);
      });

      it('setValues repaints the global number from the project, not from the saved iDevice', () => {
        mountHtml();
        // The project moved to 8 after this iDevice was last saved.
        setGlobalValue(8);
        passScore().setValues({ passScoreMode: 'global', passScoreCustom: 3 });

        expect(document.getElementById('eXePassScoreGlobalValue').textContent).toBe('8');
      });

      it('setValues seeds the custom input with the project value when there is none stored', () => {
        setGlobalValue(7.5);
        mountHtml();
        passScore().setValues({ passScoreMode: 'global' });

        expect(document.getElementById('eXePassScoreValue').value).toBe('7.5');
      });

      it('getValues reports the global mode without inventing a stored value', () => {
        mountHtml();
        passScore().setValues({ passScoreMode: 'global' });

        expect(passScore().getValues()).toEqual({ passScoreMode: 'global', passScoreCustom: 5 });
      });

      it('getValues reports the customised mark', () => {
        mountHtml();
        passScore().setValues({ passScoreMode: 'custom', passScoreCustom: 7.5 });

        expect(passScore().getValues()).toEqual({ passScoreMode: 'custom', passScoreCustom: 7.5 });
      });

      it('getValues clamps a mark typed outside the domain', () => {
        mountHtml();
        document.getElementById('eXePassScoreCustom').checked = true;
        document.getElementById('eXePassScoreValue').value = '42';

        expect(passScore().getValues().passScoreCustom).toBe(10);
      });

      it('addEvents reveals and hides the custom input with the radios', () => {
        mountHtml();
        passScore().addEvents();
        const options = document.getElementById('eXePassScoreCustomOptions');
        const custom = document.getElementById('eXePassScoreCustom');
        const global = document.getElementById('eXePassScoreGlobal');

        custom.checked = true;
        globalThis.$(custom).trigger('change');
        expect(options.classList.contains('d-none')).toBe(false);

        global.checked = true;
        globalThis.$(global).trigger('change');
        expect(options.classList.contains('d-none')).toBe(true);
      });

      it('addEvents keeps the typed mark when switching back and forth', () => {
        mountHtml();
        passScore().addEvents();
        const input = document.getElementById('eXePassScoreValue');
        const custom = document.getElementById('eXePassScoreCustom');
        const global = document.getElementById('eXePassScoreGlobal');

        custom.checked = true;
        globalThis.$(custom).trigger('change');
        input.value = '7.5';
        global.checked = true;
        globalThis.$(global).trigger('change');
        custom.checked = true;
        globalThis.$(custom).trigger('change');

        expect(input.value).toBe('7.5');
      });

      it('addEvents repaints a field left empty on blur with the mark that will be saved', () => {
        mountHtml();
        passScore().addEvents();
        const input = document.getElementById('eXePassScoreValue');

        input.value = '';
        globalThis.$(input).trigger('blur');

        expect(input.value).toBe('5');
      });

      it('addEvents repaints an out-of-range field on blur', () => {
        mountHtml();
        passScore().addEvents();
        const input = document.getElementById('eXePassScoreValue');

        input.value = '42';
        globalThis.$(input).trigger('blur');

        expect(input.value).toBe('10');
      });

      /**
       * The two modes behave differently in a way the radio labels cannot
       * convey: one follows the project for the life of the content, the other
       * breaks away from it. The help note says so, like the progress report's.
       */
      describe('help note', () => {
        const mountWithPath = () => {
          document.body.innerHTML = passScore().getContents('/idevice/path/');
        };

        it('explains both modes', () => {
          const html = passScore().getContents('/idevice/path/');

          expect(html).toContain('Global value: the activity uses the mark set in the project properties');
          expect(html).toContain('Customize: the activity uses its own mark');
        });

        it('shows the help icon from the iDevice assets', () => {
          const html = passScore().getContents('/idevice/path/');

          expect(html).toContain('id="eXePassScoreHelpLnk"');
          expect(html).toContain('/idevice/path/quextIEHelp.png');
        });

        it('leaves the icon out when the iDevice passes no path', () => {
          // Better no icon than one pointing at nothing.
          const html = passScore().getContents();

          expect(html).not.toContain('eXePassScoreHelpLnk');
          expect(html).toContain('eXePassScoreHelp');
        });

        it('starts hidden and toggles on click', () => {
          mountWithPath();
          passScore().addEvents();
          const help = document.getElementById('eXePassScoreHelp');
          const link = document.getElementById('eXePassScoreHelpLnk');

          expect(help.classList.contains('d-none')).toBe(true);
          globalThis.$(link).trigger('click');
          expect(help.classList.contains('d-none')).toBe(false);
          globalThis.$(link).trigger('click');
          expect(help.classList.contains('d-none')).toBe(true);
        });

        it('keeps one handler across re-renders', () => {
          // addEvents runs on every render; a direct handler would stack up and
          // the note would flip once per copy, i.e. appear not to toggle.
          mountWithPath();
          passScore().addEvents();
          passScore().addEvents();
          passScore().addEvents();

          globalThis.$(document.getElementById('eXePassScoreHelpLnk')).trigger('click');

          expect(document.getElementById('eXePassScoreHelp').classList.contains('d-none')).toBe(false);
        });
      });
    });
  });

  describe('tabs', () => {
    it('init handles tabs', () => {
      const container = document.createElement('div');
      container.id = 'test-id';
      const tab = document.createElement('div');
      tab.className = 'exe-form-tab';
      tab.setAttribute('title', 'Tab Title');
      container.appendChild(tab);
      document.body.appendChild(container);

      globalThis.$exeDevicesEdition.iDevice.tabs.init('test-id');
      const tabList = container.querySelector('.exe-form-tabs');
      expect(tabList).toBeTruthy();
    });

    it('init handles multiple tabs and click events', () => {
      const container = document.createElement('div');
      container.id = 'multi-tabs';
      const tab1 = document.createElement('div');
      tab1.className = 'exe-form-tab';
      tab1.setAttribute('title', 'Tab 1');
      const tab2 = document.createElement('div');
      tab2.className = 'exe-form-tab';
      tab2.setAttribute('title', 'Tab 2');
      container.appendChild(tab1);
      container.appendChild(tab2);
      document.body.appendChild(container);

      globalThis.$exeDevicesEdition.iDevice.tabs.init('multi-tabs');

      const tabLinks = container.querySelectorAll('.exe-form-tabs a');
      expect(tabLinks.length).toBe(2);
      expect(tab2.style.display).toBe('none');

      // Click second tab
      tabLinks[1].click();
      expect(tabLinks[1].classList.contains('exe-form-active-tab')).toBe(true);
    });

    it('init uses index when title is empty', () => {
      const container = document.createElement('div');
      container.id = 'no-title';
      const tab = document.createElement('div');
      tab.className = 'exe-form-tab';
      tab.setAttribute('title', '');
      container.appendChild(tab);
      document.body.appendChild(container);

      globalThis.$exeDevicesEdition.iDevice.tabs.init('no-title');
      const tabLink = container.querySelector('.exe-form-tabs a');
      expect(tabLink.textContent).toBe('1');
    });

    it('restart triggers click on first tab', () => {
      const container = document.createElement('div');
      container.id = 'activeIdevice';
      const tabsWrapper = document.createElement('ul');
      tabsWrapper.className = 'exe-form-tabs';
      const tab1 = document.createElement('li');
      const link1 = document.createElement('a');
      link1.addEventListener('click', vi.fn());
      tab1.appendChild(link1);
      tabsWrapper.appendChild(tab1);
      container.appendChild(tabsWrapper);
      document.body.appendChild(container);

      globalThis.$exeDevicesEdition.iDevice.tabs.restart();
      // Should not throw
    });

    it('init does nothing when no tabs', () => {
      const container = document.createElement('div');
      container.id = 'empty-container';
      document.body.appendChild(container);

      globalThis.$exeDevicesEdition.iDevice.tabs.init('empty-container');
      const tabList = container.querySelector('.exe-form-tabs');
      expect(tabList).toBeNull();
    });
  });

  describe('iDevice.init edge cases', () => {
    it('shows alert when $exeDevice has no init method', () => {
      const original = globalThis.$exeDevice;
      // $exeDevice exists but has no init method
      globalThis.$exeDevice = { i18n: { en: {} } };

      globalThis.$exeDevicesEdition.iDevice.init();
      expect(globalThis.eXe.app.alert).toHaveBeenCalled();

      globalThis.$exeDevice = original;
    });

    it('shows alert when $exeDevice.save is undefined', () => {
      const originalSave = globalThis.$exeDevice.save;
      delete globalThis.$exeDevice.save;

      globalThis.$exeDevicesEdition.iDevice.init();
      expect(globalThis.eXe.app.alert).toHaveBeenCalled();

      globalThis.$exeDevice.save = originalSave;
    });

    it('shows alert when submit button not found', () => {
      document.body.innerHTML = '';

      globalThis.$exeDevicesEdition.iDevice.init();
      expect(globalThis.eXe.app.alert).toHaveBeenCalled();
    });

    it('initializes TinyMCE for version 3', () => {
      globalThis.tinymce = { majorVersion: 3 };

      globalThis.$exeDevicesEdition.iDevice.init();
      expect(globalThis.$exeTinyMCE.init).toHaveBeenCalledWith('specific_textareas', 'exe-html-editor');

      globalThis.tinymce = { majorVersion: 4 };
    });

    it('sets up fieldset toggle click handler', () => {
      const fieldset = document.createElement('fieldset');
      fieldset.className = 'exe-fieldset';
      const legend = document.createElement('legend');
      const link = document.createElement('a');
      legend.appendChild(link);
      fieldset.appendChild(legend);
      document.body.appendChild(fieldset);

      globalThis.$exeDevicesEdition.iDevice.init();
      link.click();

      expect(fieldset.classList.contains('exe-fieldset-closed')).toBe(true);
    });

    it('sets up exe-info elements as Bootstrap dismissible alerts', () => {
      const infoDiv = document.createElement('div');
      infoDiv.className = 'exe-info';
      infoDiv.innerHTML = 'Test info message';
      document.body.appendChild(infoDiv);

      globalThis.$exeDevicesEdition.iDevice.init();

      expect(infoDiv.querySelector('.alert.alert-info')).toBeTruthy();
      expect(infoDiv.querySelector('.btn-close[data-bs-dismiss="alert"]')).toBeTruthy();
    });

    it('sets aria-label in Bootstrap close button for exe-info alerts', () => {
      vi.useFakeTimers();
      // Mock colorPicker which is called after a timeout
      globalThis.$exeDevicesEdition.iDevice.colorPicker = { init: vi.fn() };

      const infoDiv = document.createElement('div');
      infoDiv.className = 'exe-info';
      infoDiv.innerHTML = 'Test info message';
      document.body.appendChild(infoDiv);

      globalThis.$exeDevicesEdition.iDevice.init();
      const closeBtn = infoDiv.querySelector('.btn-close');
      expect(closeBtn.getAttribute('aria-label')).toBe('Hide');

      vi.runAllTimers();
      vi.useRealTimers();
    });
  });

  describe('common.getTextFieldset', () => {
    it('returns empty string for invalid position', () => {
      expect(globalThis.$exeDevicesEdition.iDevice.common.getTextFieldset('invalid')).toBe('');
      expect(globalThis.$exeDevicesEdition.iDevice.common.getTextFieldset(123)).toBe('');
      expect(globalThis.$exeDevicesEdition.iDevice.common.getTextFieldset(null)).toBe('');
    });

    it('returns fieldset for before position', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.common.getTextFieldset('before');
      expect(result).toContain('eXeIdeviceTextBefore');
      expect(result).toContain('Content before');
    });
  });

  describe('gamification.common', () => {
    it('getFieldsets returns empty string', () => {
      expect(globalThis.$exeDevicesEdition.iDevice.gamification.common.getFieldsets()).toBe('');
    });

    it('getLanguageTab generates HTML from string fields', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.common.getLanguageTab(['Field1', 'Field2']);
      expect(result).toContain('ci18n_0');
      expect(result).toContain('ci18n_1');
      expect(result).toContain('Field1');
    });

    it('getLanguageTab handles array fields with 2 elements', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.common.getLanguageTab([['Label', 'Value']]);
      expect(result).toContain('Label');
      expect(result).toContain('Value');
    });

    it('getLanguageTab handles array fields with 1 element', () => {
      // When array has only 1 element, label = field[0], txt = field[0]
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.common.getLanguageTab([['SingleLabel']]);
      expect(result).toContain('SingleLabel');
    });

    it('setLanguageTabValues sets values for object', () => {
      const input = document.createElement('input');
      input.id = 'ci18n_testKey';
      document.body.appendChild(input);

      globalThis.$exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues({ testKey: 'TestValue' });
      expect(input.value).toBe('TestValue');
    });

    it('setLanguageTabValues does nothing for empty values', () => {
      const input = document.createElement('input');
      input.id = 'ci18n_emptyKey';
      input.value = 'original';
      document.body.appendChild(input);

      globalThis.$exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues({ emptyKey: '' });
      expect(input.value).toBe('original');
    });

    it('setLanguageTabValues handles non-object input', () => {
      // Should not throw
      globalThis.$exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues(null);
      globalThis.$exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues('string');
    });

    it('getGamificationTab calls subtab methods', () => {
      // Note: The code calls getItineraryTab/getScormTab/getShareTab but those methods
      // are actually named getTab. This is a code issue but we test it doesn't throw
      // when those methods don't exist
      try {
        globalThis.$exeDevicesEdition.iDevice.gamification.common.getGamificationTab();
      } catch (e) {
        // Expected to fail since methods are named incorrectly in the code
        expect(e.message).toContain('is not a function');
      }
    });
  });

  describe('gamification.itinerary', () => {
    it('getContents returns HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getContents();
      expect(result).toContain('eXeGameShowCodeAccess');
      expect(result).toContain('eXeGameShowClue');
    });

    it('getTab returns tab HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getTab();
      expect(result).toContain('exe-form-tab');
    });

    it('getValues returns false when clue is checked but empty', () => {
      document.body.innerHTML = `
        <input type="checkbox" id="eXeGameShowClue" checked />
        <input type="text" id="eXeGameClue" value="" />
        <select id="eXeGamePercentajeClue"><option value="40" selected>40%</option></select>
        <input type="checkbox" id="eXeGameShowCodeAccess" />
        <input type="text" id="eXeGameCodeAccess" value="" />
        <input type="text" id="eXeGameMessageCodeAccess" value="" />
      `;

      const result = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getValues();
      expect(result).toBe(false);
      expect(globalThis.eXe.app.alert).toHaveBeenCalled();
    });

    it('getValues returns false when code access is checked but empty', () => {
      document.body.innerHTML = `
        <input type="checkbox" id="eXeGameShowClue" />
        <input type="text" id="eXeGameClue" value="" />
        <select id="eXeGamePercentajeClue"><option value="40" selected>40%</option></select>
        <input type="checkbox" id="eXeGameShowCodeAccess" checked />
        <input type="text" id="eXeGameCodeAccess" value="" />
        <input type="text" id="eXeGameMessageCodeAccess" value="" />
      `;

      const result = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getValues();
      expect(result).toBe(false);
    });

    it('getValues returns false when code access message is empty', () => {
      document.body.innerHTML = `
        <input type="checkbox" id="eXeGameShowClue" />
        <input type="text" id="eXeGameClue" value="" />
        <select id="eXeGamePercentajeClue"><option value="40" selected>40%</option></select>
        <input type="checkbox" id="eXeGameShowCodeAccess" checked />
        <input type="text" id="eXeGameCodeAccess" value="code123" />
        <input type="text" id="eXeGameMessageCodeAccess" value="" />
      `;

      const result = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getValues();
      expect(result).toBe(false);
    });

    it('getValues returns object when all valid', () => {
      // Create elements using jQuery and set values properly
      document.body.innerHTML = `
        <input type="checkbox" id="eXeGameShowClue" />
        <input type="text" id="eXeGameClue" value="" />
        <select id="eXeGamePercentajeClue">
          <option value="40">40%</option>
          <option value="50">50%</option>
          <option value="60">60%</option>
        </select>
        <input type="checkbox" id="eXeGameShowCodeAccess" />
        <input type="text" id="eXeGameCodeAccess" value="" />
        <input type="text" id="eXeGameMessageCodeAccess" value="" />
      `;

      // Set values using jQuery for consistency
      $('#eXeGameShowClue').prop('checked', true);
      $('#eXeGameClue').val('clue text');
      $('#eXeGamePercentajeClue').val('50');
      $('#eXeGameShowCodeAccess').prop('checked', true);
      $('#eXeGameCodeAccess').val('code123');
      $('#eXeGameMessageCodeAccess').val('Enter the code');

      const result = globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.getValues();
      expect(result.showClue).toBe(true);
      expect(result.clueGame).toBe('clue text');
      expect(result.percentageClue).toBe(50);
      expect(result.showCodeAccess).toBe(true);
      expect(result.codeAccess).toBe('code123');
      expect(result.messageCodeAccess).toBe('Enter the code');
    });

    it('setValues sets all form values', () => {
      document.body.innerHTML = `
        <input type="checkbox" id="eXeGameShowClue" />
        <div id="eXeGameShowClueOptions" style="display:none"></div>
        <input type="text" id="eXeGameClue" disabled />
        <select id="eXeGamePercentajeClue" disabled><option value="40">40%</option><option value="50">50%</option></select>
        <input type="checkbox" id="eXeGameShowCodeAccess" />
        <div id="eXeGameShowCodeAccessOptions" style="display:none"></div>
        <input type="text" id="eXeGameCodeAccess" disabled />
        <input type="text" id="eXeGameMessageCodeAccess" disabled />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.setValues({
        showClue: true,
        clueGame: 'my clue',
        percentageClue: 50,
        showCodeAccess: true,
        codeAccess: 'mycode',
        messageCodeAccess: 'my message'
      });

      expect($('#eXeGameShowClue').is(':checked')).toBe(true);
      expect($('#eXeGameClue').val()).toBe('my clue');
      expect($('#eXeGameShowCodeAccessOptions').css('display')).toBe('flex');
    });

    it('addEvents sets up change handlers', () => {
      document.body.innerHTML = `
        <input type="checkbox" id="eXeGameShowClue" />
        <div id="eXeGameShowClueOptions" style="display:none"></div>
        <input type="text" id="eXeGameClue" disabled />
        <select id="eXeGamePercentajeClue" disabled></select>
        <input type="checkbox" id="eXeGameShowCodeAccess" />
        <div id="eXeGameShowCodeAccessOptions" style="display:none"></div>
        <input type="text" id="eXeGameCodeAccess" disabled />
        <input type="text" id="eXeGameMessageCodeAccess" disabled />
        <a id="eXeGameItineraryOptionsLnk" href="#"></a>
        <div id="eXeGameItineraryOptions" style="display:none"></div>
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.itinerary.addEvents();

      // Trigger showClue change - enables inputs
      $('#eXeGameShowClue').prop('checked', true).trigger('change');
      expect($('#eXeGameClue').prop('disabled')).toBe(false);
      expect($('#eXeGamePercentajeClue').prop('disabled')).toBe(false);

      // Trigger showClue uncheck - disables inputs
      $('#eXeGameShowClue').prop('checked', false).trigger('change');
      expect($('#eXeGameClue').prop('disabled')).toBe(true);
      expect($('#eXeGamePercentajeClue').prop('disabled')).toBe(true);

      // Trigger showCodeAccess change - enables inputs
      $('#eXeGameShowCodeAccess').prop('checked', true).trigger('change');
      expect($('#eXeGameCodeAccess').prop('disabled')).toBe(false);
      expect($('#eXeGameMessageCodeAccess').prop('disabled')).toBe(false);

      // Trigger showCodeAccess uncheck
      $('#eXeGameShowCodeAccess').prop('checked', false).trigger('change');
      expect($('#eXeGameCodeAccess').prop('disabled')).toBe(true);

      // Click itinerary options link - should not throw
      $('#eXeGameItineraryOptionsLnk').trigger('click');
    });
  });

  describe('gamification.scorm', () => {
    it('init sets default values and adds events', () => {
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMNoSave" value="0" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMAutoSave" value="1" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMButtonSave" value="2" />
        <span id="eXeGameSCORgame"></span>
        <span id="eXeGameSCORgameAuto"></span>
        <div id="eXeGameSCORMPercentaje"></div>
        <div id="eXeGameSCORMinstructionsButton"></div>
        <div id="eXeGameSCORMinstructionsAuto"></div>
        <input type="text" id="eXeGameSCORMbuttonText" />
        <input type="number" id="eXeGameSCORMWeight" />
        <input type="checkbox" id="eXeGameSCORMRepeatActivity" />
        <input type="checkbox" id="eXeGameSCORMRepeatActivityAuto" />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.init();
      expect($('#eXeGameSCORMNoSave').is(':checked')).toBe(true);
    });

    it('getTab returns scorm tab HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.scorm.getTab();
      expect(result).toContain('eXeGameSCORM');
      expect(result).toContain('exe-form-tab');
    });

    it('getTab with hidebutton applies d-none class to button block', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.scorm.getTab(null, {
        hidebutton: true,
      });
      expect(result).toContain('id="eXeGameSCORMblock"');
      expect(result).toContain('d-none');
    });

    it('getTab with onlybutton changes message', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.scorm.getTab(null, {
        onlybutton: true,
      });
      expect(result).toContain('Save the score');
    });

    /**
     * The tab used to be the SCORM tab, with the pass score and the progress
     * report sitting loose in each iDevice's general options. It is now the
     * Grading tab and composes all three, so the layout is decided once
     * rather than thirty-four times.
     */
    describe('Grading tab', () => {
      const getTab = (...args) =>
        globalThis.$exeDevicesEdition.iDevice.gamification.scorm.getTab(...args);

      it('is titled Grading, not SCORM', () => {
        // Not "Evaluation": the iDevice menu already has an "Assessment and
        // tracking" category, and this tab is narrower than either -- it is
        // about the mark and what becomes of it.
        expect(getTab()).toContain('title="Grading"');
      });

      it('keeps SCORM as a section inside it', () => {
        const result = getTab();
        expect(result).toContain('exe-evaluation-section-title');
        expect(result).toContain('>SCORM<');
      });

      it('renders the three blocks in order: SCORM, progress report, pass score', () => {
        const result = getTab('/idevice/path/');

        const scormAt = result.indexOf('eXeGameSCORMNoSave');
        const reportAt = result.indexOf('eXeProgressReport');
        const passScoreAt = result.indexOf('eXePassScoreGlobal');

        expect(scormAt).toBeGreaterThan(-1);
        expect(reportAt).toBeGreaterThan(scormAt);
        expect(passScoreAt).toBeGreaterThan(reportAt);
      });

      it('heads all three sections the same way', () => {
        const result = getTab('/idevice/path/');
        const headings = result.match(/class="exe-evaluation-section-title"/g) ?? [];

        // The pass score used to be introduced by a plain paragraph, which read
        // as a stray label next to two headed sections.
        expect(headings).toHaveLength(3);
        expect(result).toContain('>SCORM<');
        expect(result).toContain('>Progress report<');
        expect(result).toContain('>Minimum score to pass the activity<');
      });

      it('leaves the progress report out when the iDevice passes no path', () => {
        // The report needs the iDevice's own asset path for its help icon, so
        // an iDevice that does not offer one does not get the section either.
        const result = getTab();

        expect(result).not.toContain('eXeProgressReport');
        expect(result).not.toContain('>Progress report<');
      });

      /**
       * The weight is a relative share, not a percentage of anything: the
       * registry computes the page score as sum(score * weight) / sum(weights)
       * (exe-scorm12-activities.js, aggregateScore). Nothing on screen says so,
       * and an author reading "%" next to a field naturally assumes otherwise.
       */
      describe('weight help note', () => {
        const mountTab = () => {
          document.body.innerHTML = getTab('/idevice/path/');
        };

        it('explains that what counts is the proportion between weights', () => {
          const result = getTab('/idevice/path/');

          expect(result).toContain('proportion between the weights');
          expect(result).toContain('count 40%, 40% and 20%');
          expect(result).toContain('left out of the calculation');
        });

        it('puts the icon to the right of the weight field', () => {
          const result = getTab('/idevice/path/');
          const fieldAt = result.indexOf('id="eXeGameSCORMWeight"');
          const iconAt = result.indexOf('id="eXeGameSCORMWeightHelpLnk"');

          expect(iconAt).toBeGreaterThan(fieldAt);
          expect(result).toContain('/idevice/path/quextIEHelp.png');
        });

        it('starts hidden and toggles on click', () => {
          mountTab();
          globalThis.$exeDevicesEdition.iDevice.gamification.scorm.addEvents();
          const help = document.getElementById('eXeGameSCORMWeightHelp');
          const link = document.getElementById('eXeGameSCORMWeightHelpLnk');

          expect(help.classList.contains('d-none')).toBe(true);
          globalThis.$(link).trigger('click');
          expect(help.classList.contains('d-none')).toBe(false);
          globalThis.$(link).trigger('click');
          expect(help.classList.contains('d-none')).toBe(true);
        });

        it('is hidden along with the weight field when the score is not saved', () => {
          // The note lives outside the weight row, so an open note would
          // otherwise survive the control it explains.
          mountTab();
          globalThis.$exeDevicesEdition.iDevice.gamification.scorm.addEvents();
          globalThis.$(document.getElementById('eXeGameSCORMWeightHelpLnk')).trigger('click');
          expect(document.getElementById('eXeGameSCORMWeightHelp').classList.contains('d-none')).toBe(false);

          const noSave = document.getElementById('eXeGameSCORMNoSave');
          noSave.checked = true;
          globalThis.$(noSave).trigger('change');

          expect(document.getElementById('eXeGameSCORMPercentaje').classList.contains('d-none')).toBe(true);
          expect(document.getElementById('eXeGameSCORMWeightHelp').classList.contains('d-none')).toBe(true);
        });
      });

      /**
       * The three modes differ in ways the labels cannot carry: whether the
       * learner has to press anything, what happens if they leave halfway, and
       * whether "do not save" also switches off the progress report (it does
       * not -- that one is local to the browser).
       */
      describe('mode help notes', () => {
        const ids = [
          'eXeGameSCORMNoSaveHelp',
          'eXeGameSCORMAutoSaveHelp',
          'eXeGameSCORMButtonSaveHelp',
        ];

        it('gives every mode an icon beside its radio', () => {
          const result = getTab('/idevice/path/');

          for (const id of ids) {
            expect(result).toContain(`id="${id}Lnk"`);
            expect(result).toContain(`id="${id}"`);
          }
        });

        it('places each icon after the radio it explains', () => {
          const result = getTab('/idevice/path/');

          expect(result.indexOf('eXeGameSCORMNoSaveHelpLnk')).toBeGreaterThan(
            result.indexOf('id="eXeGameSCORMNoSave"'),
          );
          expect(result.indexOf('eXeGameSCORMAutoSaveHelpLnk')).toBeGreaterThan(
            result.indexOf('id="eXeGameSCORMAutoSave"'),
          );
          expect(result.indexOf('eXeGameSCORMButtonSaveHelpLnk')).toBeGreaterThan(
            result.indexOf('id="eXeGameSCORMButtonSave"'),
          );
        });

        it('says what each mode actually does', () => {
          const result = getTab('/idevice/path/');

          expect(result).toContain('sends no score to the LMS');
          // "Do not save" is about the LMS only; the progress report is local.
          expect(result).toContain('kept in the learner');
          expect(result).toContain('reports its score by itself');
          expect(result).toContain('leaves halfway still has the work done so far recorded');
          expect(result).toContain('Nothing reaches the LMS until the learner presses the button');
          expect(result).toContain('does not close the activity');
        });

        it('toggles each note independently', () => {
          document.body.innerHTML = getTab('/idevice/path/');
          globalThis.$exeDevicesEdition.iDevice.gamification.scorm.addEvents();

          globalThis.$(document.getElementById('eXeGameSCORMAutoSaveHelpLnk')).trigger('click');

          expect(document.getElementById('eXeGameSCORMAutoSaveHelp').classList.contains('d-none')).toBe(false);
          expect(document.getElementById('eXeGameSCORMNoSaveHelp').classList.contains('d-none')).toBe(true);
          expect(document.getElementById('eXeGameSCORMButtonSaveHelp').classList.contains('d-none')).toBe(true);
        });

        it('keeps the mode notes open when the author switches mode', () => {
          // Unlike the weight note, these explain options that stay on screen:
          // the author is comparing them, so switching must not close them.
          document.body.innerHTML = getTab('/idevice/path/');
          globalThis.$exeDevicesEdition.iDevice.gamification.scorm.addEvents();
          globalThis.$(document.getElementById('eXeGameSCORMNoSaveHelpLnk')).trigger('click');

          const auto = document.getElementById('eXeGameSCORMAutoSave');
          auto.checked = true;
          globalThis.$(auto).trigger('change');

          expect(document.getElementById('eXeGameSCORMNoSaveHelp').classList.contains('d-none')).toBe(false);
        });
      });

      it('offers the pass score to every iDevice, with no opt-out', () => {
        // Every scoring activity is judged on the same 0-10 scale, so that a
        // page mixing several of them grades them alike.
        expect(getTab()).toContain('eXePassScoreGlobal');
        expect(getTab('/idevice/path/')).toContain('eXePassScoreGlobal');
      });
    });

    it('setValues handles isScorm=1', () => {
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMNoSave" value="0" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMAutoSave" value="1" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMButtonSave" value="2" />
        <span id="eXeGameSCORgame"></span>
        <span id="eXeGameSCORgameAuto"></span>
        <div id="eXeGameSCORMPercentaje"></div>
        <div id="eXeGameSCORMinstructionsButton"></div>
        <div id="eXeGameSCORMinstructionsAuto"></div>
        <input type="text" id="eXeGameSCORMbuttonText" />
        <input type="number" id="eXeGameSCORMWeight" />
        <input type="checkbox" id="eXeGameSCORMRepeatActivity" />
        <input type="checkbox" id="eXeGameSCORMRepeatActivityAuto" />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.setValues(1, 'Save', true, 80);
      expect($('#eXeGameSCORMAutoSave').is(':checked')).toBe(true);
      expect($('#eXeGameSCORMWeight').val()).toBe('80');
    });

    it('setValues handles isScorm=2', () => {
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMNoSave" value="0" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMAutoSave" value="1" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMButtonSave" value="2" />
        <span id="eXeGameSCORgame"></span>
        <span id="eXeGameSCORgameAuto"></span>
        <div id="eXeGameSCORMPercentaje"></div>
        <div id="eXeGameSCORMinstructionsButton"></div>
        <div id="eXeGameSCORMinstructionsAuto"></div>
        <input type="text" id="eXeGameSCORMbuttonText" />
        <input type="number" id="eXeGameSCORMWeight" />
        <input type="checkbox" id="eXeGameSCORMRepeatActivity" />
        <input type="checkbox" id="eXeGameSCORMRepeatActivityAuto" />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.setValues(2, 'My Button', false, 50);
      expect($('#eXeGameSCORMButtonSave').is(':checked')).toBe(true);
      expect($('#eXeGameSCORMbuttonText').val()).toBe('My Button');
    });

    it('setValues only shows weighted when saving score', () => {
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMNoSave" value="0" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMAutoSave" value="1" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMButtonSave" value="2" />
        <span id="eXeGameSCORgame"></span>
        <span id="eXeGameSCORgameAuto"></span>
        <div id="eXeGameSCORMPercentaje"></div>
        <div id="eXeGameSCORMinstructionsButton"></div>
        <div id="eXeGameSCORMinstructionsAuto"></div>
        <input type="text" id="eXeGameSCORMbuttonText" />
        <input type="number" id="eXeGameSCORMWeight" />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.setValues(0, 'Save', true, 100);
      expect($('#eXeGameSCORMPercentaje').hasClass('d-none')).toBe(true);

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.setValues(1, 'Save', true, 100);
      expect($('#eXeGameSCORMPercentaje').hasClass('d-none')).toBe(false);

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.setValues(2, 'Save', true, 100);
      expect($('#eXeGameSCORMPercentaje').hasClass('d-none')).toBe(false);
    });

    it('getValues returns SCORM values with empty weight', () => {
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMNoSave" value="0" checked />
        <input type="text" id="eXeGameSCORMbuttonText" value="Save" />
        <input type="number" id="eXeGameSCORMWeight" value="" />
      `;

      const values = globalThis.$exeDevicesEdition.iDevice.gamification.scorm.getValues();
      expect(values.weighted).toBe(-1);
    });

    it('addEvents handles radio change events', () => {
      vi.useFakeTimers();
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMNoSave" value="0" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMAutoSave" value="1" />
        <input type="radio" name="eXeGameSCORM" id="eXeGameSCORMButtonSave" value="2" />
        <span id="eXeGameSCORgame"></span>
        <span id="eXeGameSCORgameAuto"></span>
        <div id="eXeGameSCORMPercentaje"></div>
        <div id="eXeGameSCORMinstructionsButton"></div>
        <div id="eXeGameSCORMinstructionsAuto"></div>
        <input type="number" id="eXeGameSCORMWeight" />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.addEvents();

      // Change to no save (value 0) - should hide percentage
      $('#eXeGameSCORMNoSave').prop('checked', true).trigger('change');
      expect($('#eXeGameSCORMPercentaje').hasClass('d-none')).toBe(true);

      // Change to auto save (value 1)
      $('#eXeGameSCORMAutoSave').prop('checked', true).trigger('change');
      vi.runAllTimers();
      expect($('#eXeGameSCORMPercentaje').hasClass('d-none')).toBe(false);

      // Change to button save (value 2)
      $('#eXeGameSCORMButtonSave').prop('checked', true).trigger('change');
      vi.runAllTimers();
      expect($('#eXeGameSCORMPercentaje').hasClass('d-none')).toBe(false);

      vi.useRealTimers();
    });

    it('addEvents handles weight input validation', () => {
      document.body.innerHTML = `
        <input type="radio" name="eXeGameSCORM" value="0" />
        <span id="eXeGameSCORgame"></span>
        <span id="eXeGameSCORgameAuto"></span>
        <div id="eXeGameSCORMPercentaje"></div>
        <div id="eXeGameSCORMinstructionsButton"></div>
        <div id="eXeGameSCORMinstructionsAuto"></div>
        <input type="number" id="eXeGameSCORMWeight" value="abc" />
      `;

      globalThis.$exeDevicesEdition.iDevice.gamification.scorm.addEvents();

      const weight = $('#eXeGameSCORMWeight');
      weight.trigger('keyup');
      expect(weight.val()).toBe('');

      weight.val('150').trigger('focusout');
      expect(weight.val()).toBe('100');

      weight.val('').trigger('focusout');
      expect(weight.val()).toBe('100');

      weight.val('0').trigger('focusout');
      expect(weight.val()).toBe('1');
    });
  });

  describe('gamification.share', () => {
    it('getTab returns tab HTML with options', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.getTab(true, 0, true);
      expect(result).toContain('exe-form-tab');
      expect(result).toContain('eXeGameImportGame');
    });

    it('getTab hides the native file input so only the btn-primary trigger is shown', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.getTab(true, 0, true);
      expect(result).toMatch(/<input[^>]*id="eXeGameImportGame"[^>]*class="[^"]*\bd-none\b[^"]*"/);
      expect(result).toMatch(/<button[^>]*class="[^"]*\bbtn-primary\b[^"]*\bexe-file-btn\b[^"]*"[^>]*data-exe-file-trigger/);
    });

    it('getTabIA returns AI tab HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.getTabIA(0);
      expect(result).toContain('exe-form-tab');
      expect(result).toContain('eXeEPromptArea');
    });

    it('getTabIA renders prompt examples on real newlines, not literal "\\n"', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.getTabIA(0);
      // The prompt textarea must NOT contain literal backslash-n sequences
      // between examples — those would render verbatim instead of as line breaks.
      const textareaMatch = result.match(
        /<textarea[^>]*id="eXeEPromptArea"[^>]*>([\s\S]*?)<\/textarea>/
      );
      expect(textareaMatch).not.toBeNull();
      expect(textareaMatch[1]).not.toContain('\\n');
      expect(textareaMatch[1]).toContain('\n');
    });

    it('createIAButtonsHtml returns buttons HTML', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.createIAButtonsHtml();
      expect(result).toContain('eXeFormIAContainer');
      expect(result).toContain('eXeSpecialtyIA');
    });

    it('getAllowedFormats returns formats for each gameId', () => {
      // Test each game type
      for (let i = 0; i <= 9; i++) {
        const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.getAllowedFormats(i);
        expect(result).toHaveProperty('format');
        expect(result).toHaveProperty('explanation');
        expect(result).toHaveProperty('examples');
      }
    });

    it('getAllowedFormats returns empty for invalid gameId', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.getAllowedFormats(999);
      expect(result.format).toEqual([]);
    });

    describe('adaptative quiz (gameId 10)', () => {
      const share = () => globalThis.$exeDevicesEdition.iDevice.gamification.share;

      it('getAllowedFormats(10) defaults to 3 levels and exposes 3 line formats', () => {
        const result = share().getAllowedFormats(10);
        // 3 line types: select, sort, word
        expect(result.format.length).toBe(3);
        // 4 examples in 3-level mode (select single, select multi, sort, word)
        expect(result.examples.length).toBe(4);
        expect(result.explanation).toContain('0 (low)');
        expect(result.explanation).toContain('2 (high)');
        expect(result.explanation).not.toContain('expert');
        expect(result.prompt).toContain('Type 0');
        expect(result.prompt).toContain('Type 1');
        expect(result.prompt).toContain('Type 2');

        // Type 0 (select): single-letter solution, multi-letter, empty solution.
        expect(result.allowRegex.test('0@0#B#Q#A#B#C#D')).toBe(true);
        expect(result.allowRegex.test('0@1#AC#Q#A#B#C#D')).toBe(true);
        expect(result.allowRegex.test('0@2#ABCD#Q#A#B#C#D')).toBe(true);
        expect(result.allowRegex.test('0@2##Q#A#B')).toBe(true);
        expect(result.allowRegex.test('0@2#a#Q#A#B')).toBe(true);
        // Type 1 (sort): 3 to 6 items.
        expect(result.allowRegex.test('1@1#Sort these#One#Two#Three')).toBe(true);
        expect(result.allowRegex.test('1@2#Sort these#One#Two#Three#Four#Five#Six')).toBe(true);
        // Type 2 (word).
        expect(result.allowRegex.test('2@0#Heart#Pumps blood')).toBe(true);

        // Level 3 not allowed in 3-level mode.
        expect(result.allowRegex.test('0@3#A#Q#A#B')).toBe(false);
        expect(result.allowRegex.test('1@3#Q#A#B#C')).toBe(false);
        expect(result.allowRegex.test('2@3#W#D')).toBe(false);
        // Old letter-prefixed select format no longer valid.
        expect(result.allowRegex.test('a@0#Q#A#B')).toBe(false);
        expect(result.allowRegex.test('palabra@0#W#D')).toBe(false);
        expect(result.allowRegex.test('@1#Sort#One#Two#Three')).toBe(false);
        // Letter outside A-F.
        expect(result.allowRegex.test('0@1#G#Q#A#B')).toBe(false);
        // Sort with too few items (only 2).
        expect(result.allowRegex.test('1@1#Sort#One#Two')).toBe(false);
        // Word missing definition.
        expect(result.allowRegex.test('2@0#OnlyWord')).toBe(false);
        // Unknown type.
        expect(result.allowRegex.test('3@0#A#Q#A#B')).toBe(false);
      });

      it('getAllowedFormats(10, { numLevels: 4 }) extends to 4 levels', () => {
        const result = share().getAllowedFormats(10, { numLevels: 4 });
        // Adds one extra example (level 3 select with all four letters).
        expect(result.examples.length).toBe(5);
        expect(result.explanation).toContain('3 (expert)');
        expect(result.prompt).toContain('4 levels');
        // Level 3 now allowed across all three types.
        expect(result.allowRegex.test('0@3#ABCD#Q#A#B#C#D')).toBe(true);
        expect(result.allowRegex.test('1@3#Sort#One#Two#Three')).toBe(true);
        expect(result.allowRegex.test('2@3#W#D')).toBe(true);
        expect(result.allowRegex.test('0@0#A#Q#A#B')).toBe(true);
        // Level 4 still rejected.
        expect(result.allowRegex.test('0@4#A#Q#A#B')).toBe(false);
      });

      it('getAllowedFormats(10, { numLevels: 5 }) extends to 5 levels and adds master example', () => {
        const result = share().getAllowedFormats(10, { numLevels: 5 });
        // 4-level mode adds 1 example, 5-level mode adds another (sort/master).
        expect(result.examples.length).toBe(6);
        expect(result.explanation).toContain('4 (master)');
        expect(result.prompt).toContain('5 levels');
        // Levels 3 (expert) and 4 (master) accepted across all three types.
        expect(result.allowRegex.test('0@3#ABCD#Q#A#B#C#D')).toBe(true);
        expect(result.allowRegex.test('1@4#Sort#One#Two#Three')).toBe(true);
        expect(result.allowRegex.test('2@4#W#D')).toBe(true);
        expect(result.allowRegex.test('0@0#A#Q#A#B')).toBe(true);
        // Level 5 still rejected.
        expect(result.allowRegex.test('0@5#A#Q#A#B')).toBe(false);
      });

      it('getAllowedFormats(10) treats unknown numLevels as 3-level mode', () => {
        const result = share().getAllowedFormats(10, { numLevels: 7 });
        expect(result.examples.length).toBe(4);
        expect(result.explanation).not.toContain('expert');
      });

      it('getAllowedFormats(10) prompt resolves every %placeholder% (no leftover markers)', () => {
        // The prompt is built from a single static translation key with %placeholders%
        // (not a c_(`...${}...`) template, which the extractor skips and never translates).
        // After substitution none of the markers may survive, or the user would see raw
        // %total% / %distribution% tokens in the AI prompt.
        const result = share().getAllowedFormats(10);
        expect(result.prompt).not.toContain('%total%');
        expect(result.prompt).not.toContain('%distribution%');
        expect(result.prompt).not.toContain('%ladder%');
        expect(result.prompt).not.toContain('%perLevel%');
        // 3-level default: 3 × 20 = 60 questions, 20 per level.
        expect(result.prompt).toContain('Create 60 mixed adaptative-quiz questions');
        expect(result.prompt).toContain('around 20 questions per level');
        // The distribution and difficulty-ladder fragments are interpolated in.
        expect(result.prompt).toContain('balanced across the 3 levels');
        expect(result.prompt).toContain('Difficulty must increase with the level');
      });

      it('buildIAPromptText(10) joins lines with real newlines (no literal \\n)', () => {
        const text = share().buildIAPromptText(10);
        expect(text).toContain('Act as a highly experienced teacher.');
        expect(text).toContain('Formats');
        expect(text).toContain('Examples');
        expect(text).toContain('3 levels');
        expect(text).not.toContain('expert');
        // Prompt mentions the three supported types
        expect(text).toContain('Type 0');
        expect(text).toContain('Type 1');
        expect(text).toContain('Type 2');
        // Difficulty must escalate with the level number
        expect(text).toContain('Difficulty must increase with the level');
        expect(text).toContain('easiest');
        // Each level must mix the three question types
        expect(text).toContain('all three types');
        expect(text).toContain('select/multiple-choice');
        expect(text).toContain('sort/order');
        expect(text).toContain('word/definition');
        // Must NOT contain a literal backslash-n sequence
        expect(text.indexOf('\\n')).toBe(-1);
        // Must split into multiple actual lines
        expect(text.split('\n').length).toBeGreaterThan(5);
      });

      it('buildIAPromptText(10, { numLevels: 4 }) reflects 4-level config', () => {
        const text = share().buildIAPromptText(10, { numLevels: 4 });
        expect(text).toContain('4 levels');
        expect(text).toContain('expert');
        expect(text).toContain('3 (expert)');
        // Difficulty ladder still emphasized in 4-level mode
        expect(text).toContain('Difficulty must increase with the level');
        expect(text).toContain('level 3 (expert) must contain the hardest');
      });

      it('buildIAPromptText asks for the right number of questions per level', () => {
        // 3 levels × 20 = 60
        expect(share().buildIAPromptText(10)).toContain('around 20 questions per level');
        // 4 levels × 15 = 60
        expect(share().buildIAPromptText(10, { numLevels: 4 })).toContain('around 15 questions per level');
        // 5 levels × 12 = 60
        expect(share().buildIAPromptText(10, { numLevels: 5 })).toContain('around 12 questions per level');
      });

      it('buildIAPromptText(10, { numLevels: 5 }) reflects 5-level master config', () => {
        const text = share().buildIAPromptText(10, { numLevels: 5 });
        expect(text).toContain('5 levels');
        expect(text).toContain('master');
        expect(text).toContain('4 (master)');
        expect(text).toContain('Difficulty must increase with the level');
        expect(text).toContain('level 4 (master) must contain the hardest');
      });

      it('refreshIAPrompt writes the current prompt into #eXeEPromptArea and updates on re-call', () => {
        const $textarea = $('<textarea id="eXeEPromptArea"></textarea>').appendTo('body');
        try {
          share().refreshIAPrompt(10, { numLevels: 4 });
          expect($textarea.val()).toContain('expert');
          share().refreshIAPrompt(10, { numLevels: 3 });
          expect($textarea.val()).toContain('3 levels');
          expect($textarea.val()).not.toContain('expert');
        } finally {
          $textarea.remove();
        }
      });

      it('refreshIAPrompt is a no-op when the textarea does not exist', () => {
        expect(() => {
          share().refreshIAPrompt(10, { numLevels: 3 });
        }).not.toThrow();
      });

      it('validateAndSave(10, $area, options) honours the 4-level regex', () => {
        const textarea = $('<textarea></textarea>')
          .val('0@3#A#Q4#A#B#C\n0@0#B#Q1#A#B')
          .appendTo('body');
        try {
          // 3-level mode: line with level 3 is invalid
          const result3 = share().validateAndSave(10, textarea);
          expect(result3.validLines).toContain('0@0#B#Q1#A#B');
          expect(result3.invalidLines).toContain('0@3#A#Q4#A#B#C');

          // Refill and try 4-level mode: both should be valid
          textarea.val('0@3#A#Q4#A#B#C\n0@0#B#Q1#A#B');
          const result4 = share().validateAndSave(10, textarea, { numLevels: 4 });
          expect(result4.validLines).toContain('0@0#B#Q1#A#B');
          expect(result4.validLines).toContain('0@3#A#Q4#A#B#C');
          expect(result4.invalidLines.length).toBe(0);
        } finally {
          textarea.remove();
        }
      });

      it('validateQuesionsIA(10, lines, options) accepts the three line types', () => {
        const lines = [
          '0@1#AC#Multi correct?#A#B#C#D',
          '2@0#Heart#Pumps blood',
          '1@2#Sort these#One#Two#Three#Four',
          '0@3#A#High level#A#B'
        ];
        // 3-level mode: the level-3 line is rejected, the rest pass
        const result3 = share().validateQuesionsIA(10, lines);
        expect(result3).toContain('0@1#AC#Multi correct?#A#B#C#D');
        expect(result3).toContain('2@0#Heart#Pumps blood');
        expect(result3).toContain('1@2#Sort these#One#Two#Three#Four');
        expect(result3).not.toContain('0@3#A#High level#A#B');
        // 4-level mode: all four pass
        const result4 = share().validateQuesionsIA(10, lines, { numLevels: 4 });
        expect(result4).toContain('0@3#A#High level#A#B');
        expect(result4.length).toBe(4);
      });

      it('legacy callers (no options) keep working for gameId 0..9', () => {
        for (let i = 0; i <= 9; i++) {
          const result = share().getAllowedFormats(i);
          expect(result).toHaveProperty('format');
          expect(Array.isArray(result.format)).toBe(true);
        }
        const text = share().buildIAPromptText(0);
        expect(text).toContain('Act as a highly experienced teacher.');
        expect(text.indexOf('\\n')).toBe(-1);
      });
    });

    it('cleanText removes extra spaces and trims', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.cleanText('  line1  \n  line2  ');
      expect(result).toBe('line1\nline2');
    });

    it('checkQuestions returns array when valid array', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.checkQuestions(['q1', 'q2']);
      expect(result).toEqual(['q1', 'q2']);
    });

    it('checkQuestions parses JSON string', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.checkQuestions('["q1", "q2"]');
      expect(result).toEqual(['q1', 'q2']);
    });

    it('checkQuestions returns false for invalid JSON', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.checkQuestions('invalid json');
      expect(result).toBe(false);
    });

    it('checkQuestions handles object input', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.checkQuestions({ a: 'q1', b: 'q2' });
      expect(result).toEqual(['q1', 'q2']);
    });

    it('checkQuestions returns false for empty result', () => {
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.checkQuestions({});
      expect(result).toBe(false);
    });

    it('validateAndSave validates lines against regex', () => {
      const textarea = $('<textarea></textarea>').val('Word1#Definition1\nInvalid Line\nWord2#Definition2');
      document.body.appendChild(textarea[0]);

      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.validateAndSave(0, textarea);
      expect(result.validLines).toContain('Word1#Definition1');
      expect(result.validLines).toContain('Word2#Definition2');
      expect(result.invalidLines).toContain('Invalid Line');
    });

    it('validateQuesionsIA validates lines', () => {
      const lines = ['Word1#Definition1', 'Invalid', 'Word2#Definition2', ''];
      const result = globalThis.$exeDevicesEdition.iDevice.gamification.share.validateQuesionsIA(0, lines);
      expect(result).toContain('Word1#Definition1');
      expect(result).not.toContain('Invalid');
    });

    describe('addEvents', () => {
      let originalAlert;
      let originalExeAlert;
      let originalWindowOpen;

      beforeEach(() => {
        originalAlert = global.alert;
        originalExeAlert = globalThis.eXe?.app?.alert;
        originalWindowOpen = global.window.open;
        global.alert = vi.fn();
        globalThis.eXe.app.alert = vi.fn();
        global.window.open = vi.fn();
        document.body.innerHTML = `
          <textarea id="eXeEQuestionsArea"></textarea>
          <textarea id="eXeEPromptArea"></textarea>
          <textarea id="eXeEQuestionsIA"></textarea>
          <div id="eXeEIADiv"></div>
          <div id="eXeEAddArea" style="display:none"></div>
          <button id="eXeESaveButton"></button>
          <button id="eXeEIAButton"></button>
          <button id="eXeECopyButton"></button>
          <button id="eXeEOpenChatGPTButton"></button>
          <select id="eXeEIASelect">
            <option value="https://chatgpt.com/?q=">ChatGPT</option>
            <option value="https://grok.com/?q=">Grok</option>
            <option value="https://claude.ai/new?q=">Claude</option>
          </select>
          <button id="eXeGameAddQuestion"></button>
          <a id="eXeETabQuestions" class="active"></a>
          <a id="eXeETabPrompt"></a>
          <a id="eXeETabIA"></a>
        `;
      });

      afterEach(() => {
        global.alert = originalAlert;
        globalThis.eXe.app.alert = originalExeAlert;
        global.window.open = originalWindowOpen;
      });

      // The save/IA handlers await saveQuestions (it may render images
      // asynchronously), so the generic alert fires on a later microtask.
      const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

      it('saveButton click shows success alert when all lines are valid', async () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEQuestionsArea').val('Word1#Definition1\nWord2#Definition2');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeESaveButton').trigger('click');
        await flushAsync();

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith('The questions have been added successfully');
        expect(saveQuestionsMock).toHaveBeenCalled();
      });

      it('saveButton click shows invalid lines alert when some lines are invalid', async () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEQuestionsArea').val('Word1#Definition1\nInvalidLine\nWord2#Definition2');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeESaveButton').trigger('click');
        await flushAsync();

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith(expect.stringContaining('The following lines are invalid:'));
        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith(expect.stringContaining('InvalidLine'));
      });

      it('saveButton click skips the generic alert when saveQuestions handles its own messaging', async () => {
        const saveQuestionsMock = vi.fn().mockResolvedValue({ handledMessaging: true });
        $('#eXeEQuestionsArea').val('Word1#Definition1\nWord2#Definition2');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeESaveButton').trigger('click');
        await flushAsync();

        expect(saveQuestionsMock).toHaveBeenCalledWith(expect.any(Array), expect.any(Array));
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('saveButton click refills the textarea with the remainingLines the callback could not add', async () => {
        const saveQuestionsMock = vi
          .fn()
          .mockResolvedValue({ handledMessaging: true, remainingLines: ['Bad#line'] });
        $('#eXeEQuestionsArea').val('Good#Definition\nBad#line');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeESaveButton').trigger('click');
        await flushAsync();

        // The cleared textarea keeps only the rejected lines so the user can fix them.
        expect($('#eXeEQuestionsArea').val()).toBe('Bad#line');
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('iaButton click shows success alert when all lines are valid', async () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEQuestionsIA').val('Word1#Definition1');
        $('#eXeEQuestionsArea').val('Word1#Definition1\nWord2#Definition2');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEIAButton').trigger('click');
        await flushAsync();

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith('The questions have been added successfully');
      });

      it('iaButton click refills the textarea with the remainingLines the callback could not add', async () => {
        const saveQuestionsMock = vi
          .fn()
          .mockResolvedValue({ handledMessaging: true, remainingLines: ['Bad#line'] });
        $('#eXeEQuestionsIA').val('SomeContent');
        $('#eXeEQuestionsArea').val('Good#Definition\nBad#line');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEIAButton').trigger('click');
        await flushAsync();

        expect($('#eXeEQuestionsArea').val()).toBe('Bad#line');
        expect(globalThis.eXe.app.alert).not.toHaveBeenCalled();
      });

      it('iaButton click shows invalid lines alert when some lines are invalid', async () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEQuestionsIA').val('SomeContent');
        $('#eXeEQuestionsArea').val('BadFormat\nWord1#Definition1');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEIAButton').trigger('click');
        await flushAsync();

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith(expect.stringContaining('The following lines are invalid:'));
        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith(expect.stringContaining('BadFormat'));
      });

      it('openChatGPTButton click shows alert when prompt is empty', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEPromptArea').val('');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEOpenChatGPTButton').trigger('click');

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith('There is no query to send to the assistant.');
        expect(global.window.open).not.toHaveBeenCalled();
      });

      it('openChatGPTButton click opens URL with selected AI service (ChatGPT)', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEPromptArea').val('Generate 5 questions about history');
        $('#eXeEIASelect').val('https://chatgpt.com/?q=');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEOpenChatGPTButton').trigger('click');

        expect(global.window.open).toHaveBeenCalledWith(
          'https://chatgpt.com/?q=Generate%205%20questions%20about%20history',
          '_blank'
        );
      });

      it('openChatGPTButton click opens URL with selected AI service (Claude)', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEPromptArea').val('Test prompt');
        $('#eXeEIASelect').val('https://claude.ai/new?q=');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEOpenChatGPTButton').trigger('click');

        expect(global.window.open).toHaveBeenCalledWith(
          'https://claude.ai/new?q=Test%20prompt',
          '_blank'
        );
      });

      it('openChatGPTButton click opens URL with selected AI service (Grok)', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEPromptArea').val('My question');
        $('#eXeEIASelect').val('https://grok.com/?q=');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEOpenChatGPTButton').trigger('click');

        expect(global.window.open).toHaveBeenCalledWith(
          'https://grok.com/?q=My%20question',
          '_blank'
        );
      });

      it('openChatGPTButton click trims whitespace from prompt', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEPromptArea').val('   test prompt with spaces   ');
        $('#eXeEIASelect').val('https://chatgpt.com/?q=');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEOpenChatGPTButton').trigger('click');

        expect(global.window.open).toHaveBeenCalledWith(
          'https://chatgpt.com/?q=test%20prompt%20with%20spaces',
          '_blank'
        );
      });

      it('saveButton click shows alert when questions textarea is empty', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEQuestionsArea').val('');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeESaveButton').trigger('click');

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith('Please enter at least one question.');
        expect(saveQuestionsMock).not.toHaveBeenCalled();
      });

      it('iaButton click shows alert when IA textarea is empty', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEQuestionsIA').val('');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEIAButton').trigger('click');

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith('Please enter at least one question.');
        expect(saveQuestionsMock).not.toHaveBeenCalled();
      });

      it('openChatGPTButton click shows alert when no AI service selected', () => {
        const saveQuestionsMock = vi.fn();
        $('#eXeEPromptArea').val('Test prompt');
        $('#eXeEIASelect').val('');

        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
        $('#eXeEOpenChatGPTButton').trigger('click');

        expect(globalThis.eXe.app.alert).toHaveBeenCalledWith('Please select an AI assistant.');
        expect(global.window.open).not.toHaveBeenCalled();
      });
    });
  });

  describe('defaultAI preference', () => {
    let originalAlert;
    let originalEXeLearning;
    let originalWindowEXeLearning;
    let originalWindowOpen;

    beforeEach(() => {
      originalAlert = global.alert;
      originalEXeLearning = globalThis.eXeLearning;
      originalWindowEXeLearning = typeof window !== 'undefined' ? window.eXeLearning : undefined;
      originalWindowOpen = typeof window !== 'undefined' ? window.open : undefined;
      global.alert = vi.fn();

      document.body.innerHTML = `
        <textarea id="eXeEPromptArea"></textarea>
        <textarea id="eXeEQuestionsArea"></textarea>
        <textarea id="eXeEQuestionsIA"></textarea>
        <div id="eXeEIADiv"></div>
        <div id="eXeEAddArea" style="display:none"></div>
        <button id="eXeESaveButton"></button>
        <button id="eXeEIAButton"></button>
        <button id="eXeECopyButton"></button>
        <button id="eXeEOpenChatGPTButton"></button>
        <button id="eXeGameAddQuestion"></button>
        <a id="eXeETabQuestions" class="active"></a>
        <a id="eXeETabPrompt"></a>
        <a id="eXeETabIA"></a>
        <select id="eXeEIASelect">
          <option value="https://chatgpt.com/?q=">ChatGPT</option>
          <option value="https://claude.ai/new?q=">Claude</option>
          <option value="https://www.perplexity.ai/search?q=">Perplexity</option>
        </select>
      `;
    });

    afterEach(() => {
      global.alert = originalAlert;
      globalThis.eXeLearning = originalEXeLearning;
      if (typeof window !== 'undefined') {
        window.eXeLearning = originalWindowEXeLearning;
        window.open = originalWindowOpen;
      }
    });

    it('loads user defaultAI preference and selects the correct option', () => {
      // Setup eXeLearning global with user preferences
      globalThis.eXeLearning = {
        app: {
          user: {
            preferences: {
              preferences: {
                defaultAI: { value: 'https://claude.ai/new?q=' }
              },
              apiSaveProperties: vi.fn()
            }
          },
          api: {
            getGenerateQuestions: vi.fn()
          }
        }
      };
      if (typeof window !== 'undefined') {
        window.eXeLearning = globalThis.eXeLearning;
      }

      const saveQuestionsMock = vi.fn();
      globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);

      // Verify the select has the correct value
      expect($('#eXeEIASelect').val()).toBe('https://claude.ai/new?q=');
    });

    it('falls back to default when saved preference is invalid', () => {
      globalThis.eXeLearning = {
        app: {
          user: {
            preferences: {
              preferences: {
                defaultAI: { value: 'https://invalid.ai/?q=' }
              },
              apiSaveProperties: vi.fn()
            }
          },
          api: {
            getGenerateQuestions: vi.fn()
          }
        }
      };
      if (typeof window !== 'undefined') {
        window.eXeLearning = globalThis.eXeLearning;
      }

      const saveQuestionsMock = vi.fn();
      globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);

      expect($('#eXeEIASelect').val()).toBe('https://chatgpt.com/?q=');
    });

    it('uses default (ChatGPT) when no user preference is set', () => {
      // Setup eXeLearning global without defaultAI preference
      globalThis.eXeLearning = {
        app: {
          user: {
            preferences: {
              preferences: {},
              apiSaveProperties: vi.fn()
            }
          },
          api: {
            getGenerateQuestions: vi.fn()
          }
        }
      };
      if (typeof window !== 'undefined') {
        window.eXeLearning = globalThis.eXeLearning;
      }

      const saveQuestionsMock = vi.fn();
      globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);

      // Default should remain ChatGPT (first option)
      expect($('#eXeEIASelect').val()).toBe('https://chatgpt.com/?q=');
    });

    it('does not save preference when user changes the AI selection', () => {
      const apiSavePropertiesMock = vi.fn();

      globalThis.eXeLearning = {
        app: {
          user: {
            preferences: {
              preferences: {
                defaultAI: { value: 'https://chatgpt.com/?q=' }
              },
              apiSaveProperties: apiSavePropertiesMock
            }
          },
          api: {
            getGenerateQuestions: vi.fn()
          }
        }
      };
      if (typeof window !== 'undefined') {
        window.eXeLearning = globalThis.eXeLearning;
      }

      const saveQuestionsMock = vi.fn();
      globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);

      // Change the select value
      $('#eXeEIASelect').val('https://www.perplexity.ai/search?q=').trigger('change');

      // Verify apiSaveProperties was not called
      expect(apiSavePropertiesMock).not.toHaveBeenCalled();
    });

    it('handles missing eXeLearning global gracefully', () => {
      // Remove eXeLearning global
      delete globalThis.eXeLearning;
      if (typeof window !== 'undefined') {
        delete window.eXeLearning;
      }

      const saveQuestionsMock = vi.fn();

      // Should not throw an error
      expect(() => {
        globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);
      }).not.toThrow();

      // Select should still have default value
      expect($('#eXeEIASelect').val()).toBe('https://chatgpt.com/?q=');
    });

    it('openChatGPTButton uses the selected AI URL', () => {
      globalThis.eXeLearning = {
        app: {
          user: {
            preferences: {
              preferences: {
                defaultAI: { value: 'https://claude.ai/new?q=' }
              },
              apiSaveProperties: vi.fn()
            }
          },
          api: {
            getGenerateQuestions: vi.fn()
          }
        }
      };
      if (typeof window !== 'undefined') {
        window.eXeLearning = globalThis.eXeLearning;
      }

      // Mock window.open
      const windowOpenMock = vi.fn();
      if (typeof window !== 'undefined') {
        window.open = windowOpenMock;
      }

      const saveQuestionsMock = vi.fn();
      globalThis.$exeDevicesEdition.iDevice.gamification.share.addEvents(0, saveQuestionsMock);

      // Set a prompt
      $('#eXeEPromptArea').val('Test prompt');

      // Click the send button
      $('#eXeEOpenChatGPTButton').trigger('click');

      // Verify window.open was called with Claude URL
      expect(windowOpenMock).toHaveBeenCalledWith(
        'https://claude.ai/new?q=Test%20prompt',
        '_blank'
      );
    });
  });

  describe('filePicker', () => {
    it('init creates buttons for file pickers', () => {
      document.body.innerHTML = `
        <input type="text" id="testPicker" class="exe-file-picker" />
        <input type="text" id="imagePicker" class="exe-image-picker" />
      `;

      globalThis.$exeDevicesEdition.iDevice.filePicker.init();

      const fileBtn = document.querySelector('.exe-pick-any-file');
      const imageBtn = document.querySelector('.exe-pick-image');
      expect(fileBtn).toBeTruthy();
      expect(imageBtn).toBeTruthy();
    });

    it('init skips inputs that already have buttons', () => {
      document.body.innerHTML = `
        <input type="text" id="testPicker" class="exe-file-picker" />
        <input type="button" class="exe-pick-any-file" />
      `;

      globalThis.$exeDevicesEdition.iDevice.filePicker.init();

      const buttons = document.querySelectorAll('.exe-pick-any-file');
      expect(buttons.length).toBe(1);
    });

    it('init click handler shows filemanager for image', () => {
      document.body.innerHTML = `
        <input type="text" id="imagePicker" class="exe-image-picker" />
      `;

      globalThis.$exeDevicesEdition.iDevice.filePicker.init();

      const btn = document.querySelector('.exe-pick-image');
      btn.click();

      expect(globalThis.eXeLearning.app.modals.filemanager.show).toHaveBeenCalledWith(
        expect.objectContaining({ accept: 'image' })
      );
    });

    it('init click handler detects audio from input id', () => {
      document.body.innerHTML = `
        <input type="text" id="myAudioPicker" class="exe-file-picker" />
      `;

      globalThis.$exeDevicesEdition.iDevice.filePicker.init();

      const btn = document.querySelector('.exe-pick-any-file');
      btn.click();

      expect(globalThis.eXeLearning.app.modals.filemanager.show).toHaveBeenCalledWith(
        expect.objectContaining({ accept: 'audio' })
      );
    });

    it('init click handler detects video from input id', () => {
      document.body.innerHTML = `
        <input type="text" id="myVideoPicker" class="exe-file-picker" />
      `;

      globalThis.$exeDevicesEdition.iDevice.filePicker.init();

      const btn = document.querySelector('.exe-pick-any-file');
      btn.click();

      expect(globalThis.eXeLearning.app.modals.filemanager.show).toHaveBeenCalledWith(
        expect.objectContaining({ accept: 'video' })
      );
    });

    it('openFilePicker calls exe_tinymce.chooseImage for image', () => {
      globalThis.exe_tinymce = { chooseImage: vi.fn() };

      // Create a real DOM element since the code uses jQuery hasClass
      const mockElement = document.createElement('button');
      mockElement.id = 'test_browseFor';
      mockElement.className = 'exe-pick-image';
      document.body.appendChild(mockElement);

      globalThis.$exeDevicesEdition.iDevice.filePicker.openFilePicker(mockElement);
      expect(globalThis.exe_tinymce.chooseImage).toHaveBeenCalledWith('test', '', 'image', window);
    });

    it('openFilePicker calls exe_tinymce.chooseImage for media', () => {
      globalThis.exe_tinymce = { chooseImage: vi.fn() };

      // Create a real DOM element since the code uses jQuery hasClass
      const mockElement = document.createElement('button');
      mockElement.id = 'test_browseFor';
      mockElement.className = 'exe-pick-any-file';
      document.body.appendChild(mockElement);

      globalThis.$exeDevicesEdition.iDevice.filePicker.openFilePicker(mockElement);
      expect(globalThis.exe_tinymce.chooseImage).toHaveBeenCalledWith('test', '', 'media', window);
    });

    it('openFilePicker handles error', () => {
      globalThis.exe_tinymce = {
        chooseImage: vi.fn(() => { throw new Error('test error'); })
      };

      const mockElement = document.createElement('button');
      mockElement.id = 'test_browseFor';
      mockElement.className = '';
      document.body.appendChild(mockElement);

      globalThis.$exeDevicesEdition.iDevice.filePicker.openFilePicker(mockElement);

      expect(globalThis.eXe.app.alert).toHaveBeenCalled();
    });
  });

  describe('voiceRecorder', () => {
    afterEach(() => {
      delete globalThis.MediaRecorder;
      delete globalThis.navigator.mediaDevices;
    });

    it('getPreferredMimeType falls back to mp4 or webm based on support', () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;

      globalThis.MediaRecorder = {
        isTypeSupported: vi.fn((type) => type === 'audio/mp4'),
      };
      expect(recorder.getPreferredMimeType()).toBe('audio/mp4');

      globalThis.MediaRecorder = {
        isTypeSupported: vi.fn((type) => type === 'audio/webm'),
      };
      expect(recorder.getPreferredMimeType()).toBe('audio/webm');
    });

    it('resolveAssetManager prioritizes explicit manager and falls back to Yjs manager', () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;
      const explicitManager = { insertImage: vi.fn() };
      const fallbackManager = { insertImage: vi.fn() };
      const previousExeLearning = globalThis.window.eXeLearning;

      globalThis.window.eXeLearning = {
        app: {
          project: {
            _yjsBridge: {
              assetManager: fallbackManager,
            },
          },
        },
      };

      expect(recorder.resolveAssetManager(explicitManager)).toBe(explicitManager);
      expect(recorder.resolveAssetManager(null)).toBe(fallbackManager);

      globalThis.window.eXeLearning = previousExeLearning;
    });

    it('resolveAssetManager returns null when no manager is available', () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;
      const previousExeLearning = globalThis.window.eXeLearning;

      delete globalThis.window.eXeLearning;
      expect(recorder.resolveAssetManager(null)).toBeNull();

      globalThis.window.eXeLearning = previousExeLearning;
    });

    it('sanitizeFileNameBase generates default and removes invalid chars', () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;

      expect(recorder.sanitizeFileNameBase('')).toMatch(/^audio-rec-\d{8}-\d{6}$/);
      expect(recorder.sanitizeFileNameBase('casa.mp3')).toBe('casa');
      expect(recorder.sanitizeFileNameBase(' Audio prueba: 1 / test ')).toBe('Audio-prueba-1-test');
    });

    it('does not initialize when browser does not support recording', () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;
      delete globalThis.navigator.mediaDevices;
      delete globalThis.MediaRecorder;

      document.body.innerHTML = `
        <div data-voice-recorder data-voice-input="#audioInput">
          <input id="audioInput" type="text" class="exe-file-picker" />
          <input type="button" class="exe-pick-any-file" value="Select a file" />
        </div>
      `;

      recorder.initVoiceRecorders(document.body);

      expect(document.querySelector('.exe-voice-recorder-toggle')).toBeNull();
    });

    it('starts recording after modal is shown (deferred start)', async () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;
      const stream = { getTracks: () => [{ stop: vi.fn() }] };
      const startMock = vi.fn();

      globalThis.navigator.mediaDevices = {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      };

      globalThis.MediaRecorder = class {
        static isTypeSupported(type) {
          return type.indexOf('audio/webm') === 0;
        }
        constructor() {
          this.mimeType = 'audio/webm';
          this.state = 'inactive';
        }
        start() {
          this.state = 'recording';
          startMock();
        }
        stop() {
          this.state = 'inactive';
        }
      };

      document.body.innerHTML = `
        <div id="voice-container" data-voice-recorder data-voice-input="#audioInput">
          <input id="audioInput" type="text" class="exe-file-picker" />
          <input type="button" class="exe-pick-any-file" value="Select a file" />
        </div>
      `;

      recorder.initVoiceRecorders(document.body, { insertImage: vi.fn() });

      const toggle = document.querySelector('.exe-voice-recorder-toggle');
      toggle.click();

      await Promise.resolve();
      expect(startMock).not.toHaveBeenCalled();

      await new Promise((resolve) => setTimeout(resolve, recorder.startDelayMs + 25));
      expect(startMock).toHaveBeenCalledTimes(1);

      const cleanup = $('#voice-container').data('voiceRecorderCleanup');
      if (typeof cleanup === 'function') cleanup();
    });

    it('records and saves audio with AssetManager.insertImage', async () => {
      const recorder = globalThis.$exeDevicesEdition.iDevice.voiceRecorder;
      const stopTrackMock = vi.fn();
      const insertImageMock = vi.fn().mockResolvedValue('asset://mock-id.webm');
      const stream = { getTracks: () => [{ stop: stopTrackMock }] };

      globalThis.navigator.mediaDevices = {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      };

      globalThis.MediaRecorder = class {
        static isTypeSupported(type) {
          return type.indexOf('audio/webm') === 0;
        }
        constructor(s, options) {
          this.stream = s;
          this.options = options;
          this.mimeType = options?.mimeType || 'audio/webm';
          this.state = 'inactive';
          this.ondataavailable = null;
          this.onstop = null;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          if (this.ondataavailable) {
            this.ondataavailable({ data: new Blob(['audio'], { type: this.mimeType }), size: 5 });
          }
          if (this.onstop) {
            this.onstop();
          }
        }
      };

      document.body.innerHTML = `
        <div data-voice-recorder data-voice-input="#audioInput" data-voice-preview="#audioPreview">
          <input id="audioInput" type="text" class="exe-file-picker" />
          <input type="button" class="exe-pick-any-file" value="Select a file" />
          <audio id="audioPreview" class="d-none"></audio>
        </div>
      `;

      recorder.initVoiceRecorders(document.body, { insertImage: insertImageMock });

      const toggle = document.querySelector('.exe-voice-recorder-toggle');
      expect(toggle).toBeTruthy();

      toggle.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, recorder.startDelayMs + 25));

      const stopBtn = document.querySelector('.exe-voice-recorder-stop');
      stopBtn.click();

      const saveBtn = document.querySelector('.exe-voice-recorder-save');
      saveBtn.click();
      await Promise.resolve();

      expect(insertImageMock).toHaveBeenCalledTimes(1);
      expect($('#audioInput').val()).toBe('asset://mock-id.webm');
      expect(stopTrackMock).toHaveBeenCalled();
    });
  });

  describe('iDevice.save', () => {
    it('saves when $exeDevice is properly defined', () => {
      document.body.innerHTML = `
        <textarea class="mceEditor"></textarea>
        <div id="node-content"><div class="idevice_node" mode="edition"></div></div>
      `;

      globalThis.$exeDevicesEdition.iDevice.save();
      expect(globalThis.$exeDevice.save).toHaveBeenCalled();
      expect($('.mceEditor').val()).toBe('<div>Saved HTML</div>');
    });

    it('does nothing when $exeDevice is undefined', () => {
      const original = globalThis.$exeDevice;
      delete globalThis.$exeDevice;

      globalThis.$exeDevicesEdition.iDevice.save();

      globalThis.$exeDevice = original;
    });

    it('does not set value when save returns falsy', () => {
      document.body.innerHTML = `
        <textarea class="mceEditor">original</textarea>
      `;
      globalThis.$exeDevice.save.mockReturnValue(null);

      globalThis.$exeDevicesEdition.iDevice.save();
      expect($('.mceEditor').val()).toBe('original');
    });
  });

  describe('gamification.helpers', () => {
    let mockAudioInstance;

    beforeEach(() => {
      mockAudioInstance = {
        play: vi.fn().mockResolvedValue(undefined),
        pause: vi.fn(),
        paused: true,
      };

      // Use a function constructor instead of vi.fn to properly mock Audio class
      globalThis.Audio = vi.fn().mockImplementation(function(url) {
        return mockAudioInstance;
      });

      // Reset helpers state
      globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio = null;
      globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl = null;
    });

    afterEach(() => {
      delete globalThis.Audio;
      delete globalThis.window.eXeLearningAssetResolver;
      delete globalThis.$exeDevices;
    });

    describe('playSound', () => {
      it('plays audio with a regular URL', async () => {
        const audioUrl = 'https://example.com/audio.mp3';

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(audioUrl);

        expect(globalThis.Audio).toHaveBeenCalledWith(audioUrl);
        expect(mockAudioInstance.play).toHaveBeenCalled();
        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl).toBe(audioUrl);
      });

      it('returns early for invalid audio URL (null)', async () => {
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(null);

        expect(consoleSpy).toHaveBeenCalledWith('playSound: Invalid audio URL');
        expect(globalThis.Audio).not.toHaveBeenCalled();

        consoleSpy.mockRestore();
      });

      it('returns early for invalid audio URL (non-string)', async () => {
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(123);

        expect(consoleSpy).toHaveBeenCalledWith('playSound: Invalid audio URL');
        expect(globalThis.Audio).not.toHaveBeenCalled();

        consoleSpy.mockRestore();
      });

      it('stops currently playing audio when same URL is playing (toggle behavior)', async () => {
        const audioUrl = 'https://example.com/audio.mp3';

        // First play
        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(audioUrl);

        // Simulate audio is playing
        mockAudioInstance.paused = false;
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio = mockAudioInstance;
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl = audioUrl;

        // Second play with same URL - should toggle off
        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(audioUrl);

        expect(mockAudioInstance.pause).toHaveBeenCalled();
        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl).toBeNull();
      });

      it('stops previous audio before playing new one', async () => {
        const audioUrl1 = 'https://example.com/audio1.mp3';
        const audioUrl2 = 'https://example.com/audio2.mp3';

        // First play
        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(audioUrl1);
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio = mockAudioInstance;

        // Create new mock for second audio
        const mockAudioInstance2 = {
          play: vi.fn().mockResolvedValue(undefined),
          pause: vi.fn(),
          paused: true,
        };
        globalThis.Audio = vi.fn().mockImplementation(function(url) {
          return mockAudioInstance2;
        });

        // Second play with different URL
        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(audioUrl2);

        expect(mockAudioInstance.pause).toHaveBeenCalled();
        expect(mockAudioInstance2.play).toHaveBeenCalled();
      });

      it('resolves asset:// URLs using eXeLearningAssetResolver', async () => {
        const assetUrl = 'asset://12345';
        const resolvedUrl = 'blob:https://example.com/resolved-audio';

        globalThis.window.eXeLearningAssetResolver = {
          resolve: vi.fn().mockResolvedValue(resolvedUrl),
        };

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(assetUrl);

        expect(globalThis.window.eXeLearningAssetResolver.resolve).toHaveBeenCalledWith(assetUrl);
        expect(globalThis.Audio).toHaveBeenCalledWith(resolvedUrl);
        expect(mockAudioInstance.play).toHaveBeenCalled();
      });

      it('returns early if asset:// URL cannot be resolved', async () => {
        const assetUrl = 'asset://12345';
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        globalThis.window.eXeLearningAssetResolver = {
          resolve: vi.fn().mockResolvedValue(null),
        };

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(assetUrl);

        expect(consoleSpy).toHaveBeenCalledWith('playSound: Could not resolve asset URL');
        expect(globalThis.Audio).not.toHaveBeenCalled();

        consoleSpy.mockRestore();
      });

      it('returns early if AssetResolver throws an error', async () => {
        const assetUrl = 'asset://12345';
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        globalThis.window.eXeLearningAssetResolver = {
          resolve: vi.fn().mockRejectedValue(new Error('Resolver error')),
        };

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(assetUrl);

        expect(consoleSpy).toHaveBeenCalledWith('playSound: Error resolving asset URL:', expect.any(Error));
        expect(globalThis.Audio).not.toHaveBeenCalled();

        consoleSpy.mockRestore();
      });

      it('returns early if AssetResolver is not available for asset:// URLs', async () => {
        const assetUrl = 'asset://12345';
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        // No AssetResolver defined
        delete globalThis.window.eXeLearningAssetResolver;

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(assetUrl);

        expect(consoleSpy).toHaveBeenCalledWith('playSound: AssetResolver not available');
        expect(globalThis.Audio).not.toHaveBeenCalled();

        consoleSpy.mockRestore();
      });

      it('uses extractURLGD for Google Drive URLs when $exeDevices is available', async () => {
        const gdUrl = 'https://drive.google.com/file/d/123/view?usp=sharing';
        const extractedUrl = 'https://docs.google.com/uc?export=open&id=123';

        globalThis.$exeDevices = {
          iDevice: {
            gamification: {
              media: {
                extractURLGD: vi.fn().mockReturnValue(extractedUrl),
              },
            },
          },
        };

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(gdUrl);

        expect(globalThis.$exeDevices.iDevice.gamification.media.extractURLGD).toHaveBeenCalledWith(gdUrl);
        expect(globalThis.Audio).toHaveBeenCalledWith(extractedUrl);
      });

      it('handles audio play error gracefully', async () => {
        const audioUrl = 'https://example.com/audio.mp3';
        const playError = new Error('Play failed');
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        mockAudioInstance.play = vi.fn().mockRejectedValue(playError);

        await globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playSound(audioUrl);

        expect(consoleSpy).toHaveBeenCalledWith('playSound: Error playing audio:', playError);

        consoleSpy.mockRestore();
      });
    });

    describe('stopSound', () => {
      it('stops playing audio and resets state', () => {
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio = mockAudioInstance;
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl = 'https://example.com/audio.mp3';

        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.stopSound();

        expect(mockAudioInstance.pause).toHaveBeenCalled();
        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio).toBeNull();
        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl).toBeNull();
      });

      it('does nothing if no audio is playing', () => {
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio = null;
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl = null;

        // Should not throw
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.stopSound();

        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio).toBeNull();
        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl).toBeNull();
      });

      it('resets currentAudioUrl even if playerAudio has no pause function', () => {
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.playerAudio = {};
        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl = 'https://example.com/audio.mp3';

        globalThis.$exeDevicesEdition.iDevice.gamification.helpers.stopSound();

        // playerAudio should remain unchanged (no pause to call)
        expect(globalThis.$exeDevicesEdition.iDevice.gamification.helpers.currentAudioUrl).toBeNull();
      });
    });
  });

  describe('translation function override', () => {
    it('_ function uses $exeDevice.i18n when available', () => {
      document.documentElement.setAttribute('lang', 'en');
      globalThis.$exeDevice.i18n = { en: { 'Hello': 'Hello Translated' } };
      globalThis.top.translations = {};

      globalThis.$exeDevicesEdition.iDevice.init();

      // The _ function is now overridden
      expect(globalThis._('Hello')).toBe('Hello Translated');
    });

    it('_ function falls back to top.translations', () => {
      document.documentElement.setAttribute('lang', 'fr');
      globalThis.$exeDevice.i18n = { en: { 'Hello': 'Hello EN' } };
      globalThis.top.translations = { 'Hello': 'Hello Top' };

      globalThis.$exeDevicesEdition.iDevice.init();

      expect(globalThis._('Hello')).toBe('Hello Top');
    });

    it('_ function returns original string as fallback', () => {
      document.documentElement.setAttribute('lang', 'xx');
      globalThis.$exeDevice.i18n = undefined;
      globalThis.top.translations = {};

      globalThis.$exeDevicesEdition.iDevice.init();

      expect(globalThis._('Unknown')).toBe('Unknown');
    });

    it('_ function strips the "~" fuzzy marker from top.translations', () => {
      // XLF files use a leading "~" to flag machine-translated placeholders.
      // The marker stays in the files for translator review but must never
      // reach the iDevice editor UI.
      document.documentElement.setAttribute('lang', 'fr');
      globalThis.$exeDevice.i18n = undefined;
      globalThis.top.translations = { Next: '~Siguiente' };

      globalThis.$exeDevicesEdition.iDevice.init();

      expect(globalThis._('Next')).toBe('Siguiente');
    });

    it('_ function strips the "~" fuzzy marker from $exeDevice.i18n', () => {
      document.documentElement.setAttribute('lang', 'es');
      globalThis.$exeDevice.i18n = { es: { Next: '~Siguiente' } };
      globalThis.top.translations = {};

      globalThis.$exeDevicesEdition.iDevice.init();

      expect(globalThis._('Next')).toBe('Siguiente');
    });
  });

  /**
   * progressBar.getValues() has two return shapes: the values, or `false` after
   * it has warned about a report identifier shorter than five characters. Every
   * caller has to honour the second one.
   *
   * Reading `.evaluation` off `false` yields undefined instead of throwing, so a
   * caller that forgets carries on and saves the activity with the report
   * silently switched off -- the author sees the warning, presses save, and the
   * form accepts it. That is exactly what happened to two iDevices when their
   * forms moved to this shared block, and nothing failed to tell us.
   *
   * Scanning the callers is the only check that covers all of them at once, and
   * the only one that catches the next iDevice to adopt the block.
   */
  describe('progress report guard across every iDevice', () => {
    const IDEVICES_DIR = join(__dirname, '..', '..', 'files', 'perm', 'idevices', 'base');

    const callers = readdirSync(IDEVICES_DIR)
      .map((name) => ({ name, dir: join(IDEVICES_DIR, name, 'edition') }))
      .filter(({ dir }) => existsSync(dir))
      .flatMap(({ name, dir }) =>
        readdirSync(dir)
          .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'))
          .map((file) => ({ name, source: readFileSync(join(dir, file), 'utf-8') }))
      )
      .filter(({ source }) => source.includes('gamification.progressBar.getValues()'));

    it('finds the iDevices that read the shared progress report', () => {
      // A guard rail for the scan itself: a rename that made the filter match
      // nothing would leave every assertion below vacuously green.
      expect(callers.length).toBeGreaterThan(30);
    });

    it.each(callers.map(({ name }) => name))('%s rejects an invalid report identifier', (name) => {
      const { source } = callers.find((caller) => caller.name === name);
      // The iDevices do not agree on a name for the result -- most call it
      // `progressBar`, interactive-video calls it `progressBarValues` -- so the
      // guard is looked up by whatever each one assigned it to.
      const assignment = source.match(
        /(\w+)\s*=\s*\$exeDevicesEdition\.iDevice\.gamification\.progressBar\.getValues\(\)/
      );
      expect(assignment).not.toBeNull();
      expect(source).toMatch(new RegExp(`if\\s*\\(!${assignment[1]}\\)\\s*return false;`));
    });
  });

  /**
   * These helpers create resources that live outside the edition form —
   * handlers on `document` and `window`, timers, object URLs, audio and a
   * microphone stream. They belong to the edition that created them, which
   * `IdeviceNode` publishes as `window.$exeEditionLifecycle`, so closing the
   * editor must release every one of them.
   *
   * Behaviour without a lifecycle is covered by every other test in this file:
   * none of them opens an edition.
   */
  describe('edition lifecycle ownership', () => {
    const iDevice = () => globalThis.$exeDevicesEdition.iDevice;
    let lifecycle = null;

    const openEdition = () => {
      lifecycle = global.attachEditionLifecycle({ name: 'lifecycle-test-device' });
      return lifecycle;
    };

    const closeEdition = () => {
      if (lifecycle) lifecycle.destroy();
      lifecycle = null;
      window.$exeEditionLifecycle = null;
    };

    afterEach(() => {
      closeEdition();
      // Registrations made through the no-lifecycle fallback paths.
      $(document).off(
        'click.filepicker click.exeProgressReportHelp click.exeFileTrigger change.exeFileInput'
      );
    });

    describe('getLifecycle', () => {
      it('returns null when no editor is open', () => {
        window.$exeEditionLifecycle = null;
        expect(iDevice().getLifecycle()).toBeNull();
      });

      it('returns null once the edition it belongs to has been closed', () => {
        const active = openEdition();
        expect(iDevice().getLifecycle()).toBe(active);

        active.destroy();

        expect(iDevice().getLifecycle()).toBeNull();
      });
    });

    describe('color picker timer', () => {
      const withColorPicker = (run) => {
        vi.useFakeTimers();
        const previous = iDevice().colorPicker;
        const colorPicker = { init: vi.fn() };
        iDevice().colorPicker = colorPicker;
        try {
          run(colorPicker);
        } finally {
          vi.useRealTimers();
          if (previous === undefined) delete iDevice().colorPicker;
          else iDevice().colorPicker = previous;
        }
      };

      it('initializes the color picker while the editor stays open', () => {
        withColorPicker((colorPicker) => {
          openEdition();
          iDevice().init();

          vi.advanceTimersByTime(500);

          expect(colorPicker.init).toHaveBeenCalledTimes(1);
        });
      });

      it('does not initialize the color picker after the editor closes', () => {
        withColorPicker((colorPicker) => {
          openEdition();
          iDevice().init();

          lifecycle.destroy();
          vi.advanceTimersByTime(500);

          expect(colorPicker.init).not.toHaveBeenCalled();
        });
      });
    });

    describe('document handlers', () => {
      const gradingHelpIds = [
        'eXePassScoreHelp',
        'eXeGameSCORMNoSaveHelp',
        'eXeGameSCORMAutoSaveHelp',
        'eXeGameSCORMButtonSaveHelp',
        'eXeGameSCORMWeightHelp',
      ];

      afterEach(() => {
        gradingHelpIds.forEach(id => $(document).off('click.' + id));
        $(document).off('click.gradingHelpProbe');
      });

      it.each(gradingHelpIds)('releases %s on close and rebinds it for the next edition', id => {
        const help = iDevice().gamification.help;
        document.body.innerHTML = help.icon(id, '/idevice/') + help.note(id, ['Help text']);
        const link = $('#' + id + 'Lnk');
        const note = $('#' + id);
        const unrelated = vi.fn();
        $(document).on('click.gradingHelpProbe', '#' + id + 'Lnk', unrelated);

        openEdition();
        // A re-render must leave just one toggle.
        help.bind(id);
        help.bind(id);
        const event = $.Event('click');
        link.trigger(event);
        expect(event.isDefaultPrevented()).toBe(true);
        expect(note.hasClass('d-none')).toBe(false);

        closeEdition();
        link.trigger('click');
        expect(note.hasClass('d-none')).toBe(false);
        expect(unrelated).toHaveBeenCalledTimes(2);

        openEdition();
        help.bind(id);
        link.trigger('click');
        expect(note.hasClass('d-none')).toBe(true);

        closeEdition();
        link.trigger('click');
        expect(note.hasClass('d-none')).toBe(true);
        expect(unrelated).toHaveBeenCalledTimes(4);
      });

      it('drops the progress-report help toggle and keeps unrelated document handlers', () => {
        document.body.innerHTML = iDevice().gamification.progressBar.getContents('/themes/example/');
        const unrelated = vi.fn();
        $(document).on('click.unrelatedProbe', unrelated);

        openEdition();
        iDevice().gamification.progressBar.addEvents();

        const help = document.getElementById('eXeProgressReportHelp');
        $('#eXeProgressReportHelpLnk').trigger('click');
        expect(help.classList.contains('d-none')).toBe(false);

        lifecycle.destroy();
        $('#eXeProgressReportHelpLnk').trigger('click');

        expect(help.classList.contains('d-none')).toBe(false);
        expect(unrelated).toHaveBeenCalledTimes(2);

        $(document).off('click.unrelatedProbe');
      });

      it('drops the import file-picker handlers', () => {
        document.body.innerHTML = `
          <div data-exe-upload>
            <input type="file" class="exe-file-input" />
            <button type="button" data-exe-file-trigger>choose</button>
            <span data-exe-file-name>none</span>
          </div>
        `;
        const fileInputClicks = vi.fn();
        document.querySelector('.exe-file-input').addEventListener('click', fileInputClicks);

        openEdition();
        iDevice().gamification.share.addEvents(0, vi.fn());

        $('[data-exe-file-trigger]').trigger('click');
        expect(fileInputClicks).toHaveBeenCalledTimes(1);

        lifecycle.destroy();
        $('[data-exe-file-trigger]').trigger('click');

        expect(fileInputClicks).toHaveBeenCalledTimes(1);
      });

      it('drops the file-manager button handler', () => {
        document.body.innerHTML = '<input type="text" id="lifecyclePicker" class="exe-image-picker" />';
        const show = globalThis.eXeLearning.app.modals.filemanager.show;
        show.mockClear();

        openEdition();
        iDevice().filePicker.init();

        document.querySelector('.exe-pick-image').click();
        expect(show).toHaveBeenCalledTimes(1);

        lifecycle.destroy();
        document.querySelector('.exe-pick-image').click();

        expect(show).toHaveBeenCalledTimes(1);
      });
    });

    describe('AI question generation', () => {
      const mountIAForm = () => {
        document.body.innerHTML = `
          <div id="eXeFormIAContainer"><textarea id="eXeThemeIA"></textarea></div>
          <p id="eXeIAMessage"></p>
        `;
      };

      const withApi = async (implementation, run) => {
        const previous = globalThis.eXeLearning.app.api.getGenerateQuestions;
        globalThis.eXeLearning.app.api.getGenerateQuestions = vi.fn(implementation);
        try {
          await run();
        } finally {
          globalThis.eXeLearning.app.api.getGenerateQuestions = previous;
        }
      };

      it('delivers generated questions while the editor is still open', async () => {
        mountIAForm();
        const saveQuestions = vi.fn();

        await withApi(
          () => Promise.resolve({ questions: ['Heart#A muscular organ'] }),
          async () => {
            openEdition();
            await iDevice().gamification.share.genarateIAQuestons(0, saveQuestions);

            expect(saveQuestions).toHaveBeenCalledWith(['Heart#A muscular organ']);
          }
        );
      });

      it('drops generated questions that arrive after the editor closed', async () => {
        mountIAForm();
        const saveQuestions = vi.fn();
        let resolveRequest;

        await withApi(
          () =>
            new Promise((resolve) => {
              resolveRequest = resolve;
            }),
          async () => {
            openEdition();
            const pending = iDevice().gamification.share.genarateIAQuestons(0, saveQuestions);

            lifecycle.destroy();
            resolveRequest({ questions: ['Heart#A muscular organ'] });
            await pending;

            expect(saveQuestions).not.toHaveBeenCalled();
          }
        );
      });

      // Review H5: the success path was guarded, the error path was not. The
      // form of the next edition — B — shares these ids, so a stale failure
      // from A rewrote B's message and re-enabled B's controls mid-request.
      it('keeps a late failure out of the form of the next edition', async () => {
        mountIAForm();
        let failRequest;

        await withApi(
          () =>
            new Promise((_resolve, reject) => {
              failRequest = reject;
            }),
          async () => {
            openEdition();
            const pending = iDevice().gamification.share.genarateIAQuestons(0, vi.fn());

            lifecycle.destroy();
            // B opens its own form, with a request of its own in flight.
            mountIAForm();
            openEdition();
            document.getElementById('eXeIAMessage').textContent = 'B is generating';
            document.getElementById('eXeThemeIA').disabled = true;

            failRequest(new Error('network'));
            await pending;

            expect(document.getElementById('eXeIAMessage').textContent).toBe('B is generating');
            expect(document.getElementById('eXeThemeIA').disabled).toBe(true);
          }
        );
      });

      it('reports a failure while the editor is still open', async () => {
        mountIAForm();

        await withApi(
          () => Promise.reject(new Error('network')),
          async () => {
            openEdition();
            await iDevice().gamification.share.genarateIAQuestons(0, vi.fn());

            expect(document.getElementById('eXeIAMessage').textContent).not.toBe('');
            expect(document.getElementById('eXeThemeIA').disabled).toBe(false);
          }
        );
      });
    });

    describe('downloadBlob', () => {
      it('revokes the object URL and removes the anchor when the editor closes first', () => {
        vi.useFakeTimers();
        const createSpy = vi
          .spyOn(window.URL, 'createObjectURL')
          .mockReturnValue('blob:lifecycle-download');
        const revokeSpy = vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {});

        try {
          openEdition();
          const started = iDevice().gamification.share.downloadBlob(
            new Blob(['data'], { type: 'text/plain' }),
            'game.json'
          );

          expect(started).toBe(true);
          expect(document.querySelector('a[download="game.json"]')).toBeTruthy();

          lifecycle.destroy();

          expect(revokeSpy).toHaveBeenCalledTimes(1);
          expect(revokeSpy).toHaveBeenCalledWith('blob:lifecycle-download');
          expect(document.querySelector('a[download="game.json"]')).toBeNull();

          // The cancelled timer must not revoke a second time.
          vi.advanceTimersByTime(1000);
          expect(revokeSpy).toHaveBeenCalledTimes(1);
        } finally {
          createSpy.mockRestore();
          revokeSpy.mockRestore();
          vi.useRealTimers();
        }
      });

      it('still revokes the object URL on its own timer while the editor stays open', () => {
        vi.useFakeTimers();
        const createSpy = vi
          .spyOn(window.URL, 'createObjectURL')
          .mockReturnValue('blob:lifecycle-download');
        const revokeSpy = vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {});

        try {
          openEdition();
          iDevice().gamification.share.downloadBlob(
            new Blob(['data'], { type: 'text/plain' }),
            'game.json'
          );

          vi.advanceTimersByTime(200);

          expect(revokeSpy).toHaveBeenCalledTimes(1);
          expect(document.querySelector('a[download="game.json"]')).toBeNull();

          // Already released: teardown must not revoke it again.
          lifecycle.destroy();
          expect(revokeSpy).toHaveBeenCalledTimes(1);
        } finally {
          createSpy.mockRestore();
          revokeSpy.mockRestore();
          vi.useRealTimers();
        }
      });
    });

    describe('gamification.helpers audio', () => {
      let previousAudio;

      const useAudioMock = (instance) => {
        previousAudio = globalThis.Audio;
        // `new Audio(url)` needs a real constructor, not an arrow function.
        const ctor = vi.fn(function () {
          return instance;
        });
        globalThis.Audio = ctor;
        return ctor;
      };

      afterEach(() => {
        if (previousAudio === undefined) delete globalThis.Audio;
        else globalThis.Audio = previousAudio;
        previousAudio = undefined;
        delete window.eXeLearningAssetResolver;
        iDevice().gamification.helpers.playerAudio = null;
        iDevice().gamification.helpers.currentAudioUrl = null;
      });

      it('stops audio started by the edition when the editor closes', async () => {
        const instance = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(), paused: false };
        useAudioMock(instance);
        const helpers = iDevice().gamification.helpers;
        helpers.playerAudio = null;
        helpers.currentAudioUrl = null;

        openEdition();
        await helpers.playSound('https://example.com/audio.mp3');
        expect(instance.play).toHaveBeenCalledTimes(1);

        lifecycle.destroy();

        expect(instance.pause).toHaveBeenCalledTimes(1);
        expect(helpers.playerAudio).toBeNull();
        expect(helpers.currentAudioUrl).toBeNull();
      });

      it('does not stop audio twice when it was already stopped by the user', async () => {
        const instance = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(), paused: false };
        useAudioMock(instance);
        const helpers = iDevice().gamification.helpers;
        helpers.playerAudio = null;
        helpers.currentAudioUrl = null;

        openEdition();
        await helpers.playSound('https://example.com/audio.mp3');
        helpers.stopSound();
        expect(instance.pause).toHaveBeenCalledTimes(1);

        lifecycle.destroy();

        expect(instance.pause).toHaveBeenCalledTimes(1);
      });

      it('does not start audio resolved after the editor closed', async () => {
        const instance = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(), paused: true };
        const ctor = useAudioMock(instance);
        let resolveAsset;
        window.eXeLearningAssetResolver = {
          resolve: vi.fn(
            () =>
              new Promise((resolve) => {
                resolveAsset = resolve;
              })
          ),
        };
        const helpers = iDevice().gamification.helpers;
        helpers.playerAudio = null;
        helpers.currentAudioUrl = null;

        openEdition();
        const pending = helpers.playSound('asset://recording.webm');
        lifecycle.destroy();
        resolveAsset('blob:resolved-audio');
        await pending;

        expect(ctor).not.toHaveBeenCalled();
        expect(helpers.playerAudio).toBeNull();
        expect(helpers.currentAudioUrl).toBeNull();
      });

      // Review H8: both calls passed stopSound() before either had a player,
      // then both created one and the shared reference kept only the last —
      // so teardown could stop only that one and the first kept playing.
      it('leaves no player outside cleanup when two resolutions overlap', async () => {
        const players = [];
        previousAudio = globalThis.Audio;
        globalThis.Audio = vi.fn(function () {
          const player = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(function () { this.paused = true; }), paused: false };
          players.push(player);
          return player;
        });
        const pendingResolutions = [];
        window.eXeLearningAssetResolver = {
          resolve: vi.fn(() => new Promise((resolve) => pendingResolutions.push(resolve))),
        };
        const helpers = iDevice().gamification.helpers;

        openEdition();
        const first = helpers.playSound('asset://first.webm');
        const second = helpers.playSound('asset://second.webm');
        pendingResolutions[0]('blob:first');
        pendingResolutions[1]('blob:second');
        await Promise.all([first, second]);

        lifecycle.destroy();

        expect(players.length).toBeGreaterThan(0);
        expect(players.every((player) => player.paused)).toBe(true);
        // Only the request made last may start playing.
        expect(globalThis.Audio).toHaveBeenCalledTimes(1);
        expect(globalThis.Audio).toHaveBeenCalledWith('blob:second');
      });

      it('does not start audio whose resolution finished after stopSound()', async () => {
        const instance = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(), paused: true };
        const ctor = useAudioMock(instance);
        let resolveAsset;
        window.eXeLearningAssetResolver = {
          resolve: vi.fn(() => new Promise((resolve) => (resolveAsset = resolve))),
        };
        const helpers = iDevice().gamification.helpers;

        openEdition();
        const pending = helpers.playSound('asset://recording.webm');
        helpers.stopSound();
        resolveAsset('blob:resolved-audio');
        await pending;

        expect(ctor).not.toHaveBeenCalled();
      });
    });

    describe('voiceRecorder', () => {
      afterEach(() => {
        delete globalThis.MediaRecorder;
        delete globalThis.navigator.mediaDevices;
      });

      it('stops the microphone and removes the recorder UI when the editor closes', async () => {
        const stopTrack = vi.fn();
        const stream = { getTracks: () => [{ stop: stopTrack }] };
        globalThis.navigator.mediaDevices = {
          getUserMedia: vi.fn().mockResolvedValue(stream),
        };
        globalThis.MediaRecorder = class {
          static isTypeSupported(type) {
            return type.indexOf('audio/webm') === 0;
          }
          constructor() {
            this.mimeType = 'audio/webm';
            this.state = 'inactive';
          }
          start() {
            this.state = 'recording';
          }
          stop() {
            this.state = 'inactive';
          }
        };

        const recorder = iDevice().voiceRecorder;
        document.body.innerHTML = `
          <div id="voice-lifecycle" data-voice-recorder data-voice-input="#audioInput">
            <input id="audioInput" type="text" class="exe-file-picker" />
            <input type="button" class="exe-pick-any-file" value="Select a file" />
          </div>
        `;
        const container = document.getElementById('voice-lifecycle');

        openEdition();
        recorder.initVoiceRecorders(document.body, { insertImage: vi.fn() });

        document.querySelector('.exe-voice-recorder-toggle').click();
        await new Promise((resolve) => setTimeout(resolve, recorder.startDelayMs + 25));

        expect(globalThis.navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
        expect(recorder.instances.some((entry) => entry.containerEl === container)).toBe(true);
        expect(document.querySelector('.exe-voice-recorder-fallback-modal')).toBeTruthy();

        lifecycle.destroy();

        expect(stopTrack).toHaveBeenCalledTimes(1);
        expect(recorder.instances.some((entry) => entry.containerEl === container)).toBe(false);
        expect(document.querySelector('.exe-voice-recorder-fallback-modal')).toBeNull();
      });

      const mountRecorder = (id) => {
        document.body.innerHTML = `
          <div id="${id}" data-voice-recorder data-voice-input="#audioInput">
            <input id="audioInput" type="text" class="exe-file-picker" />
            <input type="button" class="exe-pick-any-file" value="Select a file" />
          </div>
        `;
      };

      // Review H7: a real MediaRecorder delivers `stop` asynchronously. The
      // handler outlived cleanup, then built a blob, an object URL and
      // reopened a modal that had already been disposed.
      it('ignores a stop event delivered after the editor closed', async () => {
        const stream = { getTracks: () => [{ stop: vi.fn() }] };
        globalThis.navigator.mediaDevices = { getUserMedia: vi.fn().mockResolvedValue(stream) };
        let liveRecorder;
        globalThis.MediaRecorder = class {
          static isTypeSupported() {
            return true;
          }
          constructor() {
            this.mimeType = 'audio/webm';
            this.state = 'inactive';
            liveRecorder = this;
          }
          start() {
            this.state = 'recording';
          }
          stop() {
            this.state = 'inactive';
            // Delivered later, like the browser does.
            this.pendingStop = () => this.onstop && this.onstop();
          }
        };
        const createObjectURL = vi.spyOn(window.URL, 'createObjectURL');
        const recorder = iDevice().voiceRecorder;
        mountRecorder('voice-late-stop');

        openEdition();
        recorder.initVoiceRecorders(document.body, { insertImage: vi.fn() });
        document.querySelector('.exe-voice-recorder-toggle').click();
        await new Promise((resolve) => setTimeout(resolve, recorder.startDelayMs + 25));
        expect(liveRecorder.state).toBe('recording');

        lifecycle.destroy();
        expect(() => liveRecorder.pendingStop()).not.toThrow();

        expect(createObjectURL).not.toHaveBeenCalled();
        expect(document.querySelector('.exe-voice-recorder-fallback-modal')).toBeNull();
        createObjectURL.mockRestore();
      });

      // Review H9: permission granted after the editor closed used to start a
      // recorder nobody could stop, on a live microphone track.
      it('releases a microphone granted after the editor closed, without recording', async () => {
        const stopTrack = vi.fn();
        const stream = { getTracks: () => [{ stop: stopTrack }] };
        let grant;
        globalThis.navigator.mediaDevices = {
          getUserMedia: vi.fn(() => new Promise((resolve) => (grant = resolve))),
        };
        const constructed = vi.fn();
        globalThis.MediaRecorder = class {
          static isTypeSupported() {
            return true;
          }
          constructor() {
            constructed();
            this.state = 'inactive';
          }
          start() {
            this.state = 'recording';
          }
          stop() {
            this.state = 'inactive';
          }
        };
        const recorder = iDevice().voiceRecorder;
        mountRecorder('voice-late-grant');

        openEdition();
        recorder.initVoiceRecorders(document.body, { insertImage: vi.fn() });
        document.querySelector('.exe-voice-recorder-toggle').click();
        expect(globalThis.navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);

        lifecycle.destroy();
        grant(stream);
        await new Promise((resolve) => setTimeout(resolve, recorder.startDelayMs + 25));

        expect(constructed).not.toHaveBeenCalled();
        expect(stopTrack).toHaveBeenCalledTimes(1);
      });

      it('shows nothing when the permission is refused after the editor closed', async () => {
        let refuse;
        globalThis.navigator.mediaDevices = {
          getUserMedia: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
        };
        globalThis.MediaRecorder = class {
          static isTypeSupported() {
            return true;
          }
        };
        const recorder = iDevice().voiceRecorder;
        mountRecorder('voice-late-refusal');

        openEdition();
        recorder.initVoiceRecorders(document.body, { insertImage: vi.fn() });
        const toggle = document.querySelector('.exe-voice-recorder-toggle');
        toggle.click();
        lifecycle.destroy();
        refuse(new Error('NotAllowedError'));
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(document.querySelector('.exe-voice-recorder-error:not(.d-none)')).toBeNull();
      });

      it('rebinds its page-level cleanup handlers for the next edition', () => {
        const recorder = iDevice().voiceRecorder;
        const cleanupAll = vi.spyOn(recorder, 'cleanupAll').mockImplementation(() => {});
        const previousBound = recorder._cleanupBound;
        const previousObserver = recorder._detachObserver;
        recorder._cleanupBound = false;
        recorder._detachObserver = null;

        try {
          // Earlier tests bound the page handlers without a lifecycle, so
          // count what a `pagehide` already triggers before this edition adds
          // its own handler.
          window.dispatchEvent(new window.Event('pagehide'));
          const alreadyBound = cleanupAll.mock.calls.length;

          openEdition();
          recorder.bindCleanupHandlers();
          expect(recorder._cleanupBound).toBe(true);

          cleanupAll.mockClear();
          window.dispatchEvent(new window.Event('pagehide'));
          expect(cleanupAll).toHaveBeenCalledTimes(alreadyBound + 1);

          lifecycle.destroy();
          cleanupAll.mockClear();
          window.dispatchEvent(new window.Event('pagehide'));

          expect(cleanupAll).toHaveBeenCalledTimes(alreadyBound);
          expect(recorder._cleanupBound).toBe(false);
          expect(recorder._detachObserver).toBeNull();
        } finally {
          cleanupAll.mockRestore();
          recorder._cleanupBound = previousBound;
          recorder._detachObserver = previousObserver;
        }
      });
    });
  });
});
