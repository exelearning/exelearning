import { format } from '../format';
import { aiAvailable } from './aiAssistants';
import { type AiSource, aiPanel } from './aiPanel';
import { confirmLoss } from './confirm';
import { button, h } from './dom';
import { fieldError } from './fields';
import { type EditionForm, REVEAL_EVENT } from './form';
import { type IconName, icon } from './icons';
import { showWithMath } from './math';

/** What the line of an item says about its origin. */
export interface ItemNote {
    text: string;
    /** What screen readers say, if it is more than what is seen. It has to include `text`. */
    spoken?: string;
    /** Whether the author still has something to do about it: it stands out. */
    pending?: boolean;
}

export interface ItemListOptions<T, I extends { id: string }> {
    items: I[];
    /** Path of the list. The path of each item is `path.id`. */
    path: string;
    /** Name of the item in that position, from 1, e.g. `n => format(_('Question %s'), n)`. */
    itemName(position: number): string;
    addLabel: string;
    /** Question to confirm that an item is deleted. */
    deleteQuestion: string;
    /** Whether nothing has been written in the item: it is deleted without asking. */
    isBlank(item: I): boolean;
    create(): I;
    duplicate(item: I): I;
    /** One line that tells the item apart when it is folded, e.g. the start of the statement. */
    summary(item: I): string;
    /** Said at the end of that line about an item written by an AI assistant, e.g. that it has not been reviewed. */
    aiNote?(item: I): ItemNote | undefined;
    /** Buttons for the whole list, over it, when it has several items. */
    tools?: Node[];
    renderItem(item: I, path: string): Node[];
    /** Path of the field that gets the focus when an item is added or visited. */
    firstField(path: string): string;
    /** What it takes to create items with AI. Without it, that is not offered. With it, `validate` of the section has
     * to include `pendingAnswer`, or an answer pasted and not added would be lost on saving. */
    ai?: AiSource<I>;
}

/** Items unfolded in each list. Kept apart from the data, and alive while the list is, across renders. */
const unfolded = new WeakMap<object, Set<string>>();

/**
 * A list filled in item by item, one under the other. Each item folds into one line, and any number of them can be
 * open at once. Items move with their buttons or by dragging them by the handle.
 */
export function itemList<T, I extends { id: string }>(form: EditionForm<T>, options: ItemListOptions<T, I>): Node[] {
    const { items } = options;
    const pathOf = (item: I) => `${options.path}.${item.id}`;
    const nameOf = (position: number) => options.itemName(position + 1);
    const visit = (item: I) => form.focus(options.firstField(pathOf(item)));

    // A single item is there to be filled in; several are first seen as a list.
    const open = unfolded.get(items) ?? new Set(items.length === 1 ? [items[0].id] : []);
    unfolded.set(items, open);
    const isOpen = (item: I) => open.has(item.id);

    const insert = (position: number, item: I) => {
        items.splice(position, 0, item);
        open.add(item.id);
        form.render();
        visit(item);
    };
    const move = (from: number, to: number) => {
        if (to === from || to < 0 || to >= items.length) return;
        const [item] = items.splice(from, 1);
        items.splice(to, 0, item);
        form.render();
        document.getElementById(`${form.fieldId(pathOf(item))}-title`)?.scrollIntoView({ block: 'nearest' });
        form.announce(format(_('%1 of %2'), nameOf(to), items.length));
    };
    const remove = (position: number) => {
        items.splice(position, 1);
        form.render();
        const neighbour = items[Math.min(position, items.length - 1)];
        if (neighbour) document.getElementById(`${form.fieldId(pathOf(neighbour))}-title`)?.focus();
        else form.focus(options.path);
        form.announce(format(_('Deleted: %s'), nameOf(position)));
    };
    const askToRemove = (position: number) => {
        if (options.isBlank(items[position])) return remove(position);
        confirmLoss(format(_('Delete: %s'), nameOf(position)), options.deleteQuestion, () => remove(position));
    };

    const foldAll = button({
        id: `${form.fieldId(options.path)}-fold`,
        label: '',
        kind: 'quiet',
        onClick: () => {
            const unfold = !items.every(isOpen);
            for (const item of items) {
                if (unfold) open.add(item.id);
                else open.delete(item.id);
            }
            form.render();
        },
    });
    const updateFoldAll = () => {
        foldAll.textContent = items.every(isOpen) ? _('Collapse all') : _('Expand all');
    };

    // Dragging by the handle, with pointer events: mouse, touch and pen alike, a drop anywhere along the list, and the
    // list scrolls when the pointer nears its edge. The keyboard has the Move up and Move down buttons.
    const sections: HTMLElement[] = [];
    const folds: (() => void)[] = [];
    const clearDrop = () => {
        for (const section of sections) section.classList.remove('is-drop-before', 'is-drop-after');
    };
    /** Where the dragged item would go, counted in the list without it. */
    const dropIndex = (from: number, y: number) =>
        sections.filter((section, index) => {
            if (index === from) return false;
            const box = section.getBoundingClientRect();
            return y > box.top + box.height / 2;
        }).length;
    const showDrop = (from: number, to: number) => {
        clearDrop();
        const others = sections.filter((_section, index) => index !== from);
        if (to < others.length) others[to].classList.add('is-drop-before');
        else others.at(-1)?.classList.add('is-drop-after');
    };
    const scrollerOf = (element: HTMLElement): HTMLElement | null => {
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            if (/(auto|scroll)/.test(window.getComputedStyle(parent).overflowY)) return parent;
        }
        return null;
    };
    const EDGE = 48;
    const followPointer = (scroller: HTMLElement | null, y: number) => {
        if (!scroller) return;
        const box = scroller.getBoundingClientRect();
        if (y < box.top + EDGE) scroller.scrollTop -= 12;
        else if (y > box.bottom - EDGE) scroller.scrollTop += 12;
    };
    const startDrag = (handle: HTMLElement, from: number, event: PointerEvent) => {
        if (event.button !== 0 || items.length < 2) return;
        event.preventDefault();
        const section = sections[from];
        const scroller = scrollerOf(section);
        // Keeps the moves coming to the handle wherever the pointer goes. It throws for a pointer already released.
        try {
            handle.setPointerCapture(event.pointerId);
        } catch {}
        section.classList.add('is-dragged');
        let to = from;
        const events = new AbortController();
        const finish = (drop: boolean) => {
            events.abort();
            section.classList.remove('is-dragged');
            clearDrop();
            if (drop) move(from, to);
        };
        handle.addEventListener(
            'pointermove',
            moving => {
                to = dropIndex(from, moving.clientY);
                showDrop(from, to);
                followPointer(scroller, moving.clientY);
            },
            { signal: events.signal },
        );
        handle.addEventListener('pointerup', () => finish(true), { signal: events.signal });
        handle.addEventListener('pointercancel', () => finish(false), { signal: events.signal });
        form.signal.addEventListener('abort', () => finish(false), { signal: events.signal });
        document.addEventListener(
            'keydown',
            key => {
                if (key.key === 'Escape') finish(false);
            },
            { signal: events.signal },
        );
    };

    const renderItem = (item: I, position: number) => {
        const id = form.fieldId(pathOf(item));
        const unfoldedNow = isOpen(item);
        const action = (suffix: string, label: string, name: IconName, onClick: () => void, unavailable = false) =>
            button({
                id: `${id}-${suffix}`,
                label: format(label, nameOf(position)),
                icon: name,
                kind: 'icon',
                danger: suffix === 'delete',
                unavailable,
                onClick,
            });

        const summary = h('span', { class: 'exe-kit-item-summary' });
        const note = options.aiNote?.(item);
        const toggle = h(
            'button',
            {
                type: 'button',
                id: `${id}-title`,
                class: 'exe-kit-item-toggle',
                'aria-expanded': String(unfoldedNow),
                'aria-controls': `${id}-body`,
                'data-kit-item': pathOf(item),
            },
            icon('chevron'),
            h('span', { class: 'exe-kit-item-name' }, nameOf(position)),
            summary,
            note &&
                h('span', { class: `exe-kit-item-note${note.pending ? ' is-pending' : ''}` }, icon('ai'), note.text),
        );
        // Heard as one sentence, "Question 1: statement", in the order and punctuation of each language.
        const showSummary = (wait?: number) => {
            const text = options.summary(item).trim();
            showWithMath(summary, text, wait);
            const name = text ? format(_('%1: %2'), nameOf(position), text) : nameOf(position);
            toggle.setAttribute('aria-label', note ? format(_('%1 (%2)'), name, note.spoken ?? note.text) : name);
        };
        showSummary();
        const body = h(
            'div',
            { class: 'exe-kit-item-body', id: `${id}-body`, 'data-kit-reveal': true, hidden: !unfoldedNow },
            ...options.renderItem(item, pathOf(item)),
        );
        const handle = h('span', { class: 'exe-kit-drag' }, icon('drag'));
        const section = h(
            'section',
            { class: `exe-kit-item${unfoldedNow ? ' is-open' : ''}`, 'aria-labelledby': `${id}-title` },
            h(
                'div',
                { class: 'exe-kit-item-head' },
                handle,
                h('h3', {}, toggle),
                action('up', _('Move up: %s'), 'arrowUp', () => move(position, position - 1), position === 0),
                action(
                    'down',
                    _('Move down: %s'),
                    'arrowDown',
                    () => move(position, position + 1),
                    position === items.length - 1,
                ),
                action('copy', _('Duplicate: %s'), 'duplicate', () => insert(position + 1, options.duplicate(item))),
                action('delete', _('Delete: %s'), 'delete', () => askToRemove(position)),
            ),
            body,
        );

        const setOpen = (value: boolean) => {
            if (value) open.add(item.id);
            else open.delete(item.id);
            body.hidden = !value;
            toggle.setAttribute('aria-expanded', String(value));
            section.classList.toggle('is-open', value);
            updateFoldAll();
        };
        toggle.addEventListener('click', () => setOpen(!isOpen(item)));
        folds[position] = () => setOpen(false);
        body.addEventListener(REVEAL_EVENT, () => setOpen(true));
        body.addEventListener('input', () => showSummary(400));

        handle.addEventListener('pointerdown', event => startDrag(handle, position, event));
        sections[position] = section;
        return section;
    };

    const add = button({
        id: form.fieldId(options.path),
        label: options.addLabel,
        icon: 'add',
        kind: 'add',
        onClick: () => insert(items.length, options.create()),
    });
    add.dataset.kitPath = options.path;
    const ai =
        options.ai &&
        aiAvailable() &&
        aiPanel(form, {
            items,
            path: options.path,
            source: options.ai,
            isBlank: options.isBlank,
            foldItems: () => {
                for (const fold of folds) fold();
            },
            // Folded, as in any list, so that all of them are seen.
            show: item => {
                const title = document.getElementById(`${form.fieldId(pathOf(item))}-title`);
                title?.scrollIntoView({ block: 'center' });
                title?.focus({ preventScroll: true });
            },
        });
    updateFoldAll();

    return [
        ...(items.length > 1 ? [h('div', { class: 'exe-kit-list-tools' }, ...(options.tools ?? []), foldAll)] : []),
        ...items.flatMap((item, position) => {
            const section = renderItem(item, position);
            return ai && ai.added?.before === item.id ? [ai.added.line, section] : [section];
        }),
        h('div', { class: 'exe-kit-add' }, add, ai && ai.toggle, fieldError(form, options.path, true)),
        ...(ai ? [ai.panel] : []),
    ];
}
