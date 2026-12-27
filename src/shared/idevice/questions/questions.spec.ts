import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { Issue } from '../contract';
import { asId, asString, newId } from '../data';
import { h } from '../editor/dom';
import { EditionForm } from '../editor/form';
import { buttonNamed, installDom } from '../testing/dom';
import { knowsQuestions, type Question, type QuestionData, questionParser } from './data';
import { type QuestionEditor, questionList, validateQuestions } from './editor';
import { type ActiveQuestion, mountQuestions, type QuestionRuntime, renderQuestions } from './runtime';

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
const runtime = (type: string): QuestionRuntime => ({
    type,
    render: (question, _texts, actions) => `<div data-question="${question.id}">${type}${actions}</div>`,
    mount: (element, _question, _texts, _instanceId, signal) => {
        signal.addEventListener('abort', () => element.remove());
        return { element } as ActiveQuestion;
    },
});

const types = [data('one'), data('two')] as const;
const editors = [editor('one'), editor('two')] as const;
const runtimes = [runtime('one'), runtime('two')];
const texts = { right: '', wrong: '', hint: '', choose: '' };
const stored = (): Question[] => [
    { id: 'a', type: 'two', text: 'A' },
    { id: 'b', type: 'one', text: '' },
];

describe('types of question', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('reads each question as its type, and one without it as the first', () => {
        const parse = questionParser(types);
        expect(parse({ id: 'a', type: 'two', text: 'A' })).toEqual({ id: 'a', type: 'two', text: 'A' });
        expect(parse({ id: 'b' }).type).toBe('one');
        expect(() => parse({ type: 'three' })).toThrow('three');
    });

    it('tells whether it knows every question', () => {
        expect(knowsQuestions(types, stored())).toBe(true);
        expect(knowsQuestions(types, [{ text: 'No type' }, null])).toBe(true);
        expect(knowsQuestions(types, undefined)).toBe(true);
        expect(knowsQuestions(types, [...stored(), { type: 'three' }])).toBe(false);
    });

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

    it('checks each question with its type', () => {
        expect(validateQuestions(stored(), 'questions', editors)).toEqual([
            { path: 'questions.b.text', message: 'one empty', where: 'Question 2' },
        ]);
        expect(validateQuestions([], 'questions', editors)[0].path).toBe('questions');
        expect(() => validateQuestions([{ id: 'c', type: 'three', text: '' }], 'questions', editors)).toThrow('three');
    });

    it('shows and starts each question with its type', () => {
        document.body.innerHTML = renderQuestions(runtimes, stored(), texts, '!');
        expect(document.body.textContent).toBe('two!\none!');
        const missing = { id: 'not drawn', type: 'one', text: '' };
        const page = new AbortController();
        const active = mountQuestions(runtimes, document.body, [...stored(), missing], texts, 'x', page.signal);
        expect(active.map(question => question.element.dataset.question)).toEqual(['a', 'b']);
        page.abort();
        expect(document.querySelector('[data-question]')).toBeNull();
        expect(() => renderQuestions(runtimes, [{ ...missing, type: 'three' }], texts, '')).toThrow('three');
    });
});
