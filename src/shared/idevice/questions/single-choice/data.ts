import { asArray, asString, isRecord, newId } from '../../data';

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

export function parseSingleChoice(raw: unknown): SingleChoiceQuestion {
    const source = isRecord(raw) ? raw : {};
    const options = asArray(source.options)
        .filter(isRecord)
        .map(option => ({ id: asString(option.id) || newId(), text: asString(option.text) }));
    while (options.length < MIN_OPTIONS) options.push(createOption());
    const correct = asString(source.correctOptionId);
    return {
        id: asString(source.id) || newId(),
        type: 'single-choice',
        text: asString(source.text),
        options,
        correctOptionId: options.some(option => option.id === correct) ? correct : '',
        feedbackRight: asString(source.feedbackRight),
        feedbackWrong: asString(source.feedbackWrong),
        hint: asString(source.hint),
    };
}
