import type { BooleanKey, StringKey } from '../contract';
import { h } from './dom';
import type { EditionForm } from './form';
import { icon } from './icons';

/** What a field needs of its form, whatever the data of the iDevice. */
export type FieldForm = Pick<EditionForm<unknown>, 'fieldId' | 'touch' | 'refresh' | 'render'>;

interface FieldOptions {
    path: string;
    label: string;
    /** Short explanation, always visible. */
    help?: string;
    /** For assistive technology. The section decides, in `validate`, what is missing. */
    required?: boolean;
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

const controlAttributes = (form: FieldForm, { path, help, required }: FieldOptions) => ({
    id: form.fieldId(path),
    class: 'exe-kit-input',
    'data-kit-path': path,
    'aria-describedby': `${help ? `${form.fieldId(path)}-help ` : ''}${form.fieldId(path)}-error`,
    'aria-required': required ? 'true' : undefined,
});

const helpText = (form: FieldForm, { path, help }: FieldOptions) =>
    help && h('p', { class: 'exe-kit-help', id: `${form.fieldId(path)}-help` }, help);

const field = (form: FieldForm, options: FieldOptions, control: HTMLElement): HTMLElement =>
    h(
        'div',
        { class: 'exe-kit-field' },
        h('label', { for: control.id }, options.label, options.required && requiredMark()),
        helpText(form, options),
        control,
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
}

export function checkboxField<T extends object, K extends BooleanKey<T>>(
    form: FieldForm,
    options: CheckboxFieldOptions<T, K>,
): HTMLElement {
    const control = h('input', { type: 'checkbox', id: form.fieldId(options.path), class: 'exe-kit-check' });
    control.checked = Boolean(options.target[options.key]);
    control.addEventListener('change', () => {
        options.target[options.key] = control.checked as T[K];
    });
    return h('label', { class: 'exe-kit-check-label' }, control, h('span', {}, options.label));
}

/** Optional fields, folded unless they already hold something. */
export const optionalFields = (title: string, open: boolean, ...fields: Node[]): HTMLElement =>
    h(
        'details',
        { class: 'exe-kit-optional', open },
        h('summary', {}, icon('chevron'), title),
        h('div', {}, ...fields),
    );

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
