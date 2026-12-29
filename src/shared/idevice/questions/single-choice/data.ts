import { asId, isRecord } from '../../data';
import { type ChoiceQuestion, choiceFrom, copyChoice, createChoice, parseChoice } from '../choice/data';
import type { Question, QuestionData } from '../data';

/** One question with one right option. */
export interface SingleChoiceQuestion extends ChoiceQuestion {
    type: 'single-choice';
    /** Id of the right option. Empty until the author marks one. */
    correctOptionId: string;
}

export const createSingleChoice = (): SingleChoiceQuestion => ({
    ...createChoice('single-choice'),
    correctOptionId: '',
});

export function parseSingleChoice(raw: unknown): SingleChoiceQuestion {
    const source = isRecord(raw) ? raw : {};
    const { question, isStored } = parseChoice('single-choice', source);
    const correct = asId(source.correctOptionId);
    return { ...question, correctOptionId: isStored(correct) ? correct : '' };
}

/** Copy with ids of its own; the right option is still the right one. */
export function duplicateSingleChoice(question: SingleChoiceQuestion): SingleChoiceQuestion {
    const { copy, idOf } = copyChoice(question);
    return { ...copy, correctOptionId: idOf(question.correctOptionId) };
}

/** The right option is kept when there was only one: among several, the author has to choose. */
function singleChoiceFrom(question: Question): SingleChoiceQuestion {
    const { correctOptionIds = [] } = question as { correctOptionIds?: string[] };
    return {
        ...choiceFrom('single-choice', question),
        correctOptionId: correctOptionIds.length === 1 ? correctOptionIds[0] : '',
    };
}

export const singleChoiceData: QuestionData<SingleChoiceQuestion> = {
    type: 'single-choice',
    create: createSingleChoice,
    parse: parseSingleChoice,
    duplicate: duplicateSingleChoice,
    from: singleChoiceFrom,
};
