import type { Issue } from '../../contract.types';
import { format } from '../../format';
import { confirmLoss } from '../../editor/confirm';
import { button, h, hiddenText } from '../../editor/dom';
import { bindText, fieldError, helpFor, optionalFields, requiredMark, textField } from '../../editor/fields';
import type { EditionForm } from '../../editor/form';
import { richTextField } from '../../editor/richText';
import { isBlank } from '../../richText';
import { icon } from '../../editor/icons';
import { type ChoiceOption, type ChoiceQuestion, createOption, MIN_OPTIONS } from './data';

/** How a type of question marks its right options. */
export interface ChoiceMarks<Q extends ChoiceQuestion> {
    /** `radio`: only one can be right. `checkbox`: any number of them. */
    control: 'radio' | 'checkbox';
    help(): string;
    /** Shown when no option is marked. */
    missing(): string;
    isRight(question: Q, id: string): boolean;
    mark(question: Q, id: string, right: boolean): void;
}

const letter = (position: number): string => String.fromCharCode(65 + position);

/** What stops learners from answering. Feedback and hint are possibilities, not something missing. */
export function validateChoice<Q extends ChoiceQuestion>(question: Q, path: string, marks: ChoiceMarks<Q>): Issue[] {
    const issues: Issue[] = [];
    if (isBlank(question.text)) issues.push({ path: `${path}.text`, message: _('Please write the question.') });
    question.options.forEach((option, position) => {
        if (option.text.trim()) return;
        issues.push({
            path: `${path}.options.${option.id}`,
            message: format(_('Option %s is empty.'), letter(position)),
        });
    });
    if (!question.options.some(option => marks.isRight(question, option.id))) {
        issues.push({ path: `${path}.correct`, message: marks.missing() });
    }
    return issues;
}

export function renderChoice<T, Q extends ChoiceQuestion>(
    form: EditionForm<T>,
    question: Q,
    path: string,
    marks: ChoiceMarks<Q>,
): Node[] {
    const correctPath = `${path}.correct`;

    const removeOption = (position: number) => {
        question.options.splice(position, 1);
        redraw();
        const neighbour = question.options[Math.min(position, question.options.length - 1)];
        form.focus(`${path}.options.${neighbour.id}`);
        form.announce(format(_('Deleted: %s'), format(_('Option %s'), letter(position))));
    };
    const askToRemoveOption = (position: number) => {
        if (!question.options[position].text.trim()) return removeOption(position);
        confirmLoss(
            format(_('Delete: %s'), format(_('Option %s'), letter(position))),
            _("Are you sure you want to delete this option? This can't be undone."),
            () => removeOption(position),
        );
    };

    const renderOption = (option: ChoiceOption, position: number) => {
        const optionPath = `${path}.options.${option.id}`;
        const id = form.fieldId(optionPath);
        const correct = marks.isRight(question, option.id);
        const name = format(_('Option %s'), letter(position));

        const control = h('input', {
            type: marks.control,
            class: marks.control === 'radio' ? 'exe-kit-radio' : 'exe-kit-check is-answer',
            name: form.fieldId(correctPath),
            id: `${id}-correct`,
        });
        control.checked = correct;
        control.addEventListener('change', () => {
            marks.mark(question, option.id, control.checked);
            redraw();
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
                control,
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
                    onClick: () => askToRemoveOption(position),
                }),
            fieldError(form, optionPath),
        );
    };

    const drawOptions = (): Node[] => [
        h('legend', {}, _('Options'), requiredMark()),
        helpFor(correctPath, marks.help()),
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
                    redraw();
                    form.focus(`${path}.options.${option.id}`);
                },
            }),
        ),
    ];
    const options = h(
        'fieldset',
        {
            class: 'exe-kit-field',
            'data-kit-path': correctPath,
            'aria-describedby': `${form.fieldId(correctPath)}-error`,
        },
        ...drawOptions(),
    );
    const redraw = () => form.redraw(options, drawOptions());
    options.addEventListener('focusout', event => {
        const next = event.relatedTarget as Node | null;
        if (next && !options.contains(next)) form.touch(correctPath);
    });

    // The fields every question of this kind has, whatever its type.
    const common: ChoiceQuestion = question;
    const feedback = (key: 'feedbackRight' | 'feedbackWrong', label: string) =>
        richTextField(form, { target: common, key, path: `${path}.${key}`, label, editor: 'optional' });

    return [
        richTextField(form, {
            target: common,
            key: 'text',
            path: `${path}.text`,
            label: _('Statement'),
            required: true,
            editor: 'optional',
        }),
        options,
        optionalFields(
            form,
            {
                path: `${path}.feedback`,
                title: _('Feedback (optional)'),
                open: Boolean(question.feedbackRight || question.feedbackWrong || question.hint),
            },
            feedback('feedbackRight', _('Message shown when answer is correct')),
            feedback('feedbackWrong', _('Message shown when answer is wrong')),
            textField(form, { target: common, key: 'hint', path: `${path}.hint`, label: _('Hint') }),
        ),
    ];
}
