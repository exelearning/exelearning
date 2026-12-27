import type { Issue } from '../contract.types';
import { format } from '../format';
import {
    type GradingData,
    type GradingTextKey,
    normalizePassScore,
    normalizeWeight,
    REPORT_ID_MIN_LENGTH,
} from '../grading';
import { checkboxField, numberField, radioField, textField } from './fields';
import type { Section } from './form';
import { group } from './group';
import type { TextDefinition } from './texts';

/** What the kit reads of the workarea. Both are optional: the form also works without them, as in its tests. */
interface Workarea {
    $exeDevicesEdition?: {
        iDevice?: { gamification?: { passScore?: { getGlobalValue?(): number } } };
    };
    eXeLearning?: { app?: { project?: { odeId?: string } } };
}

const workarea = (): Workarea => window as unknown as Workarea;

/** Minimum score of the project, which an iDevice on `global` follows. Read every time, so it is never stale. */
export function projectPassScore(): number {
    const value = workarea().$exeDevicesEdition?.iDevice?.gamification?.passScore?.getGlobalValue?.();
    return normalizePassScore(value);
}

/** A number as the interface writes it, e.g. 7,5 in Spanish. */
const localNumber = (value: number): string => value.toLocaleString(document.documentElement.lang || undefined);

const projectId = (): string => workarea().eXeLearning?.app?.project?.odeId ?? '';

export function validateGrading(data: GradingData): Issue[] {
    if (data.evaluation && data.evaluationID.trim().length < REPORT_ID_MIN_LENGTH) {
        return [{ path: 'evaluationID', message: _('The report identifier must have at least 5 characters') }];
    }
    return [];
}

/**
 * The Grading tab: SCORM score, progress report and minimum score to pass, in that order and open, in every iDevice
 * that is scored. Same data and texts as the Grading tab of the classic iDevices.
 */
export function gradingSection<T extends GradingData>(): Section<T> {
    return {
        id: 'grading',
        title: _('Grading'),
        render: form => {
            const data: GradingData = form.data;
            const saved = data.isScorm > 0;
            return [
                group(
                    form,
                    { id: 'scorm', title: _('SCORM') },
                    radioField(form, {
                        target: data,
                        key: 'isScorm',
                        path: 'isScorm',
                        label: _('Score'),
                        help: _('This will only work when exported as SCORM'),
                        options: [
                            { value: 0, label: _('Do not save the score') },
                            { value: 1, label: _('Automatically save the score') },
                            { value: 2, label: _('Show a button to save the score') },
                        ],
                    }),
                    data.isScorm === 2 &&
                        textField(form, {
                            target: data,
                            key: 'textButtonScorm',
                            path: 'textButtonScorm',
                            label: _('Button text'),
                            placeholder: c_('Save score'),
                        }),
                    saved &&
                        numberField(form, {
                            target: data,
                            key: 'weighted',
                            path: 'weighted',
                            label: _('Weighted'),
                            help: _(
                                'The weight decides how much this activity counts towards the page score, compared with the other activities on the same page.',
                            ),
                            min: 1,
                            max: 100,
                            unit: '%',
                            normalize: normalizeWeight,
                        }),
                ),
                group(
                    form,
                    { id: 'report', title: _('Progress report') },
                    checkboxField(form, {
                        target: data,
                        key: 'evaluation',
                        path: 'evaluation',
                        label: _('Progress report'),
                        rerender: true,
                        // The identifier of the project is a good start: every activity of the report has to share it.
                        onChange: checked => {
                            if (checked && !data.evaluationID.trim()) data.evaluationID = projectId();
                        },
                    }),
                    data.evaluation &&
                        textField(form, {
                            target: data,
                            key: 'evaluationID',
                            path: 'evaluationID',
                            label: _('Identifier'),
                            help: _(
                                'You must indicate the ID. It can be a word, a phrase or a number of more than four characters. You will use this ID to mark the activities covered by this progress report. It must be the same in all iDevices of a report and different in each report.',
                            ),
                            required: true,
                        }),
                ),
                group(
                    form,
                    { id: 'pass-score', title: _('Minimum score to pass the activity') },
                    radioField(form, {
                        target: data,
                        key: 'passScoreMode',
                        path: 'passScoreMode',
                        label: _('Minimum score to pass the activity'),
                        labelHidden: true,
                        options: [
                            {
                                value: 'global',
                                label: format(_('Global value (%s)'), localNumber(projectPassScore())),
                                help: _(
                                    'Global value: the activity uses the mark set in the project properties. If you change it there, this activity follows.',
                                ),
                            },
                            {
                                value: 'custom',
                                label: _('Customize'),
                                help: _('Customize: the activity uses its own mark and ignores the project one.'),
                            },
                        ],
                    }),
                    data.passScoreMode === 'custom' &&
                        numberField(form, {
                            target: data,
                            key: 'passScoreCustom',
                            path: 'passScoreCustom',
                            label: _('Minimum score to pass the activity'),
                            labelHidden: true,
                            min: 0,
                            max: 10,
                            step: 0.1,
                            normalize: normalizePassScore,
                        }),
                ),
            ];
        },
        validate: validateGrading,
    };
}

/** Grading data ready to be stored: the button keeps a text, or the shared code would draw no button. */
export const completeGrading = <T extends GradingData>(data: T): T => ({
    ...data,
    textButtonScorm: data.textButtonScorm.trim() || c_('Save score'),
    // The identifier names the report in the browser of the learner: "report " and "report" would be two reports.
    evaluationID: data.evaluationID.trim(),
});

/**
 * Texts of the shared code of the export, for Custom texts. `activityName` is the type of activity in the progress
 * report, written by the iDevice with `c_()`.
 */
export const gradingTextDefinitions = (activityName: string): TextDefinition<GradingTextKey>[] => {
    const score = _('%s is replaced by the score.');
    return [
        { key: 'msgTypeGame', label: _('Type of activity'), default: activityName },
        { key: 'msgYouScore', label: _('Your score'), default: c_('Your score') },
        { key: 'msgScore', label: _('Score'), default: c_('Score') },
        { key: 'msgWeight', label: _('Weight'), default: c_('Weight') },
        { key: 'msgYouLastScore', label: _('The last score saved is'), default: c_('The last score saved is') },
        {
            key: 'msgSaveAuto',
            label: _('Your score will be automatically saved after each question.'),
            default: c_('Your score will be automatically saved after each question.'),
        },
        {
            key: 'msgPlaySeveralTimes',
            label: _('You can do this activity as many times as you want'),
            default: c_('You can do this activity as many times as you want'),
        },
        {
            key: 'msgSeveralScore',
            label: _('You can save the score as many times as you want'),
            default: c_('You can save the score as many times as you want'),
        },
        {
            key: 'msgEndGameScore',
            label: _('Please start the game before saving your score.'),
            default: c_('Please start the game before saving your score.'),
        },
        {
            key: 'msgScoreScorm',
            label: _("The score can't be saved because this page is not part of a SCORM package."),
            default: c_("The score can't be saved because this page is not part of a SCORM package."),
        },
        { key: 'msgUncompletedActivity', label: _('Incomplete activity'), default: c_('Incomplete activity') },
        {
            key: 'msgSuccessfulActivity',
            label: _('Activity: Passed. Score: %s'),
            default: c_('Activity: Passed. Score: %s'),
            help: score,
        },
        {
            key: 'msgUnsuccessfulActivity',
            label: _('Activity: Not passed. Score: %s'),
            default: c_('Activity: Not passed. Score: %s'),
            help: score,
        },
        {
            key: 'msgPassScore',
            label: _('Minimum score needed to pass this activity: %s'),
            default: c_('Minimum score needed to pass this activity: %s'),
            help: _('%s is replaced by the minimum score.'),
        },
    ];
};
