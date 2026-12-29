import { type IconName, icon } from './icons';

type Child = Node | string | false | null | undefined;
type Attributes = Record<string, string | boolean | undefined>;

/**
 * Create an element. `true` sets an empty attribute; `false` and `undefined` leave it out. Text is always text, never
 * markup.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attributes: Attributes = {},
    ...children: Child[]
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (value === true) element.setAttribute(name, '');
        else if (typeof value === 'string') element.setAttribute(name, value);
    }
    for (const child of children) if (child) element.append(child);
    return element;
}

/** Text only for assistive technology. */
export const hiddenText = (text: string): HTMLElement => h('span', { class: 'exe-kit-sr' }, text);

export interface ButtonOptions {
    label: string;
    onClick(): void;
    icon?: IconName;
    /**
     * `add`: adds something to a list, styled like the Save button of the iDevice. `quiet`: secondary action inside a
     * form. `icon`: only the icon is seen, the label is still announced.
     */
    kind?: 'normal' | 'add' | 'quiet' | 'icon';
    danger?: boolean;
    /** It can still be focused, so the focus is not lost when an action becomes unavailable. */
    unavailable?: boolean;
    id?: string;
}

export function button(options: ButtonOptions): HTMLButtonElement {
    const kind = options.kind ?? 'normal';
    const iconOnly = kind === 'icon';
    const element = h(
        'button',
        {
            type: 'button',
            id: options.id,
            class: `exe-kit-button is-${kind}${options.danger ? ' is-danger' : ''}`,
            'aria-label': iconOnly ? options.label : undefined,
            title: iconOnly ? options.label : undefined,
            'aria-disabled': options.unavailable ? 'true' : undefined,
        },
        options.icon && icon(options.icon),
        !iconOnly && options.label,
    );
    element.addEventListener('click', () => {
        if (!options.unavailable) options.onClick();
    });
    return element;
}
