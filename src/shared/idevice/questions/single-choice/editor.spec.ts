import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { EditionForm } from '../../editor/form';
import { installDom } from '../../testing/dom';
import type { SingleChoiceQuestion } from './data';
import { singleChoiceEditor } from './editor';

const sample = (): SingleChoiceQuestion => ({
    id: 'q',
    type: 'single-choice',
    text: 'One?',
    options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
    ],
    correctOptionId: 'a',
    feedbackRight: '',
    feedbackWrong: '',
    hint: '',
});

describe('single-choice editor', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('stores what the author marks as right', () => {
        const question = sample();
        const form = new EditionForm(document.body, question, [
            { id: 'one', title: 'One', render: form => singleChoiceEditor.render(form, question, 'q') },
        ]);
        expect(document.body.textContent).toContain('Mark the circle of the correct answer.');
        const boxes = document.querySelectorAll<HTMLInputElement>('input[type="radio"]');
        expect([...boxes].map(box => box.checked)).toEqual([true, false]);
        boxes[1].checked = true;
        boxes[1].dispatchEvent(new Event('change'));
        expect(question.correctOptionId).toBe('b');
        form.destroy();
    });

    it('has a name and asks for a right answer', () => {
        expect(singleChoiceEditor.name()).toBe('Single choice');
        expect(singleChoiceEditor.validate(sample(), 'q')).toEqual([]);
        expect(singleChoiceEditor.validate({ ...sample(), correctOptionId: '' }, 'q')).toEqual([
            { path: 'q.correct', message: 'Mark which option is the correct answer.' },
        ]);
    });
});
