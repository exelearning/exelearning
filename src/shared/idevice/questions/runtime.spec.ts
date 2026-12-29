import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom } from '../testing/dom';
import type { Question } from './data';
import { type ActiveQuestion, mountQuestions, type QuestionRuntime, renderQuestions } from './runtime';

const runtime = (type: string): QuestionRuntime => ({
    type,
    render: (question, _texts, actions, notice) =>
        `<div data-question="${question.id}">${type}${notice}${actions}</div>`,
    mount: (element, _question, _texts, _instanceId, signal) => {
        signal.addEventListener('abort', () => element.remove());
        return { element } as ActiveQuestion;
    },
});
const runtimes = [runtime('one'), runtime('two')];
const texts = { right: '', wrong: '', hint: '', choose: '', solution: '' };
const stored = (): Question[] => [
    { id: 'a', type: 'two', text: 'A' },
    { id: 'b', type: 'one', text: '' },
];

describe('types of question for the learner', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('shows and starts each question with its type', () => {
        document.body.innerHTML = renderQuestions(runtimes, stored(), texts, '!');
        expect(document.body.textContent).toBe('two!\none!');
        const named = renderQuestions(runtimes, stored(), texts, '!', question => `(${question.id})`);
        expect(named).toContain('two(a)!');
        const missing = { id: 'not drawn', type: 'one', text: '' };
        const page = new AbortController();
        const active = mountQuestions(runtimes, document.body, [...stored(), missing], texts, 'x', page.signal);
        expect(active.map(question => question.element.dataset.question)).toEqual(['a', 'b']);
        page.abort();
        expect(document.querySelector('[data-question]')).toBeNull();
        expect(() => renderQuestions(runtimes, [{ ...missing, type: 'three' }], texts, '')).toThrow('three');
    });
});
