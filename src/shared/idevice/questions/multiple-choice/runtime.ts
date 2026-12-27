import { choiceRuntime } from '../choice/runtime';
import type { MultipleChoiceQuestion } from './data';

/** Right with every right option marked and no other, as in the classic form. */
export const multipleChoiceRuntime = choiceRuntime<MultipleChoiceQuestion>(
    'multiple-choice',
    'checkbox',
    ({ correctOptionIds }, marked) =>
        marked.length === correctOptionIds.length && marked.every(id => correctOptionIds.includes(id)),
);
