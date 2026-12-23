import type { Issue } from '../../contract';
import { format } from '../../format';
import { button, h, hiddenText } from '../../editor/dom';
import { bindText, fieldError, helpFor, optionalFields, requiredMark, textField } from '../../editor/fields';
import type { EditionForm } from '../../editor/form';
import { icon } from '../../editor/icons';
import type { QuestionEditor } from '../editor';
import { type ChoiceOption, createOption, MIN_OPTIONS, type SingleChoiceQuestion, singleChoiceData } from './data';

const letter = (position: number): string => String.fromCharCode(65 + position);

/** What stops learners from answering. Feedback and hint are possibilities, not something missing. */
export function validateSingleChoice(question: SingleChoiceQuestion, path: string): Issue[] {
    const issues: Issue[] = [];
    if (!question.text.trim()) issues.push({ path: `${path}.text`, message: _('Please write the question.') });
    question.options.forEach((option, position) => {
        if (option.text.trim()) return;
        issues.push({
            path: `${path}.options.${option.id}`,
            message: format(_('Option %s is empty.'), letter(position)),
        });
    });
    if (!question.options.some(option => option.id === question.correctOptionId)) {
        issues.push({ path: `${path}.correct`, message: _('Mark which option is the correct answer.') });
    }
    return issues;
}

export function renderSingleChoice<T>(form: EditionForm<T>, question: SingleChoiceQuestion, path: string): Node[] {
    const correctPath = `${path}.correct`;

    const removeOption = (position: number) => {
        const [removed] = question.options.splice(position, 1);
        form.render();
        const neighbour = question.options[Math.min(position, question.options.length - 1)];
        form.focus(`${path}.options.${neighbour.id}`);
        form.notify(format(_('Deleted: %s'), format(_('Option %s'), letter(position))), () =>
            question.options.splice(position, 0, removed),
        );
    };

    const renderOption = (option: ChoiceOption, position: number) => {
        const optionPath = `${path}.options.${option.id}`;
        const id = form.fieldId(optionPath);
        const correct = option.id === question.correctOptionId;
        const name = format(_('Option %s'), letter(position));

        const radio = h('input', {
            type: 'radio',
            class: 'exe-kit-radio',
            name: form.fieldId(correctPath),
            id: `${id}-correct`,
        });
        radio.checked = correct;
        radio.addEventListener('change', () => {
            question.correctOptionId = option.id;
            form.render();
        });

        const text = h('input', {
            type: 'text',
            class: 'exe-kit-input',
            id,
            'data-kit-path': optionPath,
            'aria-label': name,
            'aria-required': 'true',
            'aria-describedby': `${id}-error`,
        });
        bindText(form, optionPath, text, option, 'text');

        return h(
            'div',
            { class: `exe-kit-option${correct ? ' is-correct' : ''}` },
            h(
                'label',
                { class: 'exe-kit-option-pick' },
                radio,
                hiddenText(format(_('Correct answer: %s'), letter(position))),
                h('span', { 'aria-hidden': 'true' }, letter(position)),
            ),
            h(
                'div',
                { class: 'exe-kit-option-text' },
                text,
                correct &&
                    h('span', { class: 'exe-kit-option-mark', 'aria-hidden': 'true' }, icon('check'), _('Correct')),
            ),
            question.options.length > MIN_OPTIONS &&
                button({
                    id: `${id}-delete`,
                    label: format(_('Delete: %s'), name),
                    icon: 'delete',
                    kind: 'icon',
                    danger: true,
                    onClick: () => removeOption(position),
                }),
            fieldError(form, optionPath),
        );
    };

    const options = h(
        'fieldset',
        {
            class: 'exe-kit-field',
            'data-kit-path': correctPath,
            'aria-describedby': `${form.fieldId(correctPath)}-error`,
        },
        h('legend', {}, _('Options'), requiredMark()),
        helpFor(correctPath, _('Mark the circle of the correct answer.')),
        fieldError(form, correctPath, true),
        ...question.options.map(renderOption),
        // In the grid of the options, so that it lines up with their text.
        h(
            'div',
            { class: 'exe-kit-option is-add' },
            button({
                id: `${form.fieldId(path)}-add-option`,
                label: _('Add new option'),
                icon: 'add',
                kind: 'add',
                onClick: () => {
                    const option = createOption();
                    question.options.push(option);
                    form.render();
                    form.focus(`${path}.options.${option.id}`);
                },
            }),
        ),
    );
    options.addEventListener('focusout', event => {
        const next = event.relatedTarget as Node | null;
        if (next && !options.contains(next)) form.touch(correctPath);
    });

    const text = (key: 'feedbackRight' | 'feedbackWrong' | 'hint', label: string) =>
        textField(form, { target: question, key, path: `${path}.${key}`, label });

    return [
        textField(form, {
            target: question,
            key: 'text',
            path: `${path}.text`,
            label: _('Statement'),
            required: true,
            multiline: true,
        }),
        options,
        optionalFields(
            form,
            {
                path: `${path}.feedback`,
                title: _('Feedback (optional)'),
                open: Boolean(question.feedbackRight || question.feedbackWrong || question.hint),
            },
            text('feedbackRight', _('Message shown when answer is correct')),
            text('feedbackWrong', _('Message shown when answer is wrong')),
            text('hint', _('Hint')),
        ),
    ];
}

export const singleChoiceEditor: QuestionEditor<SingleChoiceQuestion> = {
    data: singleChoiceData,
    render: renderSingleChoice,
    validate: validateSingleChoice,
};
