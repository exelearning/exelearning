/**
 * Unit tests for the definitionlist TinyMCE plugin.
 *
 * addListOrTerm() adds a <dt>/<dd> pair to a definition list. These tests
 * execute the real plugin source against a mocked tinymce global and a real
 * (happy-dom) DOM, so insertion position and cursor placement are observable.
 *
 * Covered:
 *  - the new term is inserted next to the current definition, not at the end
 *    (issue #2970);
 *  - the cursor moves into the new term (issue #2970);
 *  - a stale/non-collapsed selection outside any DL is a no-op, not a crash
 *    (issue #2273).
 */

/* eslint-disable no-undef */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PLUGIN_PATH = join(__dirname, 'plugin.min.js');
const pluginSource = readFileSync(PLUGIN_PATH, 'utf-8');

describe('definitionlist plugin - addListOrTerm', () => {
    // Minimal editor backed by the real DOM: getParent/getNext/createFragment
    // delegate to the document so tests can assert the resulting structure.
    function makeEditor({ node, collapsed }) {
        return {
            ui: {
                registry: {
                    addIcon: vi.fn(),
                    addButton: vi.fn(),
                    addMenuItem: vi.fn(),
                },
            },
            on: vi.fn(),
            undoManager: {
                transact: vi.fn((fn) => fn()),
            },
            selection: {
                getNode: () => node,
                isCollapsed: () => collapsed,
                setCursorLocation: vi.fn(),
            },
            dom: {
                getParent: (n, sel) => (n && n.closest ? n.closest(sel.toLowerCase()) : null),
                getNext: (n, sel) => {
                    let s = n && n.nextElementSibling;
                    while (s) {
                        if (s.matches(sel.toLowerCase())) return s;
                        s = s.nextElementSibling;
                    }
                    return null;
                },
                createFragment: (html) => {
                    const tpl = document.createElement('template');
                    tpl.innerHTML = html;
                    return tpl.content;
                },
                loadCSS: vi.fn(),
            },
            windowManager: {
                confirm: vi.fn(),
            },
        };
    }

    // Executes the real plugin source (sloppy mode, like a classic script) and
    // registers it on the editor. Returns the button's onAction handler.
    function loadPlugin(editor) {
        let registered = null;
        const tinymceMock = {
            PluginManager: {
                add: (name, callback) => {
                    registered = callback;
                },
            },
        };
        const tinyMCEMock = { execCommand: vi.fn() };
        // The plugin no longer manipulates the DOM through jQuery; a tolerant
        // stub is kept so older plugin revisions still load without throwing.
        const jQueryStub = () => ({ before: vi.fn(), after: vi.fn(), append: vi.fn() });
        new Function('tinymce', 'tinyMCE', '_', '$', pluginSource)(tinymceMock, tinyMCEMock, (s) => s, jQueryStub);
        expect(typeof registered).toBe('function');
        registered(editor, '/libs/tinymce_5/js/tinymce/plugins/definitionlist');
        const onAction = editor.ui.registry.addButton.mock.calls[0][1].onAction;
        return { onAction, tinyMCEMock };
    }

    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('does nothing when the selection is not inside a DL (issue #2273)', () => {
        // Non-collapsed selection outside any DL: the confirm branch is skipped
        // and there is no list to add a term to.
        const editor = makeEditor({ node: document.createElement('p'), collapsed: false });
        const { onAction } = loadPlugin(editor);

        expect(() => onAction()).not.toThrow();
        expect(editor.selection.setCursorLocation).not.toHaveBeenCalled();
    });

    it('inserts the new term right after the current definition and moves the cursor into it (issue #2970)', () => {
        document.body.innerHTML = '<dl class="exe-dl"><dt>one</dt><dd><p id="p1">def one</p></dd></dl>';
        const dl = document.querySelector('dl');
        const editor = makeEditor({ node: document.getElementById('p1'), collapsed: true });
        const { onAction } = loadPlugin(editor);

        onAction();

        // Original pair, then the new pair: dt, dd, dt, dd.
        expect([...dl.children].map((n) => n.tagName)).toEqual(['DT', 'DD', 'DT', 'DD']);
        const newDt = dl.children[2];
        expect(newDt.textContent).toBe('Word');
        expect(editor.selection.setCursorLocation).toHaveBeenCalledWith(newDt, 0);
    });

    it('inserts after the first pair, not at the end, when the cursor is in the first definition (issue #2970)', () => {
        document.body.innerHTML =
            '<dl class="exe-dl">' +
            '<dt>one</dt><dd><p id="p1">def one</p></dd>' +
            '<dt>two</dt><dd><p id="p2">def two</p></dd>' +
            '</dl>';
        const dl = document.querySelector('dl');
        const editor = makeEditor({ node: document.getElementById('p1'), collapsed: true });
        const { onAction } = loadPlugin(editor);

        onAction();

        // New pair sits between the first and second pairs, not at the end.
        expect(dl.children.length).toBe(6);
        expect(dl.children[0].textContent).toBe('one');
        expect(dl.children[2].tagName).toBe('DT');
        expect(dl.children[2].textContent).toBe('Word');
        expect(dl.children[4].textContent).toBe('two');
    });

    it('adds the term inside a single undo step so one Ctrl+Z removes only the last term (issue #2970)', () => {
        document.body.innerHTML = '<dl class="exe-dl"><dt>one</dt><dd><p id="p1">def one</p></dd></dl>';
        const dl = document.querySelector('dl');
        const editor = makeEditor({ node: document.getElementById('p1'), collapsed: true });
        // A transaction that does not run its callback proves the whole DOM
        // change is wrapped by the undo manager (not a direct mutation).
        editor.undoManager.transact = vi.fn();
        const { onAction } = loadPlugin(editor);

        onAction();

        expect(editor.undoManager.transact).toHaveBeenCalledTimes(1);
        // The mutation lives inside the (here not-run) transaction, so the list
        // and selection are untouched when the callback does not execute.
        expect(dl.children.length).toBe(2);
        expect(editor.selection.setCursorLocation).not.toHaveBeenCalled();
    });

    it('offers to create a new DL on a collapsed selection outside any DL (normal path)', () => {
        const editor = makeEditor({ node: document.createElement('p'), collapsed: true });
        const { onAction, tinyMCEMock } = loadPlugin(editor);

        onAction();

        expect(editor.windowManager.confirm).toHaveBeenCalledTimes(1);
        const confirmCallback = editor.windowManager.confirm.mock.calls[0][1];

        confirmCallback(true);
        expect(tinyMCEMock.execCommand).toHaveBeenCalledTimes(1);
        const [command, ui, html] = tinyMCEMock.execCommand.mock.calls[0];
        expect(command).toBe('mceInsertContent');
        expect(ui).toBe(false);
        expect(html).toContain('<dl class="exe-dl">');
        expect(html).toContain('<dt>');
    });
});
