import { type ChoiceMarks, renderChoice, validateChoice } from '../choice/editor';
import type { QuestionEditor } from '../editor';
import { type SingleChoiceQuestion, singleChoiceData } from './data';

const marks: ChoiceMarks<SingleChoiceQuestion> = {
    control: 'radio',
    help: () => _('Mark the circle of the correct answer.'),
    missing: () => _('Mark which option is the correct answer.'),
    isRight: (question, id) => id === question.correctOptionId,
    mark: (question, id) => {
        question.correctOptionId = id;
    },
};

export const singleChoiceEditor: QuestionEditor<SingleChoiceQuestion> = {
    data: singleChoiceData,
    name: () => _('Single choice'),
    render: (form, question, path) => renderChoice(form, question, path, marks),
    validate: (question, path) => validateChoice(question, path, marks),
};
