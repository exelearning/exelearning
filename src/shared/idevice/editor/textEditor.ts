/**
 * The rich text editor of the application, opened on a textarea. The only file of the kit that knows which one it is:
 * replacing it means writing this one again.
 */

interface TinyMceEditor {
    id: string;
    initialized: boolean;
    on(events: string, handler: () => void): void;
    getContent(): string;
    focus(): void;
    remove(): void;
}

declare global {
    interface Window {
        tinymce?: { get(id: string): TinyMceEditor | null };
        $exeTinyMCE?: { init(mode: string, selector: string, hide?: boolean): void };
    }
}

export interface TextEditorOptions {
    onInput(html: string): void;
    onBlur(): void;
    /** Closes the editor when it aborts. */
    signal: AbortSignal;
}

export interface TextEditor {
    /** Whether there is an editor to take the focus. If it is still opening, it takes it when it is ready. */
    focus(): boolean;
    close(): void;
}

/** Whatever changes the content: typing, the buttons, the dialogs, undo. */
const CHANGES = 'input change undo redo ExecCommand';

/** Runs `start` once the element is seen: a list of folded questions does not open an editor for each one. */
function whenSeen(element: Element, signal: AbortSignal, start: () => void): void {
    if (typeof IntersectionObserver === 'undefined') {
        // Not in the page yet: the form adds it after drawing it.
        queueMicrotask(() => {
            if (!signal.aborted) start();
        });
        return;
    }
    const observer = new IntersectionObserver(
        entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            start();
        },
        { rootMargin: '300px' },
    );
    observer.observe(element);
    signal.addEventListener('abort', () => observer.disconnect());
}

export function openTextEditor(control: HTMLTextAreaElement, options: TextEditorOptions): TextEditor | null {
    if (!window.$exeTinyMCE || !window.tinymce) return null;
    const closing = new AbortController();
    const { signal } = closing;
    let editor: TinyMceEditor | null = null;
    let wantsFocus = false;
    control.classList.add('is-opening');

    const focusWhenReady = (opened: TinyMceEditor) => {
        if (wantsFocus || document.activeElement === control) opened.focus();
    };
    whenSeen(control, signal, () => {
        // The same settings as everywhere else in the application.
        window.$exeTinyMCE?.init('multiple-visible', `#${control.id}`);
        const opened = window.tinymce?.get(control.id);
        if (!opened) return;
        editor = opened;
        const read = () => {
            // Opening fires changes of its own: only what comes later is of the author.
            if (opened.initialized && !signal.aborted) options.onInput(opened.getContent());
        };
        opened.on(CHANGES, read);
        opened.on('blur', () => {
            read();
            options.onBlur();
        });
        if (opened.initialized) focusWhenReady(opened);
        else opened.on('init', () => focusWhenReady(opened));
    });

    const close = () => {
        if (signal.aborted) return;
        closing.abort();
        editor?.remove();
    };
    options.signal.addEventListener('abort', close, { signal });
    return {
        focus() {
            wantsFocus = true;
            if (editor?.initialized) editor.focus();
            return true;
        },
        close,
    };
}
