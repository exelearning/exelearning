import { type ClassicEdition, createEdition } from '../../shared/idevice/editor/bridge';
import { checkboxField, numberField, selectField } from '../../shared/idevice/editor/fields';
import type { Section } from '../../shared/idevice/editor/form';
import { completeGrading, gradingSection, gradingTextDefinitions } from '../../shared/idevice/editor/grading';
import { group } from '../../shared/idevice/editor/group';
import { richTextField } from '../../shared/idevice/editor/richText';
import { defaultTexts, type TextDefinition, textsSection } from '../../shared/idevice/editor/texts';
import { asPercentage, normalizeForStorage } from '../../shared/idevice/data';
import { format } from '../../shared/idevice/format';
import { type QuestionEditors, questionList, validateQuestions } from '../../shared/idevice/questions/editor';
import { multipleChoiceEditor } from '../../shared/idevice/questions/multiple-choice/editor';
import { shareCount } from '../../shared/idevice/questions/share';
import { singleChoiceEditor } from '../../shared/idevice/questions/single-choice/editor';
import { asMinutes, type FormBuilderData, formBuilderData, MAX_MINUTES, type TextKey } from './data';

type FormBuilderSection = Section<FormBuilderData>;

const QUESTION_EDITORS: QuestionEditors = [singleChoiceEditor, multipleChoiceEditor];

/** Texts of the activity the learner reads. Each one can be changed in the Texts tab. */
const activityTexts = (): TextDefinition<TextKey>[] => [
    { key: 'check', label: _('Button to check the answer'), default: c_('Check') },
    { key: 'right', label: _('Correct answer'), default: c_('Correct') },
    { key: 'wrong', label: _('Wrong answer'), default: c_('Incorrect') },
    { key: 'retry', label: _('Button to try again'), default: c_('Try again') },
    { key: 'showAnswers', label: _('Button to show the answers'), default: c_('Show answers') },
    { key: 'solution', label: _('Correct option, when the answers are shown'), default: c_('Correct answer') },
    { key: 'hint', label: _('Hint'), default: c_('Hint') },
    { key: 'choose', label: _('No answer selected'), default: c_('Select an answer.') },
    { key: 'previous', label: _('Button to go to the previous question'), default: c_('Previous') },
    { key: 'next', label: _('Button to go to the next question'), default: c_('Next') },
    {
        key: 'position',
        label: _('Question in view'),
        default: c_('%1 of %2'),
        help: _('%1 is replaced by the question in view and %2 by the number of questions.'),
    },
    { key: 'start', label: _('Button to start, with a time limit'), default: c_('Start') },
    {
        key: 'timeLeft',
        label: _('Time left'),
        default: c_('Time left: %1'),
        help: _('%1 is replaced by the time left and %2 by the time limit.'),
    },
    {
        key: 'timeUsed',
        label: _('Time used, when the learner ends before'),
        default: c_('Time used: %1 of %2'),
        help: _('%1 is replaced by the time used and %2 by the time limit.'),
    },
    { key: 'timeOver', label: _('End of the time'), default: c_('Time is up.') },
    {
        key: 'score',
        label: _('Result at the end'),
        default: c_('Score: %1 / %2'),
        help: _('%1 is replaced by the right answers and %2 by the number of questions.'),
    },
    { key: 'passed', label: _('Minimum score reached'), default: c_('Congratulations! You passed the test') },
    { key: 'notPassed', label: _('Minimum score not reached'), default: c_('Sorry. You failed the test') },
    { key: 'generatedWithAi', label: _('Question generated with AI'), default: c_('Generated with AI') },
    {
        key: 'generatedWithAiAndReviewed',
        label: _('Question generated with AI and reviewed'),
        default: c_('Generated with AI and reviewed'),
    },
];

/** The type of activity in the progress report. */
const activityName = (): string => c_('Form builder');

const gradingTexts = () => ({
    id: 'grading',
    title: _('Grading'),
    definitions: gradingTextDefinitions(activityName()),
});

const allTexts = (): TextDefinition<TextKey>[] => [...activityTexts(), ...gradingTexts().definitions];

const instructions = (): FormBuilderSection => ({
    id: 'instructions',
    title: _('Instructions'),
    render: form => [
        richTextField(form, {
            target: form.data,
            key: 'instructions',
            path: 'instructions',
            label: _('Instructions'),
            help: _('Learners read this text before they start.'),
            editor: 'always',
        }),
    ],
});

/** What the author has to complete in the questions before saving. */
export const validateFormBuilder = (data: FormBuilderData) =>
    validateQuestions(data.questions, 'questions', QUESTION_EDITORS);

const questions = (): FormBuilderSection => ({
    id: 'questions',
    title: _('Questions'),
    render: form => questionList(form, form.data.questions, 'questions', QUESTION_EDITORS),
    validate: validateFormBuilder,
});

/**
 * Settings: the common groups first, in the same order in every iDevice, then those of the iDevice, then what is
 * seldom used (passwords), folded.
 */
const settings = (): FormBuilderSection => ({
    id: 'settings',
    title: _('Settings'),
    render: form => {
        const target = form.data.behaviour;
        const total = form.data.questions.length;
        return [
            group(
                form,
                { id: 'presentation', title: _('Presentation') },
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
                checkboxField(form, {
                    target,
                    key: 'oneByOne',
                    path: 'behaviour.oneByOne',
                    label: _('Show one question at a time'),
                }),
                numberField(form, {
                    target,
                    key: 'percentageQuestions',
                    path: 'behaviour.percentageQuestions',
                    label: _('Percentage of questions'),
                    help: _(
                        'With random questions, each learner gets different ones. Otherwise, always the first ones.',
                    ),
                    min: 1,
                    max: 100,
                    unit: '%',
                    meaning: value => format(_('%1 of %2 questions'), shareCount(total, value), total),
                    normalize: asPercentage,
                }),
                numberField(form, {
                    target,
                    key: 'timeLimit',
                    path: 'behaviour.timeLimit',
                    label: _('Time limit (minutes)'),
                    help: _('0 means no limit. The time starts when the learner presses a button.'),
                    min: 0,
                    max: MAX_MINUTES,
                    normalize: asMinutes,
                }),
                // Always there, so that it can be decided before creating anything with AI.
                selectField(form, {
                    target,
                    key: 'aiNotice',
                    path: 'behaviour.aiNotice',
                    label: _('Show the notice of content generated with AI'),
                    help: _('Learners see it in each question. "Always" also says which ones have been reviewed.'),
                    options: [
                        { value: 'unreviewed', label: _('Until it is reviewed') },
                        { value: 'always', label: _('Always') },
                    ],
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
                    label: _('Let learners try again'),
                }),
                checkboxField(form, {
                    target,
                    key: 'showAnswers',
                    path: 'behaviour.showAnswers',
                    label: _('Let learners see the right answers after a wrong one'),
                }),
                checkboxField(form, {
                    target,
                    key: 'passMessage',
                    path: 'behaviour.passMessage',
                    label: _('Tell learners at the end if they reach the minimum score'),
                }),
            ),
        ];
    },
});

/**
 * What saving adds to the data: the default texts in the language of the content and what the shared grading code
 * needs. Converters, the API and imports store their data through it too (`normalizeForStorage`).
 */
export const completeFormBuilder = (data: FormBuilderData): FormBuilderData => ({
    ...completeGrading(data),
    defaultTexts: defaultTexts(allTexts()),
});

/** Data written outside the editor, ready to store. */
export const formBuilderForStorage = (raw: unknown): FormBuilderData =>
    normalizeForStorage(formBuilderData, raw, completeFormBuilder);

export const formBuilderEdition = (): ClassicEdition =>
    createEdition({
        data: formBuilderData,
        // The content first, and in view when the editor opens.
        sections: () => [
            questions(),
            instructions(),
            settings(),
            gradingSection(),
            textsSection(activityTexts, () => [gradingTexts()]),
        ],
        beforeSave: completeFormBuilder,
    });
