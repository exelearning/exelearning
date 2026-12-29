import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { buttonNamed, installDom, query, type } from '../testing/dom';
import { button } from './dom';
import { textField } from './fields';
import { EditionForm } from './form';
import { itemList } from './itemList';

interface Item {
    id: string;
    text: string;
}

describe('list of items', () => {
    let restore: () => void;
    let form: EditionForm<Item[]>;
    let items: Item[];
    const open = (...texts: string[]) => {
        items = texts.map((text, position) => ({ id: `i${position + 1}`, text }));
        let created = 0;
        form = new EditionForm(document.body, items, [
            {
                id: 'one',
                title: 'One',
                render: form =>
                    itemList(form, {
                        items,
                        path: 'items',
                        itemName: position => `Item ${position}`,
                        addLabel: 'Add item',
                        deleteQuestion: 'Sure?',
                        isBlank: item => !item.text,
                        create: () => ({ id: `new${++created}`, text: '' }),
                        duplicate: item => ({ id: `${item.id}-copy`, text: item.text }),
                        summary: item => item.text,
                        aiNote: item =>
                            ({ AI: { text: 'Look', pending: true }, Seen: { text: 'By AI', spoken: 'By AI, seen' } })[
                                item.text
                            ],
                        tools: [button({ label: 'Tool', onClick: () => {} })],
                        renderItem: (item, path) => [
                            textField(form, { target: item, key: 'text', path: `${path}.text`, label: 'Text' }),
                        ],
                        firstField: path => `${path}.text`,
                    }),
            },
        ]);
    };
    const texts = () => items.map(item => item.text);
    const toggles = () => [...document.querySelectorAll<HTMLButtonElement>('.exe-kit-item-toggle')];
    const unfolded = () => toggles().map(toggle => toggle.getAttribute('aria-expanded') === 'true');

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => {
        form?.destroy();
        restore();
    });

    it('opens a single item, and shows several as a list', () => {
        open('A');
        expect(unfolded()).toEqual([true]);
        form.destroy();
        open('A', 'B');
        expect(unfolded()).toEqual([false, false]);
        toggles()[1].click();
        expect(unfolded()).toEqual([false, true]);
        buttonNamed('Expand all').click();
        expect(unfolded()).toEqual([true, true]);
        buttonNamed('Collapse all').click();
        expect(unfolded()).toEqual([false, false]);
    });

    it('names each item with what is written in it', () => {
        open('A');
        expect(toggles()[0].getAttribute('aria-label')).toBe('Item 1: A');
        type(query<HTMLInputElement>('.exe-kit-item-body input'), '');
        expect(toggles()[0].getAttribute('aria-label')).toBe('Item 1');
    });

    it('says which items an assistant wrote, and makes those that need a look stand out, also to screen readers', () => {
        open('A', 'AI', 'Seen');
        const notes = toggles().map(toggle => toggle.querySelector('.exe-kit-item-note'));
        expect(notes.map(note => note?.textContent)).toEqual([undefined, 'Look', 'By AI']);
        expect(notes.map(note => note?.classList.contains('is-pending'))).toEqual([undefined, true, false]);
        expect(toggles()[1].getAttribute('aria-label')).toBe('Item 2: AI (Look)');
        expect(toggles()[2].getAttribute('aria-label')).toBe('Item 3: Seen (By AI, seen)');
        expect(buttonNamed('Tool').nextElementSibling).toBe(buttonNamed('Expand all'));
    });

    it('adds and duplicates items, and takes the author to the new one', () => {
        open('A', 'B');
        buttonNamed('Duplicate: Item 1').click();
        expect(items.map(item => item.id)).toEqual(['i1', 'i1-copy', 'i2']);
        buttonNamed('Add item').click();
        expect(items.at(-1)?.id).toBe('new1');
        expect(unfolded()).toEqual([false, true, false, true]);
        expect(document.activeElement?.getAttribute('data-kit-path')).toBe('items.new1.text');
    });

    it('moves items, except beyond the ends', () => {
        open('A', 'B', 'C');
        buttonNamed('Move up: Item 1').click();
        buttonNamed('Move down: Item 3').click();
        expect(texts()).toEqual(['A', 'B', 'C']);
        buttonNamed('Move down: Item 1').click();
        expect(texts()).toEqual(['B', 'A', 'C']);
        buttonNamed('Move up: Item 3').click();
        expect(texts()).toEqual(['B', 'C', 'A']);
    });

    it('asks before deleting an item with something written, and keeps the focus in the list', () => {
        open('A', '', 'C');
        const asked: string[] = [];
        let answer = false;
        const confirm = (question: string) => {
            asked.push(question);
            return answer;
        };
        Object.assign(window, { confirm });
        buttonNamed('Delete: Item 2').click();
        expect([texts(), asked]).toEqual([['A', 'C'], []]);
        expect(document.activeElement).toBe(toggles()[1]);
        buttonNamed('Delete: Item 1').click();
        expect(texts()).toEqual(['A', 'C']);
        answer = true;
        buttonNamed('Delete: Item 1').click();
        buttonNamed('Delete: Item 1').click();
        expect([texts(), asked.length]).toEqual([[], 3]);
        expect(document.activeElement).toBe(buttonNamed('Add item'));
    });

    it('drops a dragged item where the pointer is, and leaves it with Escape', () => {
        open('A', 'B', 'C');
        const drag = (y: number) => {
            const sections = [...document.querySelectorAll<HTMLElement>('.exe-kit-item')];
            sections.forEach((section, position) => {
                section.getBoundingClientRect = () => ({ top: position * 10, height: 10 }) as DOMRect;
            });
            const handle = query('.exe-kit-drag', sections[0]);
            const pointer = (name: string) =>
                handle.dispatchEvent(Object.assign(new Event(name), { button: 0, pointerId: 1, clientY: y }));
            pointer('pointerdown');
            pointer('pointermove');
            return { pointer, sections };
        };
        const left = drag(17);
        expect(left.sections[2].classList.contains('is-drop-before')).toBe(true);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        left.pointer('pointerup');
        expect(texts()).toEqual(['A', 'B', 'C']);
        const dropped = drag(99);
        expect(dropped.sections[2].classList.contains('is-drop-after')).toBe(true);
        dropped.pointer('pointerup');
        expect(texts()).toEqual(['B', 'C', 'A']);
    });
});
