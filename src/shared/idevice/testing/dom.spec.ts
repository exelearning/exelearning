import { describe, expect, it } from 'bun:test';
import { buttonNamed, installDom, query, replaceGlobal, type } from './dom';

describe('document for the specs', () => {
    it('installs a document and puts back what there was', () => {
        const names = ['document', '_', 'c_'];
        const before = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
        const restore = installDom();
        expect(document.body.childNodes).toHaveLength(0);
        expect([_('One'), c_('Two'), window.confirm('Sure?')]).toEqual(['One', 'Two', true]);
        restore();
        expect(names.map(name => Object.getOwnPropertyDescriptor(globalThis, name))).toEqual(before);
    });

    it('replaces a global and puts it back, also when it was not there', () => {
        const globals = globalThis as Record<string, unknown>;
        const putBack = replaceGlobal('kitProbe', 1);
        const putBackFirst = replaceGlobal('kitProbe', 2);
        expect(globals.kitProbe).toBe(2);
        putBackFirst();
        expect(globals.kitProbe).toBe(1);
        putBack();
        expect('kitProbe' in globals).toBe(false);
    });

    it('finds elements or says which one is missing, and types as an author', () => {
        const restore = installDom();
        document.body.innerHTML = '<input><button>Save</button><button aria-label="Delete: One"></button>';
        const typed: string[] = [];
        const input = query<HTMLInputElement>('input');
        input.addEventListener('input', () => typed.push(input.value));
        type(input, 'A');
        expect([typed, document.activeElement === input]).toEqual([['A'], true]);
        expect(buttonNamed('Save').textContent).toBe('Save');
        expect(buttonNamed('Delete: One').textContent).toBe('');
        expect(() => query('.gone')).toThrow('.gone');
        expect(() => buttonNamed('Gone')).toThrow('Gone');
        restore();
    });
});
