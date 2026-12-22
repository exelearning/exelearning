import { type ClassicEdition, createEdition } from '../../shared/idevice/editor/bridge';
import { checkboxField, selectField, textField } from '../../shared/idevice/editor/fields';
import type { Section } from '../../shared/idevice/editor/form';
import { completeGrading, gradingSection, gradingTextDefinitions } from '../../shared/idevice/editor/grading';
import { group } from '../../shared/idevice/editor/group';
import { itemList } from '../../shared/idevice/editor/itemList';
import { customTextsGroup, defaultTexts, type TextDefinition } from '../../shared/idevice/editor/texts';
import { newId } from '../../shared/idevice/data';
import { format } from '../../shared/idevice/format';
import { createSingleChoice, type SingleChoiceQuestion } from '../../shared/idevice/questions/single-choice/data';
import { renderSingleChoice, validateSingleChoice } from '../../shared/idevice/questions/single-choice/editor';
import { type FormBuilderData, formBuilderData, type TextKey } from './data';

type FormBuilderSection = Section<FormBuilderData>;

/** Texts of the activity the learner reads. Each one can be changed in Custom texts. */
const activityTexts = (): TextDefinition<TextKey>[] => [
    { key: 'check', label: _('Button to check the answer'), default: c_('Check') },
    { key: 'right', label: _('Correct answer'), default: c_('Correct') },
    { key: 'wrong', label: _('Wrong answer'), default: c_('Incorrect') },
    { key: 'retry', label: _('Button to try again'), default: c_('Try again') },
    { key: 'hint', label: _('Hint'), default: c_('Hint') },
    { key: 'choose', label: _('No answer selected'), default: c_('Select an answer.') },
    {
        key: 'score',
        label: _('Result at the end'),
        default: c_('Score: %1 / %2'),
        help: _('%1 is replaced by the right answers and %2 by the number of questions.'),
    },
];

/** The type of activity in the progress report. */
const activityName = (): string => c_('Form builder');

const textGroups = () => ({
    activity: activityTexts(),
    grading: { id: 'grading', title: _('Grading'), definitions: gradingTextDefinitions(activityName()) },
});

const allTexts = (): TextDefinition<TextKey>[] => {
    const { activity, grading } = textGroups();
    return [...activity, ...grading.definitions];
};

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
            itemName: position => format(_('Question %s'), position),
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
                      where: format(_('Question %s'), position + 1),
                  })),
              )
            : [{ path: 'questions', message: _('Add at least one question.') }],
});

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
            customTextsGroup(form, form.data.texts, textGroups().activity, textGroups().grading),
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
            defaultTexts: defaultTexts(allTexts()),
        }),
    });
