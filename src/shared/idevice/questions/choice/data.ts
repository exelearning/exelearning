import { asArray, asId, asString, isRecord, newId, withUniqueIds } from '../../data';
import { asRichText, type RichText } from '../../richText';
import type { Question } from '../data';

export interface ChoiceOption {
    id: string;
    text: string;
}

/** What the questions with options share. Each type adds how it stores the right answer. Options are plain text. */
export interface ChoiceQuestion extends Question {
    options: ChoiceOption[];
    feedbackRight: RichText;
    feedbackWrong: RichText;
    hint: RichText;
}

export const MIN_OPTIONS = 2;

export const createOption = (): ChoiceOption => ({ id: newId(), text: '' });

export const createChoice = <T extends string>(type: T) => ({
    id: newId(),
    type,
    text: '' as RichText,
    options: Array.from({ length: MIN_OPTIONS }, createOption),
    feedbackRight: '' as RichText,
    feedbackWrong: '' as RichText,
    hint: '' as RichText,
});

/**
 * Read what the types share. The options get ids of their own (`o1`, `o2`…) when they lack them. The id of the question
 * is the stored one, or empty: read questions as a list, with `parseList`, which completes it.
 */
export function parseChoice<T extends string>(type: T, source: Record<string, unknown>) {
    const stored = asArray(source.options)
        .filter(isRecord)
        .map(option => ({ id: asId(option.id), text: asString(option.text) }));
    while (stored.length < MIN_OPTIONS) stored.push({ id: '', text: '' });
    const options = withUniqueIds(stored, 'o');
    return {
        question: {
            id: asId(source.id),
            type,
            text: asRichText(source.text),
            options,
            feedbackRight: asRichText(source.feedbackRight),
            feedbackWrong: asRichText(source.feedbackWrong),
            hint: asRichText(source.hint),
        },
        /**
         * Whether an answer can point to that id: only to an option stored with it. An id given here depends on the
         * position, and a repeated id belongs to its first option. Data that marks answers must give the options ids.
         */
        isStored: (id: string): boolean =>
            options.some((option, position) => option.id === id && stored[position].id === id),
    };
}

/** Copy with ids of its own. `idOf` gives the new id of an option of the original. */
export function copyChoice<Q extends ChoiceQuestion>(question: Q) {
    const options = question.options.map(option => ({ ...option, id: newId() }));
    return {
        copy: { ...question, id: newId(), options },
        idOf: (id: string): string => options[question.options.findIndex(option => option.id === id)]?.id ?? '',
    };
}

/** What a question of another type gives to one with options: everything, if it has them too. */
export function choiceFrom<T extends string>(type: T, question: Question) {
    const source = question as Partial<ChoiceQuestion> & Question;
    const empty = createChoice(type);
    return {
        ...empty,
        id: source.id,
        text: source.text,
        options: source.options ?? empty.options,
        feedbackRight: source.feedbackRight ?? '',
        feedbackWrong: source.feedbackWrong ?? '',
        hint: source.hint ?? '',
    };
}
