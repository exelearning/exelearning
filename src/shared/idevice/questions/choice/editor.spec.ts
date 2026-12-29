import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { EditionForm } from '../../editor/form';
import { buttonNamed, installDom, type } from '../../testing/dom';
import { type ChoiceMarks, renderChoice, validateChoice } from './editor';
import type { ChoiceQuestion } from './data';

interface Marked extends ChoiceQuestion {
    right: string[];
}

const marks: ChoiceMarks<Marked> = {
    control: 'checkbox',
    help: () => 'Mark them',
    missing: () => 'None is marked',
    isRight: (question, id) => question.right.includes(id),
    mark: (question, id, right) => {
        question.right = right ? [...question.right, id] : question.right.filter(item => item !== id);
    },
};
const sample = (): Marked => ({
    id: 'q',
    type: 'any',
    text: 'One?',
    options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
        { id: 'c', text: '' },
    ],
    right: ['a'],
    feedbackRight: '',
    feedbackWrong: '',
    hint: '',
});

describe('editor of the questions with options', () => {
    let restore: () => void;
    let form: EditionForm<Marked>;
    const open = (question: Marked) => {
        form = new EditionForm(document.body, question, [
            { id: 'one', title: 'One', render: form => renderChoice(form, question, 'q', marks) },
        ]);
    };
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => {
        form?.destroy();
        restore();
    });

    it('explains what stops learners from answering, and nothing else', () => {
        expect(validateChoice({ ...sample(), text: ' ', right: [] }, 'q', marks)).toEqual([
            { path: 'q.text', message: 'Please write the question.' },
            { path: 'q.options.c', message: 'Option C is empty.' },
            { path: 'q.correct', message: 'None is marked' },
        ]);
        const complete = { ...sample(), options: sample().options.slice(0, 2) };
        expect(validateChoice(complete, 'q', marks)).toEqual([]);
        // A mark on an option that is gone does not count.
        expect(validateChoice({ ...complete, right: ['gone'] }, 'q', marks)).toHaveLength(1);
    });

    it('shows and stores the marks and the texts of the options', () => {
        const question = sample();
        open(question);
        expect(boxes().map(box => box.checked)).toEqual([true, false, false]);
        boxes()[1].checked = true;
        boxes()[1].dispatchEvent(new Event('change'));
        expect(question.right).toEqual(['a', 'b']);
        const texts = document.querySelectorAll<HTMLInputElement>('.exe-kit-option .exe-kit-input[type="text"]');
        type(texts[2], 'Maybe');
        expect(question.options[2].text).toBe('Maybe');
    });

    it('adds an option and deletes the empty ones without asking', () => {
        const question = sample();
        open(question);
        buttonNamed('Add new option').click();
        expect(question.options).toHaveLength(4);
        buttonNamed('Delete: Option D').click();
        buttonNamed('Delete: Option C').click();
        expect(question.options.map(option => option.id)).toEqual(['a', 'b']);
    });
});
