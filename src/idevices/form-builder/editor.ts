import { type ClassicEdition, createEdition } from '../../shared/idevice/editor/bridge';
import { checkboxField, sectionIntro, selectField, textField } from '../../shared/idevice/editor/fields';
import type { EditionForm, Section } from '../../shared/idevice/editor/form';
import { completeGrading, gradingSection, gradingTexts } from '../../shared/idevice/editor/grading';
import { group } from '../../shared/idevice/editor/group';
import { itemList } from '../../shared/idevice/editor/itemList';
import { newId } from '../../shared/idevice/data';
import { createSingleChoice, type SingleChoiceQuestion } from '../../shared/idevice/questions/single-choice/data';
import { renderSingleChoice, validateSingleChoice } from '../../shared/idevice/questions/single-choice/editor';
import { type FormBuilderData, formBuilderData, type TextKey, type Texts } from './data';

type FormBuilderSection = Section<FormBuilderData>;

const defaultTexts = (): Texts => ({
    check: c_('Check'),
    right: c_('Correct'),
    wrong: c_('Incorrect'),
    retry: c_('Try again'),
    hint: c_('Hint'),
    choose: c_('Select an answer.'),
    score: c_('Score'),
});

const instructions = (): FormBuilderSection => ({
    id: 'instructions',
    title: _('Instructions'),
    render: form => [
        textField(form, {
            target: form.data,
            key: 'instructions',
            path: 'instructions',
            label: _('Instructions'),
            help: _('Learners read this text before they start.'),
            multiline: true,
        }),
    ],
});

/** Copy with ids of its own; the right option is still the right one. */
const duplicateQuestion = (question: SingleChoiceQuestion): SingleChoiceQuestion => {
    const options = question.options.map(option => ({ ...option, id: newId() }));
    const correct = question.options.findIndex(option => option.id === question.correctOptionId);
    return { ...question, id: newId(), options, correctOptionId: options[correct]?.id ?? '' };
};

const questions = (): FormBuilderSection => ({
    id: 'questions',
    title: _('Questions'),
    render: form =>
        itemList(form, {
            items: form.data.questions,
            path: 'questions',
            noun: _('Question'),
            addLabel: _('Add question'),
            create: createSingleChoice,
            duplicate: duplicateQuestion,
            summary: question => question.text,
            renderItem: (question, path) => renderSingleChoice(form, question, path),
            firstField: path => `${path}.text`,
        }),
    validate: data =>
        data.questions.length
            ? data.questions.flatMap((question, position) =>
                  validateSingleChoice(question, `questions.${question.id}`).map(issue => ({
                      ...issue,
                      where: `${_('Question')} ${position + 1}`,
                  })),
              )
            : [{ path: 'questions', message: _('Add at least one question.') }],
});

/** Texts of the activity the author may change. Seldom used, so the group starts folded. */
const customTexts = (form: EditionForm<FormBuilderData>): HTMLElement => {
    const defaults = defaultTexts();
    const labels: [TextKey, string][] = [
        ['check', _('Button to check the answer')],
        ['right', _('Correct answer')],
        ['wrong', _('Wrong answer')],
        ['retry', _('Button to try again')],
        ['hint', _('Hint')],
    ];
    return group(
        form,
        { id: 'texts', title: _('Custom texts'), open: false },
        sectionIntro(_('Leave a text empty to use the one shown in grey.')),
        ...labels.map(([key, label]) =>
            textField(form, {
                target: form.data.texts,
                key,
                path: `texts.${key}`,
                label,
                placeholder: defaults[key],
            }),
        ),
    );
};

/**
 * Settings: the common groups first, in the same order in every iDevice, then those of the iDevice, then what is
 * seldom used (passwords, custom texts), folded.
 */
const settings = (): FormBuilderSection => ({
    id: 'settings',
    title: _('Settings'),
    render: form => {
        const target = form.data.behaviour;
        return [
            group(
                form,
                { id: 'order', title: _('Order') },
                checkboxField(form, {
                    target,
                    key: 'shuffleQuestions',
                    path: 'behaviour.shuffleQuestions',
                    label: _('Random questions'),
                }),
                checkboxField(form, {
                    target,
                    key: 'shuffleOptions',
                    path: 'behaviour.shuffleOptions',
                    label: _('Random options'),
                }),
            ),
            group(
                form,
                { id: 'answers', title: _('Answers') },
                selectField(form, {
                    target,
                    key: 'feedback',
                    path: 'behaviour.feedback',
                    label: _('When answers are corrected'),
                    options: [
                        { value: 'each', label: _('After each question') },
                        { value: 'end', label: _('All of them at the end') },
                    ],
                }),
                checkboxField(form, {
                    target,
                    key: 'retry',
                    path: 'behaviour.retry',
                    label: _('Let learners try again after a wrong answer'),
                }),
            ),
            customTexts(form),
        ];
    },
});

export const formBuilderEdition = (): ClassicEdition =>
    createEdition({
        data: formBuilderData,
        // The content first, and in view when the editor opens.
        sections: () => [questions(), instructions(), settings(), gradingSection()],
        beforeSave: data => ({
            ...completeGrading(data),
            defaultTexts: defaultTexts(),
            gradingTexts: gradingTexts(c_('Form builder')),
        }),
    });
