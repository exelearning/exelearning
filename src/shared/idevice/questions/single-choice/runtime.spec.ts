import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../../testing/dom';
import type { SingleChoiceQuestion } from './data';
import { singleChoiceRuntime } from './runtime';

const question: SingleChoiceQuestion = {
    id: 'q',
    type: 'single-choice',
    text: 'One?',
    options: ['a', 'b', 'c'].map(id => ({ id, text: id })),
    correctOptionId: 'b',
    feedbackRight: '',
    feedbackWrong: '',
    hint: '',
};
const texts = { right: 'Correct', wrong: 'Incorrect', hint: 'Hint', solution: 'Right one', choose: 'Choose' };

describe('single-choice runtime', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('is right only with the right option', () => {
        document.body.innerHTML = singleChoiceRuntime.render(question, texts, '');
        expect(document.querySelectorAll('input[type="radio"]')).toHaveLength(3);
        const active = singleChoiceRuntime.mount(
            query('fieldset'),
            question,
            texts,
            'one',
            new AbortController().signal,
        );
        const cases: [string[], string][] = [
            [['b'], 'right'],
            [['a'], 'wrong'],
        ];
        for (const [marked, result] of cases) {
            for (const id of marked) query<HTMLInputElement>(`input[value="${id}"]`).checked = true;
            expect(active.check()).toBe(result as never);
            active.reset();
        }
    });
});
