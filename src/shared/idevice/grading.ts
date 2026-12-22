/**
 * Grading data shared by the edition and the export: SCORM score, progress report and minimum score to pass.
 *
 * The keys are the ones every scoring iDevice already stores and that the shared code of the export
 * (`$exeDevices.iDevice.gamification`, `$exe.passScore`) reads, so that an iDevice moved to the kit keeps its data.
 */
import { asBoolean, asOneOf, asString } from './data';
import { type TextData, textOf } from './texts';

/** 0: the score is not saved. 1: it is saved by itself. 2: the learner saves it with a button. */
export type ScoreMode = 0 | 1 | 2;

export interface GradingData {
    isScorm: ScoreMode;
    /** Text of the button that saves the score, mode 2. */
    textButtonScorm: string;
    /** Weight of the activity in the score of the page, 1 to 100. */
    weighted: number;
    /** Always true: the shared code still reads it. */
    repeatActivity: true;
    /** Progress report. */
    evaluation: boolean;
    evaluationID: string;
    /** `global`: the minimum score of the project. `custom`: `passScoreCustom`. */
    passScoreMode: 'global' | 'custom';
    passScoreCustom: number;
}

/** Every text the shared code of the export reads from `msgs`. A missing one would be shown as "undefined". */
export const GRADING_TEXT_KEYS = [
    'msgTypeGame',
    'msgYouScore',
    'msgScore',
    'msgWeight',
    'msgYouLastScore',
    'msgSaveAuto',
    'msgPlaySeveralTimes',
    'msgSeveralScore',
    'msgEndGameScore',
    'msgScoreScorm',
    'msgUncompletedActivity',
    'msgSuccessfulActivity',
    'msgUnsuccessfulActivity',
    'msgPassScore',
] as const;
export type GradingTextKey = (typeof GRADING_TEXT_KEYS)[number];
/** Texts of the shared code, in the language of the content. */
export type GradingTexts = Record<GradingTextKey, string>;

export const DEFAULT_PASS_SCORE = 5;
/** Shortest identifier the progress report accepts. */
export const REPORT_ID_MIN_LENGTH = 5;

const asNumber = (value: unknown): number => (typeof value === 'number' ? value : Number.parseFloat(String(value)));

/** A mark from 0 to 10 with one decimal at most. Anything else is the default, because 0 is a valid mark. */
export function normalizePassScore(value: unknown): number {
    const parsed = asNumber(value);
    if (!Number.isFinite(parsed)) return DEFAULT_PASS_SCORE;
    return Math.round(Math.min(10, Math.max(0, parsed)) * 10) / 10;
}

/** A whole weight from 1 to 100. Anything else is 100. */
export function normalizeWeight(value: unknown): number {
    const parsed = asNumber(value);
    if (!Number.isFinite(parsed)) return 100;
    return Math.round(Math.min(100, Math.max(1, parsed)));
}

export const createGrading = (): GradingData => ({
    isScorm: 0,
    textButtonScorm: '',
    weighted: 100,
    repeatActivity: true,
    evaluation: false,
    evaluationID: '',
    passScoreMode: 'global',
    passScoreCustom: DEFAULT_PASS_SCORE,
});

export function parseGrading(raw: Record<string, unknown>): GradingData {
    const mode = asNumber(raw.isScorm);
    return {
        isScorm: mode === 1 || mode === 2 ? mode : 0,
        textButtonScorm: asString(raw.textButtonScorm),
        weighted: normalizeWeight(raw.weighted),
        repeatActivity: true,
        evaluation: asBoolean(raw.evaluation),
        evaluationID: asString(raw.evaluationID),
        passScoreMode: asOneOf(raw.passScoreMode, ['global', 'custom']),
        passScoreCustom: normalizePassScore(raw.passScoreCustom),
    };
}

/** The texts the shared code needs, each one the author's or the default. */
export const gradingMessages = (data: TextData<GradingTextKey>): GradingTexts =>
    Object.fromEntries(GRADING_TEXT_KEYS.map(key => [key, textOf(data, key)])) as GradingTexts;

/** Whether anything judges the score: the LMS or the progress report. */
export const isGraded = (data: GradingData): boolean => data.isScorm > 0 || data.evaluation;
