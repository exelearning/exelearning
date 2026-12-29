import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { buttonNamed, installDom, query } from '../testing/dom';
import { QuestionPager, renderPager } from './pager';
import type { ActiveQuestion } from './runtime';

const texts = { previous: 'Previous <', next: 'Next', position: 'Question %1 of %2' };

describe('one question at a time', () => {
    let restore: () => void;
    const start = (total: number, onMove?: () => void) => {
        const names = Array.from({ length: total }, (_item, index) => `q${index + 1}`);
        document.body.innerHTML = names.map(name => `<fieldset id="${name}"></fieldset>`).join('') + renderPager(texts);
        const questions = names.map(name => ({ element: query(`#${name}`) }) as ActiveQuestion);
        return { questions, pager: new QuestionPager(query('.exe-activity-pager'), questions, texts, onMove) };
    };
    const inView = () => [...document.querySelectorAll<HTMLElement>('fieldset')].filter(item => !item.hidden);
    const status = () => query('[role="status"]').textContent;

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('is hidden until it starts, because without JavaScript every question is in view', () => {
        expect(renderPager(texts)).toMatch(/^<div class="exe-activity-pager" hidden>/);
        expect(renderPager(texts)).toContain('<span>Previous &lt;</span>');
    });

    it('goes back and forward, takes the focus to the question and says which one it is', () => {
        let moves = 0;
        const { pager } = start(3, () => moves++);
        expect(query('.exe-activity-pager').hidden).toBe(false);
        expect(inView().map(item => item.id)).toEqual(['q1']);
        expect(status()).toBe('Question 1 of 3');
        // Opening the page must not take the focus from wherever it is.
        expect(document.activeElement).toBe(document.body);
        expect([buttonNamed('Previous <').disabled, buttonNamed('Next').disabled]).toEqual([true, false]);

        buttonNamed('Next').click();
        expect(inView().map(item => item.id)).toEqual(['q2']);
        expect(document.activeElement).toBe(query('#q2'));
        expect(pager.seenAll).toBe(false);
        buttonNamed('Next').click();
        expect(status()).toBe('Question 3 of 3');
        expect(buttonNamed('Next').disabled).toBe(true);
        expect(pager.seenAll).toBe(true);
        buttonNamed('Previous <').click();
        expect(inView().map(item => item.id)).toEqual(['q2']);
        expect(pager.seenAll).toBe(true);
        expect(moves).toBe(3);
    });

    it('brings a question into view on request', () => {
        const { pager, questions } = start(3);
        pager.show(questions[2]);
        expect(inView().map(item => item.id)).toEqual(['q3']);
        pager.show({} as ActiveQuestion);
        expect(inView().map(item => item.id)).toEqual(['q3']);
    });

    it('starts again from the first question', () => {
        const { pager } = start(2);
        buttonNamed('Next').click();
        pager.restart();
        expect(inView().map(item => item.id)).toEqual(['q1']);
        expect(pager.seenAll).toBe(false);
    });

    it('has nothing to offer with only one question', () => {
        const { pager } = start(1);
        expect(query('.exe-activity-pager').hidden).toBe(true);
        expect(inView()).toHaveLength(1);
        expect(pager.seenAll).toBe(true);
    });
});
