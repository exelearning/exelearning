import { asArray, asId } from '../../data';
import { type ChoiceQuestion, choiceFrom, copyChoice, createChoice, parseChoice } from '../choice/data';
import type { Question, QuestionData } from '../data';

/** One question with any number of right options. */
export interface MultipleChoiceQuestion extends ChoiceQuestion {
    type: 'multiple-choice';
    /** Ids of the right options, in the order of the options. Empty until the author marks one. */
    correctOptionIds: string[];
}

function parseMultipleChoice(source: Record<string, unknown>): MultipleChoiceQuestion {
    const { question, isStored } = parseChoice('multiple-choice', source);
    const correct = new Set(asArray(source.correctOptionIds).map(asId).filter(isStored));
    return {
        ...question,
        correctOptionIds: question.options.map(option => option.id).filter(id => correct.has(id)),
    };
}

function multipleChoiceFrom(question: Question): MultipleChoiceQuestion {
    const { correctOptionId } = question as { correctOptionId?: string };
    return {
        ...choiceFrom('multiple-choice', question),
        correctOptionIds: correctOptionId ? [correctOptionId] : [],
    };
}

export const multipleChoiceData: QuestionData<MultipleChoiceQuestion> = {
    type: 'multiple-choice',
    create: () => ({ ...createChoice('multiple-choice'), correctOptionIds: [] }),
    parse: parseMultipleChoice,
    duplicate(question) {
        const { copy, idOf } = copyChoice(question);
        return { ...copy, correctOptionIds: question.correctOptionIds.map(idOf).filter(Boolean) };
    },
    from: multipleChoiceFrom,
};
