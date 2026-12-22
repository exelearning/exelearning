import type { DataContract } from '../../shared/idevice/contract';
import { asArray, asBoolean, asOneOf, asString, isRecord } from '../../shared/idevice/data';
import {
    createGrading,
    type GradingData,
    type GradingTexts,
    parseGrading,
    parseGradingTexts,
} from '../../shared/idevice/grading';
import {
    createSingleChoice,
    parseSingleChoice,
    type SingleChoiceQuestion,
} from '../../shared/idevice/questions/single-choice/data';

export const TEXT_KEYS = ['check', 'right', 'wrong', 'retry', 'hint', 'choose', 'score'] as const;
export type TextKey = (typeof TEXT_KEYS)[number];
export type Texts = Record<TextKey, string>;

/** The grading keys sit at the top, where the shared code of the export looks for them. */
export interface FormBuilderData extends GradingData {
    version: 1;
    instructions: string;
    questions: SingleChoiceQuestion[];
    behaviour: {
        /** `each`: every question has its own button. `end`: all of them are corrected at once. */
        feedback: 'each' | 'end';
        retry: boolean;
        shuffleQuestions: boolean;
        shuffleOptions: boolean;
    };
    /** What the author wrote. Empty means the default text. */
    texts: Texts;
    /** Default texts in the language of the content. The exported page cannot translate, so they are stored. */
    defaultTexts: Texts;
    /** Texts of the shared grading code, in the language of the content. */
    gradingTexts: GradingTexts;
}

const parseTexts = (raw: unknown): Texts => {
    const source = isRecord(raw) ? raw : {};
    return Object.fromEntries(TEXT_KEYS.map(key => [key, asString(source[key])])) as Texts;
};

export const formBuilderData: DataContract<FormBuilderData> = {
    version: 1,

    create: () => ({
        version: 1,
        instructions: '',
        questions: [createSingleChoice()],
        behaviour: { feedback: 'each', retry: true, shuffleQuestions: false, shuffleOptions: false },
        texts: parseTexts(null),
        defaultTexts: parseTexts(null),
        ...createGrading(),
        gradingTexts: parseGradingTexts(null),
    }),

    parse(raw) {
        const behaviour = isRecord(raw.behaviour) ? raw.behaviour : {};
        return {
            version: 1,
            instructions: asString(raw.instructions),
            questions: asArray(raw.questions).map(parseSingleChoice),
            behaviour: {
                feedback: asOneOf(behaviour.feedback, ['each', 'end']),
                retry: asBoolean(behaviour.retry, true),
                shuffleQuestions: asBoolean(behaviour.shuffleQuestions),
                shuffleOptions: asBoolean(behaviour.shuffleOptions),
            },
            texts: parseTexts(raw.texts),
            defaultTexts: parseTexts(raw.defaultTexts),
            ...parseGrading(raw),
            gradingTexts: parseGradingTexts(raw.gradingTexts),
        };
    },
};

/** Text the learner reads: the one of the author or, if empty, the default one. */
export const textFor = (data: FormBuilderData, key: TextKey): string =>
    data.texts[key].trim() || data.defaultTexts[key] || key;
