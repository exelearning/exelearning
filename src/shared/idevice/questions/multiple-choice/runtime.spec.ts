import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../../testing/dom';
import type { MultipleChoiceQuestion } from './data';
import { multipleChoiceRuntime } from './runtime';

const question: MultipleChoiceQuestion = {
    id: 'q',
    type: 'multiple-choice',
    text: 'One?',
    options: ['a', 'b', 'c'].map(id => ({ id, text: id })),
    correctOptionIds: ['a', 'c'],
    feedbackRight: '',
    feedbackWrong: '',
    hint: '',
};
const texts = { right: 'Correct', wrong: 'Incorrect', hint: 'Hint', solution: 'Right one', choose: 'Choose' };

describe('multiple-choice runtime', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('is right only with every right option and no other', () => {
        document.body.innerHTML = multipleChoiceRuntime.render(question, texts, '');
        expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(3);
        const active = multipleChoiceRuntime.mount(
            query('fieldset'),
            question,
            texts,
            'one',
            new AbortController().signal,
        );
        const cases: [string[], string][] = [
            [['a', 'c'], 'right'],
            [['a'], 'wrong'],
            [['a', 'b', 'c'], 'wrong'],
            [['b', 'c'], 'wrong'],
        ];
        for (const [marked, result] of cases) {
            for (const id of marked) query<HTMLInputElement>(`input[value="${id}"]`).checked = true;
            expect(active.check()).toBe(result as never);
            active.reset();
        }
    });
});
