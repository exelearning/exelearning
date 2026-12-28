import { type ChoiceMarks, renderChoice, validateChoice } from '../choice/editor';
import { choiceExample, choiceIdentity, readChoice } from '../choice/generated';
import type { QuestionEditor } from '../editor';
import { type MultipleChoiceQuestion, multipleChoiceData } from './data';

const marks: ChoiceMarks<MultipleChoiceQuestion> = {
    control: 'checkbox',
    help: () => _('Mark the boxes of all the correct answers.'),
    missing: () => _('Mark at least one correct answer.'),
    isRight: (question, id) => question.correctOptionIds.includes(id),
    mark: (question, id, right) => {
        const marked = new Set(question.correctOptionIds);
        if (right) marked.add(id);
        else marked.delete(id);
        question.correctOptionIds = question.options.map(option => option.id).filter(item => marked.has(item));
    },
};

export const multipleChoiceEditor: QuestionEditor<MultipleChoiceQuestion> = {
    data: multipleChoiceData,
    name: () => _('Multiple choice'),
    render: (form, question, path) => renderChoice(form, question, path, marks),
    validate: (question, path) => validateChoice(question, path, marks),
    ai: {
        identity: choiceIdentity,
        help: () => _('In "multiple-choice" one or more options are correct.'),
        example: () => choiceExample('multiple-choice', [true, false, true]),
        read(raw) {
            const { question, right } = readChoice('multiple-choice', raw);
            return { ...question, correctOptionIds: right };
        },
    },
};
