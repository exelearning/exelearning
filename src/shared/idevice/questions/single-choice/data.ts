import { asArray, asString, isRecord, newId, withUniqueIds } from '../../data';

export interface ChoiceOption {
    id: string;
    text: string;
}

/** One question with one right option. Every text is plain text. */
export interface SingleChoiceQuestion {
    id: string;
    type: 'single-choice';
    text: string;
    options: ChoiceOption[];
    /** Id of the right option. Empty until the author marks one. */
    correctOptionId: string;
    feedbackRight: string;
    feedbackWrong: string;
    hint: string;
}

export const MIN_OPTIONS = 2;

export const createOption = (): ChoiceOption => ({ id: newId(), text: '' });

export const createSingleChoice = (): SingleChoiceQuestion => ({
    id: newId(),
    type: 'single-choice',
    text: '',
    options: Array.from({ length: MIN_OPTIONS }, createOption),
    correctOptionId: '',
    feedbackRight: '',
    feedbackWrong: '',
    hint: '',
});

/**
 * Read one question. Its options get ids of their own (`o1`, `o2`…) when they lack them. The id of the question is
 * the stored one, or empty: the list it belongs to completes it with `withUniqueIds`.
 */
export function parseSingleChoice(raw: unknown): SingleChoiceQuestion {
    const source = isRecord(raw) ? raw : {};
    const stored = asArray(source.options)
        .filter(isRecord)
        .map(option => ({ id: asString(option.id), text: asString(option.text) }));
    while (stored.length < MIN_OPTIONS) stored.push({ id: '', text: '' });
    const options = withUniqueIds(stored, 'o');
    // A repeated option keeps its id only the first time, which is the one the answer points to.
    const correct = asString(source.correctOptionId);
    return {
        id: asString(source.id),
        type: 'single-choice',
        text: asString(source.text),
        options,
        correctOptionId: options.some(option => option.id === correct) ? correct : '',
        feedbackRight: asString(source.feedbackRight),
        feedbackWrong: asString(source.feedbackWrong),
        hint: asString(source.hint),
    };
}
