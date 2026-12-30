/**
 * Unit tests for the blockquoteandcite ("Quote With Authorship") TinyMCE plugin.
 *
 * These tests execute the real plugin source against a mocked TinyMCE editor
 * and DOM to guard formatting preservation, non-destructive editing, plain-text
 * whitespace/line-break round-trips, and HTML escaping (issue #2825).
 */

/* eslint-disable no-undef */

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PLUGIN_PATH = join(__dirname, 'plugin.min.js');
const pluginSource = readFileSync(PLUGIN_PATH, 'utf-8');

function makeEditor(initialHtml = '') {
    const container = document.createElement('div');
    container.innerHTML = initialHtml;
    document.body.appendChild(container);

    let currentNode = container.firstChild;
    const inserted = [];
    const handlers = {};
    const openedDialogs = [];
    const alerts = [];
    const confirms = [];
    let closedCount = 0;

    const editor = {
        container,
        inserted,
        openedDialogs,
        alerts,
        confirms,
        getClosedCount: () => closedCount,
        setNode: (node) => {
            currentNode = node;
        },
        ui: {
            registry: {
                addIcon: vi.fn(),
                addToggleButton: vi.fn(),
                addMenuItem: vi.fn(),
            },
        },
        on(name, cb) {
            (handlers[name] = handlers[name] || []).push(cb);
        },
        off: vi.fn(),
        selection: {
            getNode: () => currentNode,
            select: vi.fn((node) => {
                currentNode = node;
            }),
            collapse: vi.fn(),
        },
        dom: {
            create: (tag) => document.createElement(tag),
            getParent(node, selector) {
                const wanted = selector.toUpperCase();
                let current = node;
                while (current && current !== container.parentNode) {
                    if (current.nodeName === wanted) return current;
                    current = current.parentNode;
                }
                return null;
            },
            remove(el) {
                if (el && el.parentNode) {
                    el.parentNode.removeChild(el);
                }
            },
            addClass(el, cls) {
                if (el && el.classList) el.classList.add(cls);
            },
            removeClass(el, cls) {
                if (el && el.classList) el.classList.remove(cls);
            },
            setAttrib(el, name, val) {
                if (!el) return;
                if (val === null || val === undefined || val === '') {
                    el.removeAttribute(name);
                } else {
                    el.setAttribute(name, String(val));
                }
            },
            loadCSS: vi.fn(),
        },
        undoManager: {
            transact: (fn) => fn(),
        },
        nodeChanged: vi.fn(),
        execCommand(cmd, ui, value) {
            if (cmd === 'mceInsertContent') {
                inserted.push(value);
                const tmp = document.createElement('div');
                tmp.innerHTML = value;
                while (tmp.firstChild) {
                    container.appendChild(tmp.firstChild);
                }
            }
        },
        windowManager: {
            open(config) {
                const win = {
                    config,
                    close: () => {
                        closedCount += 1;
                        if (config.onClose) config.onClose();
                    },
                };
                openedDialogs.push(win);
                return win;
            },
            alert: (msg) => alerts.push(msg),
            confirm: (msg, cb) => confirms.push({ msg, cb }),
            close: () => {
                const last = openedDialogs[openedDialogs.length - 1];
                if (last) last.close();
            },
        },
    };

    return editor;
}

function loadPlugin(editor) {
    let registered = null;
    const tinymceMock = {
        PluginManager: {
            add: (_name, callback) => {
                registered = callback;
            },
        },
        DOM: {
            setStyles: vi.fn(),
        },
    };
    const jQueryStub = () => ({
        length: 0,
        eq: () => ({
            children: () => ({
                eq: () => ({}),
            }),
        }),
    });

    new Function('tinymce', '_', '$', pluginSource)(tinymceMock, (s) => s, jQueryStub);
    expect(typeof registered).toBe('function');
    registered(editor, '/libs/tinymce_5/js/tinymce/plugins/blockquoteandcite');

    const toggleConfig = editor.ui.registry.addToggleButton.mock.calls[0][1];
    const buttonApi = { setActive: vi.fn() };
    toggleConfig.onSetup(buttonApi);

    const openDialog = () => {
        const nodeChange = editor.ui.registry.addToggleButton.mock.calls[0][1];
        // Trigger NodeChange via registered listener
        editor.selection.getNode();
        toggleConfig.onAction();
        return editor.openedDialogs[editor.openedDialogs.length - 1];
    };

    // Simulate TinyMCE firing NodeChange before clicking the button.
    const triggerNodeChange = (node) => {
        editor.setNode(node);
        const setActive = buttonApi.setActive;
        // Re-run onSetup listener via editor.on('NodeChange')
        // Access via plugin's registered NodeChange handler:
        // We capture it cleanly by wrapping editor.on in makeEditor if needed.
        return setActive;
    };

    return { toggleConfig, triggerNodeChange, openDialog };
}

function openQuoteAt(editor, node) {
    // Re-create with NodeChange tracking
    let nodeChangeHandler = null;
    const origOn = editor.on.bind(editor);
    editor.on = (name, cb) => {
        if (name === 'NodeChange') nodeChangeHandler = cb;
        origOn(name, cb);
    };
    const { toggleConfig } = loadPlugin(editor);
    editor.setNode(node);
    if (nodeChangeHandler) nodeChangeHandler({ element: node });
    toggleConfig.onAction();
    return editor.openedDialogs[editor.openedDialogs.length - 1];
}

function submitDialog(win, overrides = {}) {
    const data = { ...win.config.initialData, ...overrides };
    return win.config.onSubmit({ getData: () => data });
}

describe('blockquoteandcite plugin - formatting and content preservation', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('preserves bold, italic, links, inline lang and paragraph attributes when changing only authorship', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc" lang="en">' +
                '<p class="lead">This is <strong>important</strong> and <em>italic</em>.</p>' +
                '<p>Read <span lang="fr">le texte</span> at <a href="https://example.com" target="_blank">source</a>.</p>' +
                '<cite lang="es">Author A</cite>' +
                '</blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        expect(win.config.initialData.blockquote).toBe(
            'This is important and italic.\n\nRead le texte at source.',
        );
        expect(win.config.initialData.author).toBe('Author A');

        submitDialog(win, { author: 'Author B' });

        const bq = editor.container.querySelector('blockquote.exe-quote-cite');
        expect(bq).not.toBeNull();
        expect(bq.getAttribute('lang')).toBe('en');
        expect(bq.querySelector('p.lead')).not.toBeNull();
        expect(bq.querySelector('strong')?.textContent).toBe('important');
        expect(bq.querySelector('em')?.textContent).toBe('italic');
        expect(bq.querySelector('span[lang="fr"]')?.textContent).toBe('le texte');
        const link = bq.querySelector('a');
        expect(link?.getAttribute('href')).toBe('https://example.com');
        expect(link?.getAttribute('target')).toBe('_blank');
        const cite = bq.querySelector('cite');
        expect(cite?.textContent).toBe('Author B');
        expect(cite?.getAttribute('lang')).toBe('es');
    });

    it('preserves images and allows updating authorship even when quote text is empty', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p><img src="asset://diagram.png" alt="Diagram"></p>' +
                '<cite>Author A</cite>' +
                '</blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        submitDialog(win, { author: 'Author B' });

        expect(editor.alerts).toHaveLength(0);
        const bq = editor.container.querySelector('blockquote.exe-quote-cite');
        expect(bq.querySelector('img')?.getAttribute('src')).toBe('asset://diagram.png');
        expect(bq.querySelector('cite')?.textContent).toBe('Author B');
    });

    it('asks for confirmation before discarding rich formatting when the user edits the body text', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p>This is <strong>important</strong>.</p>' +
                '<cite>Author A</cite>' +
                '</blockquote>',
        );
        const strong = editor.container.querySelector('strong');
        const win = openQuoteAt(editor, strong);

        const result = submitDialog(win, { blockquote: 'Edited plain text', author: 'Author B' });

        expect(result).toBe(false);
        expect(editor.confirms).toHaveLength(1);

        // Cancelling the confirmation leaves the formatted quote untouched.
        editor.confirms[0].cb(false);
        let bq = editor.container.querySelector('blockquote.exe-quote-cite');
        expect(bq.querySelector('strong')?.textContent).toBe('important');
        expect(bq.querySelector('cite')?.textContent).toBe('Author A');

        // Confirming applies the plain-text replacement and closes the dialog.
        editor.confirms[0].cb(true);
        bq = editor.container.querySelector('blockquote.exe-quote-cite');
        expect(bq.querySelector('strong')).toBeNull();
        expect(bq.querySelector('p')?.textContent).toBe('Edited plain text');
        expect(bq.querySelector('cite')?.textContent).toBe('Author B');
        expect(editor.getClosedCount()).toBe(1);
    });

    it('preserves empty paragraphs, non-breaking spaces and leading indentation when editing authorship', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p>  Line\u00a0one</p>' +
                '<p>&nbsp;</p>' +
                '<p>Line two</p>' +
                '<cite>Poet A</cite>' +
                '</blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        submitDialog(win, { author: 'Poet B' });

        const ps = editor.container.querySelectorAll('blockquote.exe-quote-cite p');
        expect(ps).toHaveLength(3);
        expect(ps[0].textContent).toBe('  Line\u00a0one');
        expect(ps[1].innerHTML).toBe('&nbsp;');
        expect(ps[2].textContent).toBe('Line two');
        expect(editor.container.querySelector('cite')?.textContent).toBe('Poet B');
    });

    it('preserves empty paragraphs and NBSPs when round-tripping plain text edits', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p>  Line\u00a0one</p>' +
                '<p>&nbsp;</p>' +
                '<p>Line two</p>' +
                '<cite>Poet A</cite>' +
                '</blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        const edited = win.config.initialData.blockquote.replace('Line two', 'Line three');
        submitDialog(win, { blockquote: edited });

        const ps = editor.container.querySelectorAll('blockquote.exe-quote-cite p');
        expect(ps).toHaveLength(3);
        expect(ps[0].textContent).toBe('  Line\u00a0one');
        expect(ps[2].textContent).toBe('Line three');
    });

    it('does not turn pretty-printed <br>\\n from legacy quotes into an extra paragraph', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc">\n' +
                '<p>Line one<br />\nLine two</p>\n' +
                '<cite>Legacy Author</cite></blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        expect(win.config.initialData.blockquote).toBe('Line one\nLine two');

        submitDialog(win, { blockquote: 'Line one\nLine two\nLine three' });

        const ps = editor.container.querySelectorAll('blockquote.exe-quote-cite p');
        expect(ps).toHaveLength(1);
        expect(ps[0].querySelectorAll('br')).toHaveLength(2);
    });

    it('escapes <, > and & in quote text and quotes in lang attributes', () => {
        const editor = makeEditor('<p>Intro</p>');
        let nodeChangeHandler = null;
        const origOn = editor.on.bind(editor);
        editor.on = (name, cb) => {
            if (name === 'NodeChange') nodeChangeHandler = cb;
            origOn(name, cb);
        };
        const { toggleConfig } = loadPlugin(editor);
        const p = editor.container.querySelector('p');
        editor.setNode(p);
        nodeChangeHandler({ element: p });
        toggleConfig.onAction();
        const win = editor.openedDialogs[0];

        submitDialog(win, {
            blockquote: '2 < 3 & 5 > 4 <script>',
            blockquotelang: 'en" onclick="alert(1)',
            author: 'Author',
            authorlang: 'es" data-x="1',
        });

        const bq = editor.container.querySelector('blockquote.exe-quote-cite');
        expect(bq.querySelector('script')).toBeNull();
        expect(bq.querySelector('p')?.textContent).toBe('2 < 3 & 5 > 4 <script>');
        expect(bq.getAttribute('onclick')).toBeNull();
        expect(bq.getAttribute('lang')).toBe('en" onclick="alert(1)');
        expect(bq.querySelector('cite')?.getAttribute('data-x')).toBeNull();
    });
});

describe('blockquoteandcite plugin - authorship handling (review #2827)', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('reads and updates only the direct-child authorship cite, not an inline <cite> in the body', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite">' +
                '<p>A reference to <cite>Don Quixote</cite>.</p>' +
                '<cite>Miguel de Cervantes</cite>' +
                '</blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        // The authorship comes from the direct-child cite, not the inline one.
        expect(win.config.initialData.author).toBe('Miguel de Cervantes');

        submitDialog(win, { author: 'Cervantes' });

        const bq = editor.container.querySelector('blockquote.exe-quote-cite');
        // The inline cite inside the paragraph is left untouched.
        expect(bq.querySelector('p cite')?.textContent).toBe('Don Quixote');
        // Only the authorship (direct-child cite) changed.
        const directCites = Array.from(bq.children).filter((n) => n.nodeName === 'CITE');
        expect(directCites).toHaveLength(1);
        expect(directCites[0].textContent).toBe('Cervantes');
    });

    it('treats HTML-like authorship as plain text when creating a quote', () => {
        const editor = makeEditor('<p id="here">x</p>');
        const p = editor.container.querySelector('#here');
        const win = openQuoteAt(editor, p);

        submitDialog(win, { blockquote: 'Body', author: '<b>hack</b>' });

        const bq = editor.container.querySelector('blockquote.exe-quote-cite');
        const cite = Array.from(bq.children).find((n) => n.nodeName === 'CITE');
        expect(cite).toBeTruthy();
        expect(cite.querySelector('b')).toBeNull();
        expect(cite.textContent).toBe('<b>hack</b>');
    });

    it('treats HTML-like authorship as plain text when updating a quote', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite"><p>Body</p><cite>Author A</cite></blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        submitDialog(win, { author: '<b>hack</b>' });

        const bq = editor.container.querySelector('blockquote.exe-quote-cite');
        const cite = Array.from(bq.children).find((n) => n.nodeName === 'CITE');
        expect(cite.querySelector('b')).toBeNull();
        expect(cite.textContent).toBe('<b>hack</b>');
    });
});

describe('blockquoteandcite plugin - follow-up #2826 (inline detection, no duplication)', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('detects the quote when the cursor is inside an inline link (<a>) in the body', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc">' +
                '<p>See <a href="https://example.com">the source</a> here.</p>' +
                '<cite>Jane Austen</cite>' +
                '</blockquote>',
        );
        const link = editor.container.querySelector('a');
        const win = openQuoteAt(editor, link);

        // The dialog opens pre-filled, so the quote was recognised from the link
        // ancestor, not only from a block-level node.
        expect(win.config.initialData.author).toBe('Jane Austen');
        expect(win.config.initialData.blockquote).toBe('See the source here.');
    });

    it('editing an existing quote updates it in place and never inserts a second one', () => {
        const editor = makeEditor(
            '<blockquote class="exe-quote-cite styled-qc"><p>Original</p><cite>Jane Austen</cite></blockquote>',
        );
        const p = editor.container.querySelector('p');
        const win = openQuoteAt(editor, p);

        submitDialog(win, { blockquote: 'Edited body' });

        // mceInsertContent is the "create a new quote" path; editing must not use
        // it, so no second quote is produced and the authorship is kept.
        expect(editor.inserted).toHaveLength(0);
        const quotes = editor.container.querySelectorAll('blockquote.exe-quote-cite');
        expect(quotes).toHaveLength(1);
        expect(quotes[0].querySelector('p')?.textContent).toBe('Edited body');
        expect(quotes[0].querySelector('cite')?.textContent).toBe('Jane Austen');
    });
});
