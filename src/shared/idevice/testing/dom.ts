/** Browser globals for the specs of the kit. Not part of any bundle. */
import { Window } from 'happy-dom';

const NAMES = [
    'window',
    'document',
    'Node',
    'HTMLElement',
    'Event',
    'KeyboardEvent',
    'FocusEvent',
    'MutationObserver',
    '_',
    'c_',
] as const;

/** Install a clean document. Returns the function that puts the previous globals back. */
export function installDom(): () => void {
    const window = new Window({ url: 'http://localhost/' });
    const globals = globalThis as unknown as Record<string, unknown>;
    const previous = NAMES.map(name => Object.getOwnPropertyDescriptor(globals, name));
    const source = window as unknown as Record<string, unknown>;
    for (const name of NAMES) {
        const value = name === 'window' ? window : name.endsWith('_') ? (text: string) => text : source[name];
        Object.defineProperty(globals, name, { value, configurable: true, writable: true });
    }
    // The author accepts whatever the form asks.
    Object.assign(window, { confirm: () => true });
    // Not implemented by happy-dom.
    window.HTMLElement.prototype.scrollIntoView = () => {};
    return () => {
        NAMES.forEach((name, position) => {
            const descriptor = previous[position];
            if (descriptor) Object.defineProperty(globals, name, descriptor);
            else delete globals[name];
        });
        window.close();
    };
}

/** Replace a global that may not be there: other specs delete `navigator`. Returns the function that puts it back. */
export function replaceGlobal(name: string, value: unknown): () => void {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    return () => {
        if (before) Object.defineProperty(globalThis, name, before);
        else delete (globalThis as Record<string, unknown>)[name];
    };
}

export const query = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Not found: ${selector}`);
    return element;
};

/** Button by its visible text or its accessible name. */
export const buttonNamed = (name: string, root: ParentNode = document): HTMLButtonElement => {
    const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(item =>
        (item.getAttribute('aria-label') ?? item.textContent ?? '').endsWith(name),
    );
    if (!found) throw new Error(`Button not found: ${name}`);
    return found;
};

export const type = (control: HTMLInputElement | HTMLTextAreaElement, text: string): void => {
    control.focus();
    control.value = text;
    control.dispatchEvent(new Event('input', { bubbles: true }));
};
