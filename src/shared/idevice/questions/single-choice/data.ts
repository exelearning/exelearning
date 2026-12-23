import { asArray, asId, asString, isRecord, newId, withUniqueIds } from '../../data';
import type { Question, QuestionData } from '../data';

export interface ChoiceOption {
    id: string;
    text: string;
}

/** One question with one right option. Every text is plain text. */
export interface SingleChoiceQuestion extends Question {
    type: 'single-choice';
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
 * the stored one, or empty: read questions as a list, with `parseList`, which completes it.
 */
export function parseSingleChoice(raw: unknown): SingleChoiceQuestion {
    const source = isRecord(raw) ? raw : {};
    const stored = asArray(source.options)
        .filter(isRecord)
        .map(option => ({ id: asId(option.id), text: asString(option.text) }));
    while (stored.length < MIN_OPTIONS) stored.push({ id: '', text: '' });
    const options = withUniqueIds(stored, 'o');
    // The answer can only point to an option stored with that id: an id given here depends on the position, and a
    // repeated id belongs to its first option. Data that marks the answer must give the options their ids.
    const correct = asId(source.correctOptionId);
    const answer = options.find((option, position) => option.id === correct && stored[position].id === correct);
    return {
        id: asId(source.id),
        type: 'single-choice',
        text: asString(source.text),
        options,
        correctOptionId: answer ? correct : '',
        feedbackRight: asString(source.feedbackRight),
        feedbackWrong: asString(source.feedbackWrong),
        hint: asString(source.hint),
    };
}

/** Copy with ids of its own; the right option is still the right one. */
export function duplicateSingleChoice(question: SingleChoiceQuestion): SingleChoiceQuestion {
    const options = question.options.map(option => ({ ...option, id: newId() }));
    const correct = question.options.findIndex(option => option.id === question.correctOptionId);
    return { ...question, id: newId(), options, correctOptionId: options[correct]?.id ?? '' };
}

export const singleChoiceData: QuestionData<SingleChoiceQuestion> = {
    type: 'single-choice',
    create: createSingleChoice,
    parse: parseSingleChoice,
    duplicate: duplicateSingleChoice,
};
