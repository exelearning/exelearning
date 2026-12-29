import type { BooleanKey, NumberKey, StringKey } from '../contract.types';
import { h } from './dom';
import type { EditionForm } from './form';
import { icon } from './icons';

/** What a field needs of its form, whatever the data of the iDevice. */
export type FieldForm = Pick<EditionForm<unknown>, 'fieldId' | 'touch' | 'refresh' | 'render' | 'redraw' | 'signal'>;

export interface FieldOptions {
    path: string;
    label: string;
    /** Short explanation, always visible. */
    help?: string;
    /** For assistive technology. The section decides, in `validate`, what is missing. */
    required?: boolean;
    /** Only read by assistive technology, when the title of the group already says it. */
    labelHidden?: boolean;
    /** Help under the field instead of over it, as in the grid of texts, where fields of a row must stay level. */
    helpBelow?: boolean;
}

/**
 * Where a field explains its error. It stays empty and hidden until the form fills it in. By default only assistive
 * technology reads it: the field is already marked and the summary says what is missing. `visible` is for what a mark
 * on the field does not explain, such as a choice still to be made; the message then takes the place of the help.
 */
export const fieldError = (form: FieldForm, path: string, visible = false): HTMLElement =>
    h('p', {
        class: visible ? 'exe-kit-error' : 'exe-kit-sr',
        id: `${form.fieldId(path)}-error`,
        'data-kit-error': path,
        hidden: true,
    });

/** Marks a required field before anything is missing. Assistive technology gets `aria-required` instead. */
export const requiredMark = (): HTMLElement => h('span', { class: 'exe-kit-required', 'aria-hidden': 'true' }, '*');

/** Help that gives way to the error of `path` when there is one, so nothing below moves. */
export const helpFor = (path: string, text: string): HTMLElement =>
    h('p', { class: 'exe-kit-help', 'data-kit-help': path }, text);

export const controlAttributes = (form: FieldForm, { path, help, required }: FieldOptions) => ({
    id: form.fieldId(path),
    class: 'exe-kit-input',
    'data-kit-path': path,
    'aria-describedby': `${help ? `${form.fieldId(path)}-help ` : ''}${form.fieldId(path)}-error`,
    'aria-required': required ? 'true' : undefined,
});

export const helpText = (form: FieldForm, { path, help }: FieldOptions) =>
    help && h('p', { class: 'exe-kit-help', id: `${form.fieldId(path)}-help` }, help);

const field = (form: FieldForm, options: FieldOptions, control: HTMLElement): HTMLElement =>
    h(
        'div',
        { class: 'exe-kit-field' },
        h('label', { for: control.id }, options.label, options.required && requiredMark()),
        !options.helpBelow && helpText(form, options),
        control,
        options.helpBelow && helpText(form, options),
        fieldError(form, options.path),
    );

/** Keep `target[key]` equal to what the author types. */
export function bindText<T extends object, K extends StringKey<T>>(
    form: FieldForm,
    path: string,
    control: HTMLInputElement | HTMLTextAreaElement,
    target: T,
    key: K,
): void {
    control.value = String(target[key]);
    control.addEventListener('input', () => {
        target[key] = control.value as T[K];
        form.refresh();
    });
    control.addEventListener('blur', () => form.touch(path));
}

export interface TextFieldOptions<T extends object, K extends StringKey<T>> extends FieldOptions {
    target: T;
    key: K;
    multiline?: boolean;
    placeholder?: string;
}

export function textField<T extends object, K extends StringKey<T>>(
    form: FieldForm,
    options: TextFieldOptions<T, K>,
): HTMLElement {
    const attributes = { ...controlAttributes(form, options), placeholder: options.placeholder };
    const control = options.multiline
        ? h('textarea', { ...attributes, rows: '2' })
        : h('input', { ...attributes, type: 'text' });
    bindText(form, options.path, control, options.target, options.key);
    return field(form, options, control);
}

export interface SelectFieldOptions<T extends object, K extends StringKey<T>> extends FieldOptions {
    target: T;
    key: K;
    options: { value: T[K]; label: string }[];
    /** Runs after the value changes and before the section is drawn again. */
    onChange?(): void;
}

export function selectField<T extends object, K extends StringKey<T>>(
    form: FieldForm,
    options: SelectFieldOptions<T, K>,
): HTMLElement {
    const control = h(
        'select',
        controlAttributes(form, options),
        ...options.options.map(item => h('option', { value: String(item.value) }, item.label)),
    );
    control.value = String(options.target[options.key]);
    control.addEventListener('change', () => {
        options.target[options.key] = options.options[control.selectedIndex].value;
        options.onChange?.();
        // Other fields may depend on the choice.
        form.render();
    });
    return field(form, options, control);
}

export interface CheckboxFieldOptions<T extends object, K extends BooleanKey<T>> {
    path: string;
    label: string;
    target: T;
    key: K;
    /** Other fields depend on it: the section is drawn again when it changes. */
    rerender?: boolean;
    /** Runs after the value changes and before the section is drawn again. */
    onChange?(checked: boolean): void;
}

export function checkboxField<T extends object, K extends BooleanKey<T>>(
    form: FieldForm,
    options: CheckboxFieldOptions<T, K>,
): HTMLElement {
    const control = h('input', { type: 'checkbox', id: form.fieldId(options.path), class: 'exe-kit-check' });
    control.checked = Boolean(options.target[options.key]);
    control.addEventListener('change', () => {
        options.target[options.key] = control.checked as T[K];
        options.onChange?.(control.checked);
        if (options.rerender) form.render();
    });
    return h('label', { class: 'exe-kit-check-label' }, control, h('span', {}, options.label));
}

export interface NumberFieldOptions<T extends object, K extends NumberKey<T>> extends FieldOptions {
    target: T;
    key: K;
    min: number;
    max: number;
    step?: number;
    /** Text after the box, such as `%`. */
    unit?: string;
    /** What the value means, e.g. "5 of 10 questions". It follows what is typed. */
    meaning?(value: number): string;
    /** Value kept for whatever was typed; it is shown when the author leaves the field. */
    normalize(value: string): number;
}

/** A number in a range. What is typed is corrected when the author leaves the field, never while typing. */
export function numberField<T extends object, K extends NumberKey<T>>(
    form: FieldForm,
    options: NumberFieldOptions<T, K>,
): HTMLElement {
    const control = h('input', {
        ...controlAttributes(form, options),
        type: 'number',
        class: 'exe-kit-input is-number',
        min: String(options.min),
        max: String(options.max),
        step: String(options.step ?? 1),
        inputmode: options.step && options.step < 1 ? 'decimal' : 'numeric',
    });
    control.value = String(options.target[options.key]);
    const meaning =
        options.meaning &&
        h('output', { for: control.id, class: 'exe-kit-help' }, options.meaning(options.target[options.key] as number));
    const store = () => {
        const value = options.normalize(control.value);
        options.target[options.key] = value as T[K];
        if (meaning) meaning.textContent = options.meaning!(value);
        return value;
    };
    control.addEventListener('input', store);
    control.addEventListener('blur', () => {
        control.value = String(store());
        form.touch(options.path);
    });
    const box = options.unit
        ? h('span', { class: 'exe-kit-number' }, control, h('span', { 'aria-hidden': 'true' }, options.unit), meaning)
        : control;
    return h(
        'div',
        { class: 'exe-kit-field' },
        h(
            'label',
            { for: control.id, class: options.labelHidden ? 'exe-kit-sr' : undefined },
            options.label,
            options.required && requiredMark(),
        ),
        helpText(form, options),
        box,
        fieldError(form, options.path),
    );
}

export interface RadioFieldOptions<T extends object, K extends keyof T> extends FieldOptions {
    target: T;
    key: K;
    options: { value: T[K]; label: string; help?: string }[];
}

/** One choice among a few, all of them in view. The section is drawn again on change: other fields may depend on it. */
export function radioField<T extends object, K extends keyof T>(
    form: FieldForm,
    options: RadioFieldOptions<T, K>,
): HTMLElement {
    const id = form.fieldId(options.path);
    const choices = options.options.map((choice, position) => {
        const control = h('input', {
            type: 'radio',
            name: id,
            id: `${id}-${position}`,
            class: 'exe-kit-radio',
            'aria-describedby': choice.help ? `${id}-${position}-help` : undefined,
        });
        control.checked = options.target[options.key] === choice.value;
        control.addEventListener('change', () => {
            if (!control.checked) return;
            options.target[options.key] = choice.value;
            form.render();
        });
        return h(
            'div',
            { class: 'exe-kit-choice' },
            h('label', { class: 'exe-kit-check-label' }, control, h('span', {}, choice.label)),
            choice.help && h('p', { class: 'exe-kit-help', id: `${id}-${position}-help` }, choice.help),
        );
    });
    return h(
        'fieldset',
        {
            class: 'exe-kit-field exe-kit-choices',
            id,
            'data-kit-path': options.path,
            'aria-describedby': options.help ? `${id}-help` : undefined,
        },
        h('legend', { class: options.labelHidden ? 'exe-kit-sr' : undefined }, options.label),
        helpText(form, options),
        ...choices,
        fieldError(form, options.path),
    );
}

/** Optional fields, folded unless they already hold something. */
// Open or closed, by path, for as long as the form lives: drawing the form again must not close what the author opened.
const optionalState = new WeakMap<FieldForm, Map<string, boolean>>();

/**
 * Fields that can be left empty, behind a line that opens them. `open` applies the first time: usually, whether any of
 * them has a value.
 */
export function optionalFields(
    form: FieldForm,
    options: { path: string; title: string; open: boolean },
    ...fields: Node[]
): HTMLElement {
    const opened = optionalState.get(form) ?? new Map<string, boolean>();
    optionalState.set(form, opened);
    const open = opened.get(options.path) ?? options.open;
    const element = h(
        'details',
        { class: 'exe-kit-optional', open },
        h('summary', {}, icon('chevron'), options.title),
        h('div', {}, ...fields),
    ) as HTMLDetailsElement;
    element.addEventListener('toggle', () => opened.set(options.path, element.open));
    return element;
}

/** One sentence at the top of a section that says what it is for. */
export const sectionIntro = (text: string): HTMLElement => h('p', { class: 'exe-kit-intro' }, text);

/**
 * Way out for what the catalogue does not cover: the iDevice draws the control, and the kit still provides its label,
 * its help, its error and the focus when saving fails.
 */
export function customField(form: FieldForm, options: FieldOptions & { mount(host: HTMLElement): void }): HTMLElement {
    const id = form.fieldId(options.path);
    const host = h('div', {
        ...controlAttributes(form, { ...options, required: false }),
        class: 'exe-kit-custom',
        role: 'group',
        tabindex: '-1',
        'aria-labelledby': `${id}-label`,
    });
    options.mount(host);
    host.addEventListener('focusout', event => {
        if (!host.contains(event.relatedTarget as Node | null)) form.touch(options.path);
    });
    return h(
        'div',
        { class: 'exe-kit-field' },
        h('span', { class: 'exe-kit-label', id: `${id}-label` }, options.label),
        helpText(form, options),
        host,
        fieldError(form, options.path),
    );
}
