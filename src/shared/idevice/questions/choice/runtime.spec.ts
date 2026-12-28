import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../../testing/dom';
import type { ActiveQuestion } from '../runtime';
import type { ChoiceQuestion } from './data';
import { choiceRuntime } from './runtime';

const question: ChoiceQuestion = {
    id: 'q',
    type: 'any',
    text: '<b>One</b>?',
    options: [
        { id: 'a', text: 'Yes & no' },
        { id: 'b', text: 'No' },
    ],
    feedbackRight: { format: 'html', value: '<p class="effect">Good</p>' },
    feedbackWrong: 'Bad',
    hint: 'Think',
};
const texts = {
    right: 'Correct',
    wrong: 'Incorrect',
    hint: 'Hint',
    choose: 'Select an answer.',
    solution: 'Right one',
};
const runtime = choiceRuntime<ChoiceQuestion>('any', 'radio', () => ['a']);

describe('questions with options for the learner', () => {
    let restore: () => void;
    let active: ActiveQuestion;
    const result = () => query('.exe-activity-result');
    const input = (value: string) => query<HTMLInputElement>(`input[value="${value}"]`);

    beforeEach(() => {
        restore = installDom();
        document.body.innerHTML = runtime.render(question, texts, '<i>actions</i>');
        const { signal } = new AbortController();
        active = runtime.mount(query('fieldset'), question, texts, 'one', signal);
    });
    afterEach(() => restore());

    it('draws the texts of the author as text, and the hint only when there is one', () => {
        expect(query('legend').textContent).toBe('<b>One</b>?');
        expect(query('.exe-activity-option').textContent?.trim()).toBe('Yes & no');
        expect(query('details summary').textContent).toBe('Hint');
        expect(query('i').textContent).toBe('actions');
        expect(runtime.render({ ...question, hint: ' ' }, texts, '')).not.toContain('<details');
    });

    it('groups the options of each copy of the iDevice apart', () => {
        expect(input('a').name).toBe('one-q');
    });

    it('asks for an answer, unless it is the last chance', () => {
        expect(active.check()).toBe('unanswered');
        expect(result().textContent).toBe('Select an answer.');
        expect(input('a').disabled).toBe(false);
        expect(active.check(true)).toBe('wrong');
        expect(input('a').disabled).toBe(true);
    });

    it('shows the feedback itself, and puts it back to try again', () => {
        const effect = query('.effect');
        input('a').checked = true;
        expect(active.check()).toBe('right');
        expect(result().contains(effect)).toBe(true);
        expect(result().className).toContain('alert-success');
        active.reset();
        expect(result().textContent).toBe('');
        expect(query('[data-result="right"]').contains(effect)).toBe(true);
        expect([input('a').checked, input('a').disabled]).toEqual([false, false]);
    });

    it('points out the right option in words, keeps the answer of the learner and takes it away to try again', () => {
        input('b').checked = true;
        active.check();
        active.focusSolution();
        expect(document.activeElement).toBe(result());
        active.showSolution();
        active.showSolution();
        expect(document.querySelectorAll('.exe-activity-solution')).toHaveLength(1);
        const right = input('a').closest('label');
        expect(right?.textContent).toContain('Right one');
        expect(input('b').checked).toBe(true);
        active.focusSolution();
        expect(document.activeElement).toBe(right);
        active.reset();
        expect(document.querySelector('.exe-activity-solution')).toBeNull();
    });

    it('takes the focus to the first option as it is seen, or to the result', () => {
        active.shuffleOptions?.(items => [...items].reverse());
        active.focusAnswer();
        expect(document.activeElement).toBe(input('b'));
        active.focusResult();
        expect(document.activeElement).toBe(result());
    });
});
