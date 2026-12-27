import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { Issue } from '../contract.types';
import { asId, asString, newId } from '../data';
import { h } from '../editor/dom';
import { EditionForm } from '../editor/form';
import { buttonNamed, installDom } from '../testing/dom';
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

    it('checks each question with its type', () => {
        expect(validateQuestions(stored(), 'questions', editors)).toEqual([
            { path: 'questions.b.text', message: 'one empty', where: 'Question 2' },
        ]);
        expect(validateQuestions([], 'questions', editors)[0].path).toBe('questions');
        expect(() => validateQuestions([{ id: 'c', type: 'three', text: '' }], 'questions', editors)).toThrow('three');
    });
});
