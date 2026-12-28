import { choiceRuntime } from '../choice/runtime';
import type { MultipleChoiceQuestion } from './data';

export const multipleChoiceRuntime = choiceRuntime<MultipleChoiceQuestion>(
    'multiple-choice',
    'checkbox',
    question => question.correctOptionIds,
);
