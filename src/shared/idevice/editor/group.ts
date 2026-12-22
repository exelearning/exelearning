import { h } from './dom';
import type { FieldForm } from './fields';
import { REVEAL_EVENT } from './form';
import { icon } from './icons';

export interface GroupOptions {
    /** Unique in the form: it keeps the group open or folded while the section is drawn again. */
    id: string;
    title: string;
    /** Open the first time it is drawn. Groups of common use are open; what is seldom used starts folded. */
    open?: boolean;
}

// Open or folded, by group, for as long as the form lives.
const state = new WeakMap<FieldForm, Map<string, boolean>>();

/**
 * Fields that belong together, under a title that folds and unfolds them. The title is the legend of a fieldset, so
 * the fields are announced as a group, and a button inside it says whether the group is open. Fields left out by a
 * condition (`false`, `null`, `undefined`) are skipped.
 */
export function group(
    form: FieldForm,
    options: GroupOptions,
    ...fields: (Node | false | null | undefined)[]
): HTMLElement {
    const groups = state.get(form) ?? new Map<string, boolean>();
    state.set(form, groups);
    if (!groups.has(options.id)) groups.set(options.id, options.open ?? true);

    const id = form.fieldId(`group-${options.id}`);
    const body = h('div', { class: 'exe-kit-group-body', id: `${id}-body`, 'data-kit-reveal': true }, ...fields);
    const toggle = h(
        'button',
        { type: 'button', class: 'exe-kit-group-toggle', id, 'aria-controls': body.id },
        icon('chevron'),
        h('span', {}, options.title),
    );
    const element = h(
        'fieldset',
        { class: 'exe-kit-group', 'data-kit-group': options.id },
        h('legend', {}, toggle),
        body,
    );
    const show = (open: boolean) => {
        groups.set(options.id, open);
        body.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        element.classList.toggle('is-open', open);
    };
    show(groups.get(options.id) ?? true);
    toggle.addEventListener('click', () => show(!groups.get(options.id)));
    // Saving with an error inside takes the author there: the group opens first.
    body.addEventListener(REVEAL_EVENT, () => show(true));
    return element;
}
