import type { TextValues } from '../texts';
import { type FieldForm, sectionIntro, textField } from './fields';
import { group } from './group';

/**
 * A text the learner reads. Write `label` with `_()` (language of the application) and `default` with `c_()`
 * (language of the content), both as literal strings, so that `make translations` finds them.
 */
export interface TextDefinition<K extends string> {
    key: K;
    label: string;
    default: string;
    /** What the author must keep, such as the `%1` that gets a number. */
    help?: string;
}

/** Texts shown together under a title of their own inside Custom texts, folded. */
export interface TextGroup<K extends string> {
    id: string;
    title: string;
    definitions: TextDefinition<K>[];
}

/** Default texts to store: the export cannot translate. */
export const defaultTexts = <K extends string>(definitions: TextDefinition<K>[]): TextValues<K> =>
    Object.fromEntries(definitions.map(definition => [definition.key, definition.default])) as TextValues<K>;

/**
 * Custom texts: every text the learner reads, so that the author can change any of them, also those that eXe has not
 * translated into the language of the content. Folded, at the end of Settings.
 */
export function customTextsGroup<K extends string>(
    form: FieldForm,
    target: TextValues<K>,
    definitions: TextDefinition<K>[],
    ...more: TextGroup<K>[]
): HTMLElement {
    const fields = (items: TextDefinition<K>[]) =>
        items.map(item =>
            textField(form, {
                target,
                key: item.key,
                path: `texts.${item.key}`,
                label: item.label,
                help: item.help,
                placeholder: item.default,
            }),
        );
    return group(
        form,
        { id: 'texts', title: _('Custom texts'), open: false },
        sectionIntro(_('Type your own texts or use the default ones:')),
        ...fields(definitions),
        ...more.map(item =>
            group(form, { id: `texts-${item.id}`, title: item.title, open: false }, ...fields(item.definitions)),
        ),
    );
}
