import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../testing/dom';
import { openTextEditor } from './textEditor';

describe('rich text editor of the application', () => {
    let restore: () => void;
    let page: AbortController;
    let written: string[];
    let left: number;
    let handlers: [string, () => void][];
    let calls: string[];
    const editor = {
        id: 'text',
        initialized: false,
        on: (events: string, handler: () => void) => {
            for (const event of events.split(' ')) handlers.push([event, handler]);
        },
        getContent: () => '<p>A</p>',
        focus: () => calls.push('focus'),
        remove: () => calls.push('remove'),
    };
    const fire = (event: string) => {
        for (const [name, handler] of handlers) if (name === event) handler();
    };
    const ready = () => {
        editor.initialized = true;
        fire('init');
    };
    const open = () =>
        openTextEditor(query<HTMLTextAreaElement>('textarea'), {
            onInput: html => written.push(html),
            onBlur: () => left++,
            signal: page.signal,
        });

    beforeEach(() => {
        restore = installDom();
        document.body.innerHTML = '<textarea id="text"></textarea>';
        page = new AbortController();
        [written, handlers, calls, left] = [[], [], [], 0];
        editor.initialized = false;
        Object.assign(window, {
            tinymce: { get: () => editor },
            $exeTinyMCE: { init: (mode: string, selector: string) => calls.push(`${mode} ${selector}`) },
        });
    });
    afterEach(() => restore());

    it('says that there is none outside the application', () => {
        Object.assign(window, { tinymce: undefined });
        expect(open()).toBeNull();
    });

    it('opens with the settings of the application and stores only what the author changes', async () => {
        open();
        await Promise.resolve();
        expect(calls).toEqual(['multiple-visible #text']);
        fire('change');
        expect(written).toEqual([]);
        ready();
        fire('ExecCommand');
        fire('blur');
        expect([written, left]).toEqual([['<p>A</p>', '<p>A</p>'], 1]);
    });

    it('takes the focus when it is ready', async () => {
        const opened = open();
        await Promise.resolve();
        expect(opened?.focus()).toBe(true);
        expect(calls).not.toContain('focus');
        ready();
        expect(calls).toContain('focus');
    });

    it('closes once, with its form or before, and stores nothing afterwards', async () => {
        const opened = open();
        await Promise.resolve();
        ready();
        page.abort();
        opened?.close();
        fire('change');
        expect(calls.filter(call => call === 'remove')).toHaveLength(1);
        expect(written).toEqual([]);
    });

    it('does not open for a form closed before the field was seen', async () => {
        open()?.close();
        await Promise.resolve();
        expect(calls).toEqual([]);
    });
});
