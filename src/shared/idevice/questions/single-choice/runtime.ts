import { choiceRuntime } from '../choice/runtime';
import type { SingleChoiceQuestion } from './data';

export const singleChoiceRuntime = choiceRuntime<SingleChoiceQuestion>(
    'single-choice',
    'radio',
    (question, [marked]) => marked === question.correctOptionId,
);
