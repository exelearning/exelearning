import type { DataContract } from '../../shared/idevice/contract.types';
import { type AiNotice, asAiNotice } from '../../shared/idevice/ai';
import { asBoolean, asNumber, asOneOf, asPercentage, isRecord, parseList } from '../../shared/idevice/data';
import { createGrading, GRADING_TEXT_KEYS, type GradingData, parseGrading } from '../../shared/idevice/grading';
import { asRichText, type RichText } from '../../shared/idevice/richText';
import { knowsQuestions, type Question, type QuestionTypes, questionParser } from '../../shared/idevice/questions/data';
import { multipleChoiceData } from '../../shared/idevice/questions/multiple-choice/data';
import { singleChoiceData } from '../../shared/idevice/questions/single-choice/data';
import { parseTextValues, type TextData, type TextValues } from '../../shared/idevice/texts';

/** Types of question. A new one goes here, in the editors (`editor.ts`) and in the export (`runtime.ts`). */
const QUESTION_TYPES: QuestionTypes = [singleChoiceData, multipleChoiceData];

/** Texts of the activity itself. */
export const ACTIVITY_TEXT_KEYS = [
    'check',
    'right',
    'wrong',
    'retry',
    'showAnswers',
    'solution',
    'hint',
    'choose',
    'previous',
    'next',
    'position',
    'start',
    'timeLeft',
    'timeUsed',
    'timeOver',
    'score',
    'passed',
    'notPassed',
    'generatedWithAi',
    'generatedWithAiAndReviewed',
] as const;
/** Every text the learner reads: those of the activity and those of the shared grading code. */
export const TEXT_KEYS = [...ACTIVITY_TEXT_KEYS, ...GRADING_TEXT_KEYS] as const;
export type TextKey = (typeof TEXT_KEYS)[number];
export type Texts = TextValues<TextKey>;

/** The grading keys sit at the top, where the shared code of the export looks for them. */
export interface FormBuilderData extends GradingData, TextData<TextKey> {
    version: 1;
    instructions: RichText;
    questions: Question[];
    behaviour: {
        /** `each`: every question has its own button. `end`: all of them are corrected at once. */
        feedback: 'each' | 'end';
        retry: boolean;
        /** Offer the right answers once the learner has failed. */
        showAnswers: boolean;
        /** Say at the end whether the minimum score has been reached. */
        passMessage: boolean;
        shuffleQuestions: boolean;
        /** Share of the questions each learner gets, from 1 to 100: at random if they are shuffled, or the first ones. */
        percentageQuestions: number;
        shuffleOptions: boolean;
        /** One question at a time, instead of the whole list. */
        oneByOne: boolean;
        /** Minutes to do the activity, up to `MAX_MINUTES`. 0: no limit. */
        timeLimit: number;
        /** When learners are told that an AI assistant wrote a question. */
        aiNotice: AiNotice;
    };
}

export const MAX_MINUTES = 180;

/** Whole minutes. Part of one counts as one: 0 would take the limit away. */
export function asMinutes(value: unknown): number {
    const parsed = asNumber(value);
    return Number.isFinite(parsed) ? Math.ceil(Math.min(MAX_MINUTES, Math.max(0, parsed))) : 0;
}

const parseTexts = (raw: unknown): Texts => parseTextValues(TEXT_KEYS, raw);

export const formBuilderData: DataContract<FormBuilderData> = {
    version: 1,

    create: () => ({
        version: 1,
        instructions: '',
        questions: [QUESTION_TYPES[0].create()],
        behaviour: {
            feedback: 'each',
            retry: true,
            showAnswers: true,
            passMessage: false,
            shuffleQuestions: false,
            percentageQuestions: 100,
            shuffleOptions: false,
            oneByOne: false,
            timeLimit: 0,
            aiNotice: asAiNotice(null),
        },
        texts: parseTexts(null),
        defaultTexts: parseTexts(null),
        ...createGrading(),
    }),

    supports: raw => knowsQuestions(QUESTION_TYPES, raw.questions),

    parse(raw) {
        const behaviour = isRecord(raw.behaviour) ? raw.behaviour : {};
        return {
            version: 1,
            instructions: asRichText(raw.instructions),
            questions: parseList(raw.questions, questionParser(QUESTION_TYPES), 'q'),
            behaviour: {
                feedback: asOneOf(behaviour.feedback, ['each', 'end']),
                retry: asBoolean(behaviour.retry, true),
                // Off in activities saved before it existed: they stay as they were, and do not have its texts.
                showAnswers: asBoolean(behaviour.showAnswers),
                passMessage: asBoolean(behaviour.passMessage),
                shuffleQuestions: asBoolean(behaviour.shuffleQuestions),
                percentageQuestions: asPercentage(behaviour.percentageQuestions),
                shuffleOptions: asBoolean(behaviour.shuffleOptions),
                oneByOne: asBoolean(behaviour.oneByOne),
                timeLimit: asMinutes(behaviour.timeLimit),
                aiNotice: asAiNotice(behaviour.aiNotice),
            },
            texts: parseTexts(raw.texts),
            defaultTexts: parseTexts(raw.defaultTexts),
            ...parseGrading(raw),
        };
    },
};

export { textOf as textFor } from '../../shared/idevice/texts';
