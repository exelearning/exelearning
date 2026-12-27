import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { EditionForm } from '../../editor/form';
import { installDom } from '../../testing/dom';
import type { MultipleChoiceQuestion } from './data';
import { multipleChoiceEditor } from './editor';

const sample = (): MultipleChoiceQuestion => ({
    id: 'q',
    type: 'multiple-choice',
    text: 'One?',
    options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
    ],
    correctOptionIds: ['a'],
    feedbackRight: '',
    feedbackWrong: '',
    hint: '',
});

describe('multiple-choice editor', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('stores what the author marks as right', () => {
        const question = sample();
        const form = new EditionForm(document.body, question, [
            { id: 'one', title: 'One', render: form => multipleChoiceEditor.render(form, question, 'q') },
        ]);
        expect(document.body.textContent).toContain('Mark the boxes of all the correct answers.');
        const boxes = document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect([...boxes].map(box => box.checked)).toEqual([true, false]);
        boxes[1].checked = true;
        boxes[1].dispatchEvent(new Event('change'));
        expect(question.correctOptionIds).toEqual(['a', 'b']);
        boxes[0].checked = false;
        boxes[0].dispatchEvent(new Event('change'));
        expect(question.correctOptionIds).toEqual(['b']);
        form.destroy();
    });

    it('has a name and asks for a right answer', () => {
        expect(multipleChoiceEditor.name()).toBe('Multiple choice');
        expect(multipleChoiceEditor.validate(sample(), 'q')).toEqual([]);
        expect(multipleChoiceEditor.validate({ ...sample(), correctOptionIds: [] }, 'q')).toEqual([
            { path: 'q.correct', message: 'Mark at least one correct answer.' },
        ]);
    });
});
