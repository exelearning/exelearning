import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { Issue } from '../contract.types';
import { asId, asString, newId } from '../data';
import { h } from '../editor/dom';
import { EditionForm } from '../editor/form';
import { buttonNamed, installDom, query } from '../testing/dom';
import type { Question, QuestionData } from './data';
import { type QuestionEditor, questionList, validateQuestions } from './editor';

const data = (type: string): QuestionData => ({
    type,
    create: () => ({ id: newId(), type, text: `new ${type}` }),
    parse: raw => ({ id: asId(raw.id), type, text: asString(raw.text) }),
    duplicate: question => ({ ...question, id: newId(), text: `copy of ${question.text}` }),
});
const editor = (type: string): QuestionEditor => ({
    data: data(type),
    name: () => `Type ${type}`,
    render: (_form, _question, path) => [h('input', { class: type, 'data-kit-path': `${path}.text` })],
    validate: (question, path): Issue[] => (question.text ? [] : [{ path: `${path}.text`, message: `${type} empty` }]),
});

const editors = [editor('one'), editor('two')] as const;
const stored = (): Question[] => [
    { id: 'a', type: 'two', text: 'A' },
    { id: 'b', type: 'one', text: '' },
];

describe('editors of the types of question', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('edits each question with the editor of its type', () => {
        const items = stored();
        const form = new EditionForm(document.body, items, [
            { id: 'questions', title: 'Questions', render: form => questionList(form, items, 'questions', editors) },
        ]);
        expect([...document.querySelectorAll('input')].map(input => input.className)).toEqual(['two', 'one']);
        buttonNamed('Duplicate: Question 1').click();
        buttonNamed('Add question').click();
        expect(items.map(item => item.text)).toEqual(['A', 'copy of A', '', 'new one']);
        form.destroy();
    });

    it('lets the author choose the type of each question, and adds the next one of the last type', () => {
        const items = stored();
        const form = new EditionForm(document.body, items, [
            { id: 'questions', title: 'Questions', render: form => questionList(form, items, 'questions', editors) },
        ]);
        const select = () => document.querySelectorAll('select')[1];
        expect([...select().options].map(option => option.textContent)).toEqual(['Type one', 'Type two']);
        items[1].text = 'B';
        select().value = 'two';
        select().dispatchEvent(new Event('change'));
        // The statement is what every type has.
        expect(items[1]).toEqual({ id: 'b', type: 'two', text: 'B' });
        expect(select().value).toBe('two');
        buttonNamed('Add question').click();
        expect(items[2].type).toBe('two');
        form.destroy();
    });

    it('does not offer to choose when there is only one type', () => {
        const items: Question[] = [{ id: 'b', type: 'one', text: '' }];
        const form = new EditionForm(document.body, items, [
            {
                id: 'questions',
                title: 'Questions',
                render: form => questionList(form, items, 'questions', [editors[0]]),
            },
        ]);
        expect(document.querySelector('select')).toBeNull();
        form.destroy();
    });

    describe('written by an AI assistant', () => {
        const generated = (): Question[] => [
            { id: 'a', type: 'two', text: 'A', ai: 'pending' },
            { id: 'b', type: 'one', text: 'B' },
            { id: 'c', type: 'one', text: 'C', ai: 'pending' },
        ];
        let form: EditionForm<Question[]>;
        const open = (items: Question[], types: Parameters<typeof questionList>[3] = editors) => {
            form = new EditionForm(document.body, items, [
                { id: 'questions', title: 'Questions', render: form => questionList(form, items, 'questions', types) },
            ]);
        };
        const marks = (items: Question[]) => items.map(item => item.ai);
        const notes = () => [...document.querySelectorAll('.exe-kit-item-note')].map(note => note.textContent);
        afterEach(() => form.destroy());

        it('lets the author say that each one has been reviewed, and take it back', () => {
            const items = generated();
            open(items);
            expect(document.querySelectorAll('.exe-kit-ai-review').length).toBe(2);
            expect(notes()).toEqual(['AI, not reviewed', 'AI, not reviewed']);
            const box = () => query<HTMLInputElement>('#exe-kit-questions-a-reviewed');
            box().click();
            expect(marks(items)).toEqual(['reviewed', undefined, 'pending']);
            // The origin is still seen, and screen readers also say that it has been reviewed.
            expect(notes()).toEqual(['AI', 'AI, not reviewed']);
            expect(query('.exe-kit-item-toggle').getAttribute('aria-label')).toBe('Question 1: A (AI, reviewed)');
            expect(box().checked).toBe(true);
            box().click();
            expect(marks(items)).toEqual(['pending', undefined, 'pending']);
        });

        it('marks all of them at once, only if the author confirms it, and takes the marks away', () => {
            const items = generated();
            open(items);
            let answer = false;
            Object.assign(window, { confirm: () => answer });
            buttonNamed('Mark all as reviewed (2)').click();
            expect(marks(items)).toEqual(['pending', undefined, 'pending']);
            answer = true;
            buttonNamed('Mark all as reviewed (2)').click();
            expect(marks(items)).toEqual(['reviewed', undefined, 'reviewed']);
            expect(document.activeElement).toBe(buttonNamed('Mark all as not reviewed'));
            buttonNamed('Mark all as not reviewed').click();
            expect(marks(items)).toEqual(['pending', undefined, 'pending']);
        });

        it('keeps the mark in a copy and in a question of another type, and has no button for a single one', () => {
            const items = generated().slice(0, 2);
            open(items);
            expect(document.querySelector('#exe-kit-questions-review')).toBeNull();
            const select = query<HTMLSelectElement>('select');
            select.value = 'one';
            select.dispatchEvent(new Event('change'));
            expect(items[0]).toMatchObject({ type: 'one', ai: 'pending' });
            buttonNamed('Duplicate: Question 1').click();
            expect(marks(items)).toEqual(['pending', 'pending', undefined]);
        });

        it('asks for hints only where the author wants them, and marks what is added', () => {
            const items = generated().slice(1, 2);
            const ai = {
                help: () => 'Help.',
                example: () => ({ type: 'one', text: '…', hint: '…' }),
                read: (raw: Record<string, unknown>) => ({ id: newId(), type: 'one', text: asString(raw.text) }),
            };
            open(items, [{ ...editors[0], ai }, { ...editors[1] }]);
            const request = () => query<HTMLTextAreaElement>('#exe-kit-questions-ai-request').value;
            const choose = (value: string) => {
                const select = query<HTMLSelectElement>('#exe-kit-questions-ai-hints');
                select.value = value;
                select.dispatchEvent(new Event('change'));
            };
            expect(request()).not.toContain('hint');
            choose('hard');
            expect(request()).toContain('"hint":"…"');
            expect(request()).toContain('only in the difficult questions');
            choose('all');
            expect(request()).toContain('"hint" is a clue');
            expect(request()).not.toContain('difficult');

            const answer = query<HTMLTextAreaElement>('[data-kit-path="questions-ai.answer"]');
            answer.value = '[{"type": "one", "text": "New"}]';
            answer.dispatchEvent(new Event('input'));
            buttonNamed('Add these questions').click();
            expect(items.map(item => [item.text, item.ai])).toEqual([
                ['B', undefined],
                ['New', 'pending'],
            ]);
        });
    });

    it('checks each question with its type', () => {
        expect(validateQuestions(stored(), 'questions', editors)).toEqual([
            { path: 'questions.b.text', message: 'one empty', where: 'Question 2' },
        ]);
        expect(validateQuestions([], 'questions', editors)[0].path).toBe('questions');
        expect(() => validateQuestions([{ id: 'c', type: 'three', text: '' }], 'questions', editors)).toThrow('three');
    });
});
