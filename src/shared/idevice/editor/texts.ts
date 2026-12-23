import { type TextData, type TextValues, UNSUPPORTED_KEY } from '../texts';
import { h } from './dom';
import { type FieldForm, sectionIntro, textField } from './fields';
import type { Section } from './form';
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

/**
 * Texts that only matter when a feature is used, such as grading: after the others, folded under a title of their
 * own, and open when the author has changed any of them.
 */
export interface TextGroup<K extends string> {
    id: string;
    title: string;
    definitions: TextDefinition<K>[];
}

/**
 * Default texts to store: the export cannot translate. With them goes the notice for earlier versions, which is not a
 * text of the activity and cannot be changed by the author.
 */
export const defaultTexts = <K extends string>(definitions: TextDefinition<K>[]): TextValues<K> =>
    ({
        ...Object.fromEntries(definitions.map(definition => [definition.key, definition.default])),
        [UNSUPPORTED_KEY]: c_(
            'This activity was created with a later version of eXeLearning. Please update eXeLearning to view or edit it.',
        ),
    }) as TextValues<K>;

/** Fields side by side, as many columns as fit: there may be dozens of texts. */
function textGrid<K extends string>(form: FieldForm, target: TextValues<K>, definitions: TextDefinition<K>[]) {
    return h(
        'div',
        { class: 'exe-kit-text-grid' },
        ...definitions.map(item =>
            textField(form, {
                target,
                key: item.key,
                path: `texts.${item.key}`,
                label: item.label,
                help: item.help,
                helpBelow: true,
                placeholder: item.default,
            }),
        ),
    );
}

/**
 * The Texts tab: every text the learner reads, so that the author can change any of them, also those that eXe has not
 * translated into the language of the content. Seldom used, so it is a secondary section: put it last.
 */
export function textsSection<T extends TextData<K>, K extends string>(
    definitions: () => TextDefinition<K>[],
    groups: () => TextGroup<K>[] = () => [],
): Section<T> {
    return {
        id: 'texts',
        title: _('Texts'),
        secondary: true,
        render: form => [
            sectionIntro(_('Type your own texts or use the default ones:')),
            textGrid(form, form.data.texts, definitions()),
            ...groups().map(item =>
                group(
                    form,
                    {
                        id: `texts-${item.id}`,
                        title: item.title,
                        open: item.definitions.some(definition => form.data.texts[definition.key]?.trim()),
                    },
                    textGrid(form, form.data.texts, item.definitions),
                ),
            ),
        ],
    };
}
