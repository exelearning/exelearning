import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { RichText } from '../richText';
import { buttonNamed, installDom, query, type } from '../testing/dom';
import { EditionForm } from './form';
import { richTextField } from './richText';

/** Stands for TinyMCE: what the kit asks of it, and what it answers. */
class FakeEditor {
    static all = new Map<string, FakeEditor>();
    initialized = false;
    focused = 0;
    removed = false;
    content = '';
    private readonly handlers: [string, () => void][] = [];
    constructor(readonly id: string) {
        FakeEditor.all.set(id, this);
    }
    on(events: string, handler: () => void) {
        for (const event of events.split(' ')) this.handlers.push([event, handler]);
    }
    fire(event: string) {
        for (const [name, handler] of this.handlers) if (name === event) handler();
    }
    open() {
        this.initialized = true;
        this.fire('init');
    }
    getContent() {
        return this.content;
    }
    focus() {
        this.focused++;
    }
    remove() {
        this.removed = true;
        FakeEditor.all.delete(this.id);
    }
}

describe('field with format', () => {
    let restore: () => void;
    let form: EditionForm<{ text: RichText; intro: RichText }> | undefined;

    const open = async (text: RichText, intro: RichText = '') => {
        const data = { text, intro };
        form = new EditionForm(document.body, data, [
            {
                id: 'one',
                title: 'One',
                render: form => [
                    richTextField(form, { target: data, key: 'text', path: 'text', label: 'Text', editor: 'optional' }),
                    richTextField(form, {
                        target: data,
                        key: 'intro',
                        path: 'intro',
                        label: 'Intro',
                        editor: 'always',
                    }),
                ],
                validate: () => [{ path: 'text', message: 'Wrong' }],
            },
        ]);
        await Promise.resolve();
        return data;
    };
    const control = () => query<HTMLTextAreaElement>('#exe-kit-text');
    const editor = (name = 'text') => FakeEditor.all.get(`exe-kit-${name}`);

    beforeEach(() => {
        restore = installDom();
        FakeEditor.all.clear();
        Object.assign(window, {
            tinymce: { get: (id: string) => FakeEditor.all.get(id) ?? null },
            $exeTinyMCE: {
                init: (_mode: string, selector: string) => new FakeEditor(query(selector).id),
            },
        });
    });
    afterEach(() => {
        form?.destroy();
        restore();
    });

    it('writes plain text until the author asks for format', async () => {
        const data = await open('3 < 5');
        expect(editor()).toBeUndefined();
        type(control(), '3 < 6\n\nYes');
        expect(data.text).toBe('3 < 6\n\nYes');

        buttonNamed('Text: Editor').click();
        await Promise.resolve();
        expect(data.text).toEqual({ format: 'html', value: '<p>3 &lt; 6</p><p>Yes</p>' });
        // The author asked for it to write in it.
        editor()?.open();
        expect(editor()?.focused).toBe(1);
    });

    it('stores what is written in the editor, and tells whoever listens to the fields', async () => {
        const data = await open({ format: 'html', value: '<p>One</p>' });
        const opened = editor()!;
        opened.content = '<p>Changed while opening</p>';
        opened.fire('change');
        expect(data.text).toEqual({ format: 'html', value: '<p>One</p>' });

        let heard = 0;
        document.body.addEventListener('input', () => heard++);
        opened.open();
        opened.content = '<p><b>Two</b></p>';
        opened.fire('input');
        expect(data.text).toEqual({ format: 'html', value: '<p><b>Two</b></p>' });
        expect(heard).toBe(1);
        expect(control().getAttribute('aria-invalid')).toBeNull();
        opened.fire('blur');
        expect(control().getAttribute('aria-invalid')).toBe('true');
        query<HTMLLabelElement>('label[for="exe-kit-text"]').click();
        expect(opened.focused).toBe(1);
        // The textarea is under the editor: the way to the first error ends in the editor.
        form?.focus('text');
        expect(opened.focused).toBe(2);
    });

    it('goes back to plain text, and asks first only when something is lost', async () => {
        const data = await open({ format: 'html', value: '<p>One <b>two</b></p>' });
        const opened = editor();
        let asked = 0;
        const answer = (accept: boolean) => Object.assign(window, { confirm: () => ++asked && accept });
        answer(false);
        buttonNamed('Text: Plain text').click();
        expect(data.text).toEqual({ format: 'html', value: '<p>One <b>two</b></p>' });
        expect(opened?.removed).toBe(false);

        answer(true);
        buttonNamed('Text: Plain text').click();
        expect(data.text).toBe('One two');
        expect(opened?.removed).toBe(true);
        expect(document.activeElement === control()).toBe(true);
        expect(asked).toBe(2);

        await open({ format: 'html', value: '<p>One</p>' });
        buttonNamed('Text: Plain text').click();
        expect(asked).toBe(2);
    });

    it('opens the editor from the start where the field asks for it, and stores nothing when it is left empty', async () => {
        const data = await open('', 'Read\nthis');
        expect(query<HTMLTextAreaElement>('#exe-kit-intro').value).toBe('<p>Read<br />this</p>');
        expect(document.querySelector('#exe-kit-intro-format')).toBeNull();
        // Opening it changes nothing.
        expect(data.intro).toBe('Read\nthis');
        editor('intro')?.open();
        editor('intro')!.content = '<p>&nbsp;</p>';
        editor('intro')?.fire('change');
        expect(data.intro).toBe('');
    });

    it('closes the editor when the form is redrawn or closed, and does not open one for a form already gone', async () => {
        await open({ format: 'html', value: '<p>One</p>' });
        const first = editor()!;
        first.open();
        form?.render();
        expect(first.removed).toBe(true);
        expect(first.focused).toBe(0);
        form?.destroy();
        await Promise.resolve();
        expect(editor()).toBeUndefined();
    });

    it('lets the author edit the HTML itself when there is no editor', async () => {
        Object.assign(window, { $exeTinyMCE: undefined });
        const data = await open({ format: 'html', value: '<p>One</p>' });
        type(control(), '<p>Two</p>');
        expect(data.text).toEqual({ format: 'html', value: '<p>Two</p>' });
        query<HTMLLabelElement>('label[for="exe-kit-text"]').click();
    });

    it('waits until the field is seen to open its editor', async () => {
        const seen: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
        const globals = globalThis as Record<string, unknown>;
        globals.IntersectionObserver = class {
            constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
                seen.push(callback);
            }
            observe() {}
            disconnect() {}
        };
        try {
            await open({ format: 'html', value: '<p>One</p>' });
            seen[0]([{ isIntersecting: false }]);
            expect(editor()).toBeUndefined();
            seen[0]([{ isIntersecting: true }]);
            expect(editor()).toBeDefined();
        } finally {
            delete globals.IntersectionObserver;
        }
    });
});
