import { format } from '../format';
import { isBlank, isPlainHtml, plainTextOf, type RichText } from '../richText';
import { richHtml } from '../runtime/html';
import { confirmLoss } from './confirm';
import { button, h } from './dom';
import { controlAttributes, type FieldForm, type FieldOptions, fieldError, helpText, requiredMark } from './fields';
import { FOCUS_EVENT } from './form';
import { openTextEditor, type TextEditor } from './textEditor';

/** Keys of `T` whose value is a text with format. */
type RichTextKey<T> = { [K in keyof T]-?: RichText extends T[K] ? K : never }[keyof T];

export interface RichTextFieldOptions<T extends object, K extends RichTextKey<T>> extends FieldOptions {
    target: T;
    key: K;
    /** `optional`: plain text, and the editor when the author asks for it. `always`: the editor from the start. */
    editor: 'optional' | 'always';
}

export function richTextField<T extends object, K extends RichTextKey<T>>(
    form: FieldForm,
    options: RichTextFieldOptions<T, K>,
): HTMLElement {
    const { target, key, path } = options;
    const read = () => target[key] as RichText;
    const write = (text: RichText) => {
        target[key] = text as T[K];
        form.refresh();
    };
    const id = form.fieldId(path);
    const element = h('div', { class: `exe-kit-field exe-kit-rich is-${options.editor}` });
    let editor: TextEditor | null = null;

    const change = (text: RichText) => {
        editor?.close();
        write(text);
        form.redraw(element, draw());
    };

    const toPlain = () => {
        const text = read();
        const remove = () => {
            change(plainTextOf(text));
            document.getElementById(id)?.focus();
        };
        if (typeof text === 'string' || isBlank(text) || isPlainHtml(text.value)) return remove();
        confirmLoss(
            _('Plain text'),
            _("Only the text will be kept, without format, images or other elements. This can't be undone. Continue?"),
            remove,
        );
    };

    function draw(): Node[] {
        const text = read();
        const formatted = options.editor === 'always' || typeof text !== 'string';
        const control = h('textarea', { ...controlAttributes(form, options), rows: '2' });
        const label = h('label', { for: id }, options.label, options.required && requiredMark());
        editor = null;
        if (formatted) {
            const html = richHtml(text);
            control.value = html;
            const save = (value: string) => {
                const next: RichText = { format: 'html', value };
                write(options.editor === 'always' && isBlank(next) ? '' : next);
            };
            // Without the editor, or while it opens, the HTML itself can be edited.
            control.addEventListener('input', () => save(control.value));
            editor = openTextEditor(control, {
                // As if it were typed here, so that whoever listens to the fields finds out.
                onInput: value => {
                    control.value = value;
                    control.dispatchEvent(new Event('input', { bubbles: true }));
                },
                onBlur: () => form.touch(path),
                signal: form.signal,
            });
            label.addEventListener('click', event => {
                if (editor?.focus()) event.preventDefault();
            });
            control.addEventListener(FOCUS_EVENT, event => {
                if (!editor?.focus()) return;
                event.preventDefault();
                element.scrollIntoView({ block: 'center' });
            });
        } else {
            control.value = text;
            control.addEventListener('input', () => write(control.value));
        }
        control.addEventListener('blur', () => form.touch(path));

        const toggle =
            options.editor === 'optional' &&
            button({
                id: `${id}-format`,
                label: formatted ? _('Plain text') : _('Editor'),
                kind: 'quiet',
                onClick: () => {
                    if (formatted) return toPlain();
                    change({ format: 'html', value: richHtml(read()) });
                    editor?.focus();
                },
            });
        // Heard with the name of its field: there is one in each.
        if (toggle) toggle.setAttribute('aria-label', format(_('%1: %2'), options.label, toggle.textContent ?? ''));
        const help = helpText(form, options);
        return [
            h('div', { class: 'exe-kit-rich-head' }, label, toggle),
            ...(help ? [help] : []),
            control,
            fieldError(form, path),
        ];
    }

    element.append(...draw());
    return element;
}
